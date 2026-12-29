"""New versions: asks GitHub whether there is one, and puts it in place when the person presses Update."""
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import zipfile

from . import VERSION
from .core import ROOT

REPO = "treispe/BoxStick"
LATEST = "https://api.github.com/repos/%s/releases/latest" % REPO
FILE = "BoxStick.zip"
MOST = 60 * 1024 * 1024
OWN = ("boxer_mapper_config.json", "backups", "setups", "add.json")              # never touched: these are the person's


def number(tag):
    """"v1.10.2" is newer than "1.9". None for something that isn't a version."""
    m = re.fullmatch(r"v?(\d+(?:\.\d+){0,3})", str(tag).strip())
    return tuple(int(x) for x in (m.group(1).split(".") + ["0"] * 4)[:4]) if m else None


def fetch(url, most):
    if not url.startswith("https://"):
        raise ValueError("not a safe address")
    q = urllib.request.Request(url, headers={"User-Agent": "BoxStick/" + VERSION, "Accept": "application/vnd.github+json" if url == LATEST else "*/*"})
    with urllib.request.urlopen(q, timeout=20) as r:
        if not r.geturl().startswith("https://"):
            raise ValueError("not a safe address")
        data = r.read(most + 1)
    if len(data) > most:
        raise ValueError("the file is too big")
    return data


class Updater:
    def __init__(self, changed):
        self.changed, self.new, self.step, self.why, self.ready, self.asked = changed, None, "", "", False, 0.0

    def state(self):
        return {"version": VERSION, "new": self.new and self.new["version"], "notes": self.new and self.new["notes"], "step": self.step, "why": self.why}

    def check(self, loud=False):
        """Once a day, or when asked. Without internet nothing is said, unless it was asked for."""
        self.asked = time.time()
        if self.step in ("looking", "loading"):
            return
        self.step, self.why = "looking" if loud else "", ""
        threading.Thread(target=self._check, args=(loud,), daemon=True).start()

    def _check(self, loud):
        try:
            d = json.loads(fetch(LATEST, 2_000_000))
            a = next((a for a in d.get("assets", []) if a.get("name") == FILE), None)
            n = number(d.get("tag_name", ""))
            if a and n and n > number(VERSION):
                self.new = {"version": str(d["tag_name"]).lstrip("v"), "notes": str(d.get("body") or "")[:1500], "url": a["browser_download_url"], "sum": a.get("digest") or ""}
                self.step = ""
            else:
                self.new, self.step = None, "newest" if loud else ""
        except urllib.error.HTTPError as ex:
            self.step, self.why = ("failed", "There are no versions on GitHub yet." if ex.code == 404 else "GitHub doesn't answer now. Try again later.") if loud else ("", "")
        except Exception:
            self.step, self.why = ("failed", "GitHub can't be reached. Is there internet?") if loud else ("", "")
        self.changed()

    def go(self):
        if not self.new:
            raise ValueError("There is no newer version")
        if self.step != "loading":
            self.step, self.why = "loading", ""
            threading.Thread(target=self._go, daemon=True).start()

    def _go(self):
        try:
            data = fetch(self.new["url"], MOST)
            if self.new["sum"].startswith("sha256:") and hashlib.sha256(data).hexdigest() != self.new["sum"][7:]:
                raise ValueError("The download was damaged")
            put(data, self.new["version"])
            self.step, self.ready = "done", True
        except Exception as ex:
            self.step, self.why = "failed", "The update didn't work, and nothing was changed. %s" % ex
        self.changed()


def put(data, version, root=ROOT):
    """Everything is unpacked and checked beside the program first. When putting it in place fails, the old files come back."""
    with tempfile.TemporaryDirectory() as t:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if sum(i.file_size for i in z.infolist()) > MOST * 4:
                raise ValueError("The file is too big.")
            for i in z.infolist():
                p = i.filename.replace("\\", "/")
                if p.startswith("/") or ":" in p or ".." in p.split("/"):
                    raise ValueError("The file has something strange in it.")
            z.extractall(t)
        src = os.path.join(t, "BoxStick")
        if not all(os.path.isfile(os.path.join(src, *p)) for p in (("boxer_mapper.py",), ("boxer", "app.py"), ("boxer", "web", "app.js"))):
            raise ValueError("The file isn't complete.")
        with open(os.path.join(src, "boxer", "__init__.py"), encoding="utf-8") as f:
            m = re.search(r'VERSION = "([^"]+)"', f.read())
        if not m or number(m.group(1)) != number(version):
            raise ValueError("The file is another version than GitHub says.")
        L = []
        for d, _, names in os.walk(src):
            for n in names:
                rel = os.path.relpath(os.path.join(d, n), src)
                if rel.split(os.sep)[0] in OWN:
                    continue
                if n.endswith(".py"):
                    with open(os.path.join(d, n), encoding="utf-8") as f:
                        compile(f.read(), n, "exec")
                L.append(rel)
        need = lambda base: open(os.path.join(base, "requirements.txt"), encoding="utf-8").read().split() if os.path.exists(os.path.join(base, "requirements.txt")) else []
        if set(need(src)) - set(need(root)):                    # the new version needs something more: get that before changing anything
            r = subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "-r", os.path.join(src, "requirements.txt")], capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), timeout=600)
            if r.returncode:
                raise ValueError("Something it needs couldn't be installed. Run setup.bat.")
        old = os.path.join(root, "backups", time.strftime("before the update %Y-%m-%d %H%M%S"))
        done = []
        try:
            for rel in L:
                to, keep = os.path.join(root, rel), os.path.join(old, rel)
                had = os.path.exists(to)
                if had:
                    os.makedirs(os.path.dirname(keep), exist_ok=True)
                    shutil.copy2(to, keep)
                done.append((to, keep if had else None))
                os.makedirs(os.path.dirname(to), exist_ok=True)
                shutil.copyfile(os.path.join(src, rel), to + ".new")
                os.replace(to + ".new", to)
        except OSError:
            for to, keep in done:
                if keep:
                    shutil.copy2(keep, to)
                elif os.path.exists(to):
                    os.remove(to)
                if os.path.exists(to + ".new"):
                    os.remove(to + ".new")
            raise ValueError("Windows didn't allow changing the files in this folder.")
