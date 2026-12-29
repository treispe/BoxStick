"""BoxStick: reads the radio, works out what the game should get, and sends it. The window is a page (see server.py and web)."""
import copy
import json
import os
import queue
import re
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser

import pygame

from . import DONATE, core, gamelog, overlay, radio
from .core import ROOT
from .hands import Hands, Turn
from .measure import Measure
from .update import Updater
from .screen import ScreenReader, fingerprint_distance

BEEP = {"loader": 880, "dozer": 660, "hauler": 1100, "excavator": 520, "rampant": 440}
FKEYS = ((0x77, "rampant"), (0x78, "loader"), (0x79, "dozer"), (0x7A, "hauler"), (0x7B, "excavator"))
MORE = (("F7", 0x76), ("F6", 0x75), ("F5", 0x74), ("F3", 0x72), ("F2", 0x71), ("Insert", 0x2D), ("Home", 0x24), ("End", 0x23), ("Page Up", 0x21), ("Page Down", 0x22))
LIMITS = {"deadzone": (0, 0.3), "sens": (0.3, 3), "curve": (0, 0.95), "camera": (0.1, 4), "kick": (0, 0.4)}
OPEN = ("name", "layer", "src_type", "src_index", "dst_device", "dst_kind", "dst_axis", "dst_button", "dst_xbutton", "dst_mouse", "dst_key",
        "invert", "scale", "sens", "threshold", "direction", "profile", "not_profiles", "only_if", "unless", "dst_set", "step", "follow", "zone", "pulse", "hold_seconds", "off", "mix_with")
SETUPS = os.path.join(ROOT, "setups")


def beep(name):
    def go():
        try:
            import winsound
            winsound.Beep(BEEP.get(name, 700), 120)
        except Exception:
            pass
    threading.Thread(target=go, daemon=True).start()


def ours_in_front():
    try:
        import ctypes
        u, t = ctypes.WinDLL("user32"), ctypes.create_unicode_buffer(80)
        u.GetForegroundWindow.restype = ctypes.c_void_p
        u.GetWindowTextW(ctypes.c_void_p(u.GetForegroundWindow()), t, 80)
        return t.value == "BoxStick"
    except Exception:
        return False


def backup(name):
    """Keeps a copy of the settings file before something big changes."""
    try:
        d = os.path.join(ROOT, "backups")
        os.makedirs(d, exist_ok=True)
        p = os.path.join(d, name)
        if not os.path.exists(p):
            with open(core.CONFIG_PATH, "rb") as a, open(p, "wb") as b:
                b.write(a.read())
    except OSError:
        pass


def files():
    here = os.path.dirname(os.path.abspath(__file__))
    L = [os.path.join(ROOT, "boxer_mapper.py")] + [os.path.join(here, f) for f in os.listdir(here) if f.endswith(".py")]
    return {p: os.path.getmtime(p) for p in L}


class App:
    def __init__(self):
        self.cfg, self.note = self.first_config()
        self.alive, self.cond, self.no, self.state = True, threading.Condition(), 0, {}
        self.todo, self.ver, self.message, self.dirty = queue.Queue(), 1, None, None
        self.joy, self.devices, self.axes, self.buttons = None, [], [], []
        self.output = self.mouse = self.keys = None
        self.running, self.want = False, bool(self.cfg.get("autostart", True))
        self.live, self.strange, self.votes = None, False, 0
        self.trouble, self.layer, self.doing, self.pulse, self.out = "", "Layer A", [], {}, {}
        self.wiz, self.finder, self.before, self.undo = None, None, None, None
        self.known = core.load_config(os.path.join(ROOT, "boxer", "standard.json"))["bindings"]
        self.nopanel, self.hits, self.learn, self.fdown = None, (None, 0), queue.Queue(), set()
        self.hands, self.turn = Hands(), Turn()
        self.raw, self.teach, self.shift, self.watch = ([], []), None, None, None
        self.pick_radio(self.cfg.get("radio", {}).get("id", "boxer"))
        self.server = self.win = None
        self.updater = Updater(self.fresh)
        self.started, self.files, self.changed = time.time(), files(), None
        pygame.init()
        pygame.joystick.init()
        self.find_devices()

    def first_config(self):
        """The settings; when the file can't be read it is kept beside the others and a clean one is used."""
        try:
            with open(core.CONFIG_PATH, encoding="utf-8") as f:
                if "feel" not in json.load(f):
                    backup("settings before version 2.json")
            return core.load_config(), ""
        except FileNotFoundError:
            why = ""                                         # the first start
        except Exception as ex:
            backup(time.strftime("unreadable settings %Y-%m-%d %H%M%S.json"))
            why = "The settings couldn't be read (%s). The old file is in the backups folder." % ex
        example = os.path.join(ROOT, "boxer", "standard.json")
        return core.load_config(example), why

    # ---------- the radio
    def find_devices(self):
        self.devices = []
        for i in range(pygame.joystick.get_count()):
            n = pygame.joystick.Joystick(i).get_name()
            if "vjoy" not in n.lower() and "xbox 360" not in n.lower():        # never read our own virtual controller
                self.devices.append((i, n))
        want = self.cfg.get("device_name", "").lower()
        pick = [d for d in self.devices if core.is_radio(d[1])] or [d for d in self.devices if want and want in d[1].lower()]
        if pick:
            self.use_device(pick[0][0])
        else:
            self.joy, self.axes, self.buttons = None, [], []
        self.ver += 1

    def use_device(self, i):
        self.joy = pygame.joystick.Joystick(i)
        self.joy.init()
        self.cfg["device_name"] = self.joy.get_name()

        rid = radio.which(self.joy.get_name())
        if rid and rid != self.rid and self.cfg.get("radio", {}).get("auto", True):
            self.pick_radio(rid)

    def pick_radio(self, rid):
        """Another radio: other switches, its own measurement of the joysticks, and what it sends."""
        rid = rid if rid in radio.RADIOS else "boxer"
        c, old = self.cfg, getattr(self, "rid", None)
        if old and old != rid:
            c.setdefault("travels", {})[old] = c["travel"]
            c["travel"], self.before = c["travels"].get(rid, {}), None
        self.rid = rid
        c["radio"] = {**c.get("radio", {}), "id": rid}
        if rid == "boxer" and not radio.sound(c.get("maps", {}).get(rid) or {}):          # a check that went wrong helps nobody: ask again
            c["maps"].pop(rid)
            c.get("radio_problems", {}).pop(rid, None)
        table = c.get("maps", {}).get(rid)
        # a Boxer that was never checked is read as it always was
        self.shift = radio.Translator(rid, table or radio.planned(rid)) if table or rid != "boxer" else None
        self.table, self.saved, self.auto = table, table, False
        self.watch, core.SPRING = radio.Watch(rid), radio.springs(rid)
        self.pulse, self.ver = {}, getattr(self, "ver", 0) + 1

    def read(self):
        for e in pygame.event.get():
            if e.type == pygame.JOYDEVICEADDED and self.joy is None:
                self.find_devices()
            elif e.type == pygame.JOYDEVICEREMOVED and self.joy is not None and getattr(e, "instance_id", None) == self.joy.get_instance_id():
                self.joy, self.axes, self.buttons, self.wiz, self.teach = None, [], [], None, None
                self.release()
                self.find_devices()
        if self.joy is not None:
            self.axes = [self.joy.get_axis(i) for i in range(self.joy.get_numaxes())]
            self.buttons = [bool(self.joy.get_button(i)) for i in range(self.joy.get_numbuttons())]
            self.raw = (self.axes, self.buttons)
            self.strange = False
            if self.rid == "boxer" and len(self.axes) == 6 and len(self.buttons) >= 28:          # set up as in our guide: no check needed
                o = self.cfg.get("boxer_order")
                n = radio.order(self.axes, o or "sim")
                self.votes = self.votes + 1 if n != o else 0          # not on one reading: the two may come in one after the other
                n = n if self.votes > 20 or not o else o
                if not self.auto or n != o:
                    self.auto = True
                    self.cfg["boxer_order"], self.table = n, radio.known(n)
                    self.shift, self.dirty = radio.Translator("boxer", self.table), time.time()
                    self.first_dials(self.table)
                    self.ver += 1
            elif self.auto:
                self.pick_radio("boxer")             # the old setup is back on the radio
            elif self.rid == "boxer":
                self.strange = self.table is None and len(self.axes) == 6
            if self.shift:
                self.axes, self.buttons = self.shift.run(self.axes, self.buttons)
            else:
                self.buttons = core.fix_radio_buttons(self.buttons, self.cfg)
            self.watch.see(self.buttons)

    # ---------- the game's side
    def start(self):
        """Makes the virtual controller. Says in self.trouble when that isn't possible."""
        self.trouble = ""
        try:
            if self.cfg.get("output", "xbox") == "xbox":
                if core.vg is None:
                    raise RuntimeError("The virtual controller isn't installed. Run setup.bat once. (%s)" % core.XBOX_IMPORT_ERROR)
                self.output = core.XboxOutput()
            else:
                if core.pyvjoy is None:
                    raise RuntimeError("vJoy isn't installed. (%s)" % core.VJOY_IMPORT_ERROR)
                self.output = core.VJoyOutput()
        except Exception as ex:
            self.want, self.trouble = False, str(ex)
            return
        for what, cls in (("keys", core.KeyOutput), ("mouse", core.MouseOutput)):
            try:
                setattr(self, what, cls())
            except Exception:
                setattr(self, what, None)
        self.last_send, self.running = time.time(), True

    def release(self):
        for o in (self.output, self.mouse, self.keys):
            if o:
                o.release_all()
        self.output = self.mouse = self.keys = None
        self.running = False

    def send(self, out):
        now = time.time()
        dt, self.last_send = min(0.05, now - self.last_send), now
        try:
            if self.keys:
                self.keys.send(out.get("keys"))
            self.output.send({k: v for k, v in out.items() if k not in ("mouse", "keys")})
            if self.mouse:
                self.mouse.send(out.get("mouse"), float(self.cfg.get("mouse_speed", 900)), dt)
        except Exception as ex:
            self.release()
            self.want, self.trouble = False, "Sending stopped: %s" % ex

    def whose(self, now):
        """Mouse and keyboard take control when they are used, a moved joystick takes it back."""
        if not self.cfg.get("hand_over", True) or self.joy is None:
            self.turn.free = False
            return
        using = self.turn.using(now, self.axes, [core.travel(self.cfg, i, v) for i, v in enumerate(self.axes[:4])])
        why = self.hands.poll(now, using)
        if why:
            self.turn.human(why, self.axes, self.buttons)
        else:
            self.turn.boxer(self.axes, self.buttons)

    # ---------- which machine
    def set_machine(self, name, auto=False):
        if self.cfg.get("active_profile") != name:
            self.cfg["active_profile"], self.pulse = name, {}
            if name != "foot":
                beep(name)

    # ---------- attachments: a machine with something else on it can have its own controls
    def base(self, log):
        """Our machine for the name in the game's log."""
        j = log.replace("_", "")
        for m in self.cfg.get("machines", []):
            n = re.sub(r"[^a-z0-9]", "", m["name"].lower())
            if not m.get("of") and len(n) > 3 and len(j) > 3 and (j in n or n in j):
                return m["id"]
        return next((i for i, _ in core.MACHINES if i != "foot" and i in j), None)

    def with_tool(self, id):
        """The machine, or its own controls for the attachment that is on it."""
        t = self.cfg.get("tools", {}).get(id)
        return next((m["id"] for m in self.cfg.get("machines", []) if t and m.get("of") == id and gamelog.same(m.get("tool"), t)), id)

    def put_on(self, log, tool, sure):
        id, T = self.base(log), self.cfg.setdefault("tools", {})
        if id is None or (not sure and tool in T.get(id, "")) or T.get(id) == tool:
            return
        if sure:
            T[id] = tool
            seen = self.cfg.setdefault("tools_seen", {}).setdefault(id, [])
            if tool not in gamelog.FIRST and not any(gamelog.same(tool, s) for s in seen + gamelog.KNOWN.get(id, [])):
                seen.append(tool)
        else:
            T.pop(id, None)                 # something was put on by hand, and the game doesn't say which one
        self.dirty, self.ver = time.time(), self.ver + 1
        now = self.cfg.get("active_profile")
        if self.cfg.get("auto_machine", True) and id == next((m.get("of") for m in self.cfg.get("machines", []) if m["id"] == now), None) or id == now:
            self.set_machine(self.with_tool(id))

    def machine_keys(self):
        return list(FKEYS) + [(dict(MORE)[m["key"]], m["id"]) for m in self.cfg.get("machines", []) if m.get("key") in dict(MORE)]

    def fkeys(self):
        """F8 to F12, and the keys of added machines, choose a machine while the game is in front, and teach what its name looks like."""
        try:
            import ctypes
            gks = ctypes.windll.user32.GetAsyncKeyState
        except Exception:
            return
        keys = self.machine_keys()
        self.hands.skip = {vk for vk, _ in keys}
        for vk, name in keys:
            if not gks(vk) & 0x8000:
                self.fdown.discard(vk)
            elif vk not in self.fdown:
                self.fdown.add(vk)
                self.learn.put(name)
                self.set_machine(self.with_tool(name))

    def watch_screen(self):
        """Its own thread: reading the screen takes a moment, and the joysticks must not wait for it."""
        reader = None
        while self.alive:
            try:
                name = self.learn.get(timeout=0.5)
            except queue.Empty:
                name = None
            here = dict(core.machines(self.cfg))
            prints = {n: r for n, r in list(self.cfg.get("name_prints", {}).items()) if n in here}
            if name is None and (not prints or not self.cfg.get("auto_machine", True)):
                continue
            try:
                reader = reader or ScreenReader()
                fp = reader.grab()
            except Exception:
                continue
            if name:
                self.todo.put((self.learned, (name, fp), None))
            else:
                scored = sorted((fingerprint_distance(fp, r), n) for n, r in list(prints.items())) if fp else []
                self.todo.put((self.saw, (fp, scored), None))

    def learned(self, name, fp):
        if not fp:
            if any(m["id"] == name for m in self.cfg.get("machines", [])):
                self.say("The machine's name isn't on the screen. Get in, and press the key again.", "bad")
            return
        if name not in dict(core.machines(self.cfg)):
            return
        P = self.cfg.setdefault("name_prints", {})
        for other in [o for o, r in P.items() if o != name and fingerprint_distance(fp, r) < 0.1]:
            del P[other]                    # the same lettering can't belong to two machines
        P[name], self.hits = fp, (None, 0)
        self.save()
        self.say("%s is learned. From now on it is found by itself." % dict(core.machines(self.cfg))[name])

    def saw(self, fp, scored):
        if ours_in_front():                     # changing something here: the machine stays as it is
            self.nopanel, self.hits = None, (None, 0)
            return
        now = time.time()
        if not fp or sum(fp) < 25 or scored[0][0] > 0.6:          # nothing like a machine's name: on foot, after 1.5 s
            if self.nopanel is None:
                self.nopanel = now
            elif now - self.nopanel > 1.5:
                self.set_machine("foot")
            return
        self.nopanel = None
        d, best = scored[0]
        second = scored[1][0] if len(scored) > 1 else 1.0
        if d > 0.2 or d >= second * 0.75 or second < 0.1:         # unclear: don't switch
            self.hits = (None, 0)
            return
        if best not in dict(core.machines(self.cfg)):              # it was removed a moment ago
            return
        self.hits = (best, self.hits[1] + 1 if self.hits[0] == best else 1)
        if self.hits[1] >= 2:
            self.set_machine(self.with_tool(best))

    # ---------- the window's side
    def label(self):
        now = self.cfg.get("active_profile")
        p, t = dict(core.machines(self.cfg)).get(now, "all").upper(), self.cfg.get("tools", {}).get(now)
        p += "  +  " + gamelog.nice(t).upper() if t and t not in gamelog.FIRST else ""
        return "BOXSTICK   " + p + ("   MOUSE + KEYBOARD" if self.turn.free else "   CAMERA" if self.layer == "Camera" else "") + ("" if self.running else "   OFF"), self.running

    def say(self, text, kind="ok"):
        self.message = {"id": time.time(), "text": text, "kind": kind}
        self.ver += 1

    def save(self):
        self.dirty = None
        self.ver += 1
        try:
            core.save_config(self.cfg)
        except OSError as ex:
            self.say("The settings couldn't be saved: %s" % ex, "bad")

    def info(self):
        c = self.cfg
        keys = {**{v: "F%d" % (k - 0x6F) for k, v in FKEYS}, **{m["id"]: m.get("key") for m in c.get("machines", [])}}
        return {"feel": c["feel"], "presets": core.PRESETS, "travel": c["travel"], "reach": core.REACH, "edge": core.EDGE,
                "bindings": [{**{k: b[k] for k in b if k != "note"}, "name": core.nice_name(b), "camera": core.is_camera(b)} for b in c["bindings"]],
                "machines": [{"id": i, "name": n, "learned": i in c.get("name_prints", {}), "key": keys.get(i), "added": i not in dict(core.MACHINES), **{k: m[k] for m in c.get("machines", []) if m["id"] == i for k in ("of", "tool") if m.get(k)}} for i, n in core.machines(c)],
                "tools": {i: {"id": t, "name": gamelog.nice(t), "first": t in gamelog.FIRST} for i, t in c.get("tools", {}).items()}, "tools_no": c.get("tools_no", []), "sells": {i: [{"id": t, "name": gamelog.nice(t)} for t in dict.fromkeys(gamelog.KNOWN.get(i, []) + c.get("tools_seen", {}).get(i, []))] for i, _ in core.machines(c)},
                "free_keys": [k for k, _ in MORE if k not in keys.values()],
                "devices": [{"i": i, "name": n} for i, n in self.devices], "device": self.joy.get_name() if self.joy else None,
                "output": c.get("output"), "mouse_speed": c.get("mouse_speed"), "autostart": bool(c.get("autostart", True)), "auto_machine": bool(c.get("auto_machine", True)),
                "overlay": bool(c.get("overlay", True)), "hand_over": bool(c.get("hand_over", True)), "updates": bool(c.get("updates", True)), "update": self.updater.state(), "donate": DONATE.startswith("https://"), "camera_switch": c.get("camera_switch"), "keys": list(core.KeyOutput.NAMES), "xbuttons": core.XBOX_BUTTON_NAMES,
                "xaxes": core.XBOX_AXES, "radio": self.rid, "radio_auto": bool(c.get("radio", {}).get("auto", True)), "plugged": radio.which(self.joy.get_name()) if self.joy else None,
                "checked": self.table is not None, "auto": self.auto, "lost": self.auto and self.cfg.get("boxer_order") == "sim", "sends": radio.sends(self.rid, self.table), "problems": [] if self.auto else c.get("radio_problems", {}).get(self.rid, []), "vaxes": list(core.VJOY_AXES), "before": bool(self.before), "undo": bool(self.undo), "known": [{**{k: b[k] for k in b if k != "note"}, "name": core.nice_name(b), "camera": core.is_camera(b)} for b in self.known], "note": self.note,
                "setups": sorted(f[:-5] for f in os.listdir(SETUPS) if f.endswith(".json")) if os.path.isdir(SETUPS) else []}

    def snapshot(self):
        self.state = {"ver": self.ver, "axes": [round(v, 4) for v in self.axes[:8]], "buttons": self.buttons, "running": self.running, "want": self.want,
                      "trouble": self.trouble, "machine": self.cfg.get("active_profile"), "layer": self.layer, "doing": self.doing, "radio": self.joy is not None, "strange": self.strange, "mouse": self.turn.free, "why": self.turn.why, "listens": self.hands.state,
                      "at": [0.0 if self.strange else round(core.travel(self.cfg, i, v), 4) for i, v in enumerate(self.axes[:4])], "raw": [round(v, 2) for v in self.raw[0][:8]],
                      "got": [0.0 if self.strange else round(core.feel_value(self.live or self.cfg, i, self.axes), 4) for i in range(min(4, len(self.axes)))],
                      "turned": {n: round(self.live["feel"][n] / self.cfg["feel"][n], 2) for n in core.TUNE if self.live and self.cfg["feel"][n]},
                      "out": self.out, "measure": self.wiz.state() if self.wiz else None, "teach": self.teach.state() if self.teach else None, "together": self.watch.found(),
                      "size": [len(self.raw[0]), len(self.raw[1])], "find": self.finder and self.finder.get("found"), "message": self.message}
        with self.cond:
            self.no += 1
            self.cond.notify_all()

    def ask(self, name, d):
        """From the window's thread: the work itself is done between two readings of the joysticks."""
        f = getattr(self, "do_" + name, None)
        if f is None:
            return {"error": "Unknown: %s" % name}
        box = {"e": threading.Event()}
        self.todo.put((f, d, box))
        if not box["e"].wait(6):
            return {"error": "BoxStick is busy"}
        return box["r"]

    def work(self):
        while True:
            try:
                f, args, box = self.todo.get_nowait()
            except queue.Empty:
                return
            try:
                r = f(**args) if box else f(*args)
                r = r if isinstance(r, dict) else {"info": self.info()}
            except Exception as ex:
                r = {"error": str(ex) or type(ex).__name__}
            if box:
                box["r"] = r
                box["e"].set()

    # ---------- what the window can ask for
    def do_info(self):
        pass

    def do_run(self, on):
        self.want, self.trouble = bool(on), ""

    def do_machine(self, id):
        if id in dict(core.machines(self.cfg)):
            self.set_machine(id)

    def machine_name(self, name, but=None):
        name = " ".join(str(name).split())[:24].strip()
        if not name:
            raise ValueError("Give it a name")
        if any(n.lower() == name.lower() for i, n in core.machines(self.cfg) if i != but):
            raise ValueError("There is already a machine called %s" % name)
        return name

    def machine_key(self, key, but=None):
        if not key:
            return None
        if key not in dict(MORE) or any(m.get("key") == key for m in self.cfg.get("machines", []) if m["id"] != but):
            raise ValueError("That key is already taken")
        return key

    def do_tool(self, id, tool=None, own=True):
        """An attachment gets its own controls, or shares them with the machine. Without a name: the one that is on it now."""
        t = tool or self.cfg.get("tools", {}).get(id)
        if id not in dict(core.machines(self.cfg)) or any(m["id"] == id and m.get("of") for m in self.cfg.get("machines", [])) or not re.fullmatch(r"\w{2,40}", t or "x"):
            raise ValueError("That machine isn't there any more")
        if not t:
            raise ValueError("Put the attachment on in the game first")
        if not own:
            self.cfg.setdefault("tools_no", []).append(id + ":" + t)
            return self.save()
        if any(m.get("of") == id and gamelog.same(m.get("tool"), t) for m in self.cfg.get("machines", [])):
            raise ValueError("It has its own controls already")
        n = gamelog.nice(t).lower()
        r = self.do_add_machine((dict(core.machines(self.cfg))[id][:22 - len(n)] + ", " + n)[:24], id)
        next(m for m in self.cfg["machines"] if m["id"] == r["id"]).update({"of": id, "tool": t})
        if self.cfg.get("active_profile") == id and self.with_tool(id) == r["id"]:
            self.set_machine(r["id"])
        self.save()
        return {"info": self.info(), "id": r["id"]}

    def do_add_machine(self, name, source=None, key=None):
        """A new machine. It starts with a copy of another one's controls, or with nothing."""
        name, key = self.machine_name(name), self.machine_key(key)
        L = self.cfg.setdefault("machines", [])
        if len(L) >= 20:
            raise ValueError("Twenty added machines is the most")
        if source and source not in dict(core.machines(self.cfg)):
            raise ValueError("That machine isn't there any more")
        backup(time.strftime("settings %Y-%m-%d %H%M%S.json"))
        n = 1 + max([int(m["id"][1:]) for m in L if m["id"][1:].isdigit()] or [0])
        id = "m%d" % n
        B = self.cfg["bindings"]
        B = core.give(B, id, [b for b in B if core.belongs(b, source)] if source else [])
        L.append({"id": id, "name": name, "key": key})
        self.cfg.get("name_prints", {}).pop(id, None)
        self.cfg["bindings"], self.undo = B, None
        self.save()
        return {"info": self.info(), "id": id}

    def do_change_machine(self, id, name, key=None):
        m = next((m for m in self.cfg.get("machines", []) if m["id"] == id), None)
        if m is None:
            raise ValueError("That machine isn't there any more")
        name, key = self.machine_name(name, id), self.machine_key(key, id)
        m.update(name=name, key=key)
        self.save()

    def do_remove_machine(self, id):
        L = self.cfg.get("machines", [])
        if not any(m["id"] == id for m in L):
            raise ValueError("Only machines you added can be removed")
        backup(time.strftime("settings %Y-%m-%d %H%M%S.json"))
        if self.cfg.get("active_profile") == id:
            self.set_machine("foot")
        out = [b for b in self.cfg["bindings"] if b.get("profile") != id]
        for b in out:
            if id in b.get("not_profiles", []):
                b["not_profiles"] = [p for p in b["not_profiles"] if p != id]
        self.cfg["machines"] = [m for m in L if m["id"] != id]
        for m in self.cfg["machines"]:
            if m.get("of") == id:                # its attachments go on as machines of their own
                m.pop("of")
                m.pop("tool", None)
        self.cfg.get("tools", {}).pop(id, None)
        self.cfg.get("name_prints", {}).pop(id, None)
        self.cfg["bindings"], self.undo, self.pulse, self.hits = out, None, {}, (None, 0)
        self.save()

    def do_import(self, source, machine, take, drop):
        """Copies controls of one machine to another. take and drop are numbers of controls: drop makes room on this machine."""
        B, here = self.cfg["bindings"], dict(core.machines(self.cfg))
        take, drop = {int(i) for i in take}, {int(i) for i in drop}
        if source not in here or machine not in here or source == machine:
            raise ValueError("Choose another machine to import from")
        if any(not 0 <= i < len(B) for i in take | drop) or not all(core.belongs(B[i], source) for i in take) or not all(core.belongs(B[i], machine) for i in drop):
            raise ValueError("The controls changed meanwhile. Open it again")
        new = core.give(B, machine, [B[i] for i in sorted(take)], drop)
        core.compute_outputs({**self.cfg, "active_profile": machine, "bindings": new}, [0.7] * 8, [True] * 100, {})
        backup(time.strftime("settings %Y-%m-%d %H%M%S.json"))
        self.keep()
        self.cfg["bindings"], self.pulse = new, {}
        self.save()

    def do_feel(self, **k):
        F = self.cfg["feel"]
        if k.get("mode") in core.PRESETS:
            F.update(core.PRESETS[k["mode"]], mode=k["mode"])
        for n, (a, b) in LIMITS.items():
            if n in k:
                F[n] = round(max(a, min(b, float(k[n]))), 3)
        self.dirty = time.time()

    def do_set(self, **k):
        c = self.cfg
        for n in ("autostart", "auto_machine", "overlay", "hand_over", "updates"):
            if n in k:
                c[n] = bool(k[n])
        if "mouse_speed" in k:
            c["mouse_speed"] = max(50.0, min(6000.0, float(k["mouse_speed"])))
        if "device" in k:
            self.release()
            self.use_device(int(k["device"]))
        if k.get("output") in ("xbox", "vjoy") and k["output"] != c.get("output"):
            backup(time.strftime("settings %Y-%m-%d %H%M%S.json"))
            self.release()
            c["output"], self.want = k["output"], True
        if "camera_switch" in k:
            i = k["camera_switch"]
            c["camera_switch"] = {"type": "none"} if i is None else {"type": "button", "index": int(i), "threshold": 0.5}
        self.save()

    def do_control(self, i=None, **k):
        """Changes one control, or adds one when there is no number."""
        B = self.cfg["bindings"]
        self.keep()
        b = copy.deepcopy(B[int(i)]) if i is not None else core.normalize_binding({"layer": "Always", "dst_axis": "LeftX"})
        for n in OPEN:
            if n in k:
                if k[n] is None:
                    b.pop(n, None)
                else:
                    b[n] = k[n]
        b["src_index"] = max(0, int(b["src_index"]))
        self.sound(b)
        if "sens" in b:
            b["sens"] = max(0.1, min(4.0, float(b["sens"])))
        trial = {**self.cfg, "bindings": [core.normalize_binding(b)]}
        core.compute_outputs(trial, [0.7] * 8, [True] * 100, {})      # must not break the running program
        if b["dst_kind"] == "key" and not core.KeyOutput.knows(b["dst_key"]):
            raise ValueError("That key isn't known")
        if i is None:
            B.append(core.normalize_binding(b))
        else:
            B[int(i)] = core.normalize_binding(b)
        self.pulse = {}
        self.save()

    def sound(self, b):
        """Values from the window that the program relies on."""
        if b.get("dst_kind") == "set" and (b.get("dst_set") not in core.TUNE or b["src_type"] != "axis" or int(b["src_index"]) < core.DIAL):
            raise ValueError("Only a dial can change that")
        if b.get("step") is not None:
            b["step"] = max(2, min(60, int(b["step"])))
        if b.get("zone") is not None:
            i, n = int(b["zone"][0]), int(b["zone"][1])
            if not (2 <= n <= 6 and 0 <= i < n):
                raise ValueError("A dial can have two to six parts")
            b["zone"] = [i, n]
        if b.get("follow") is not None:
            b["follow"] = max(0.3, min(30.0, float(b["follow"])))

    def keep(self):
        """For "Undo": how the controls were before this change."""
        self.undo = copy.deepcopy(self.cfg["bindings"])

    def take_in(self):
        """Controls that were put ready in add.json while BoxStick was running: they are added once, when it starts."""
        p = os.path.join(ROOT, "add.json")
        try:
            with open(p, encoding="utf-8") as f:
                todo = json.load(f)
            os.replace(p, p + ".done")
            busy = {(b["src_type"], b["src_index"]) for b in self.cfg["bindings"] if core.belongs(b, todo["machine"])}
            if todo.get("tool"):
                self.cfg.setdefault("tools", {})[todo["machine"]] = todo["tool"]
                self.do_tool(todo["machine"])
            items = [{"set": s} for s in todo.get("add", []) if (s["src_type"], s["src_index"]) not in busy]
            items += [{"i": n, "set": c["set"]} for c in todo.get("change", []) for n, b in enumerate(self.cfg["bindings"])
                      if core.belongs(b, todo["machine"]) and b["src_type"] == ("axis" if "axis" in c else "button") and b["src_index"] == c.get("axis", c.get("button")) and c.get("key") in (None, b["dst_key"])]
            if items:
                self.do_place(todo["machine"], items)
        except FileNotFoundError:
            pass
        except (OSError, ValueError, KeyError) as e:
            print("add.json was not used: %s" % e)

    def do_place(self, machine, items):
        """Changes controls of one machine only. A control that several machines share gets its own copy for this one."""
        self.keep()
        B, trial = self.cfg["bindings"], copy.deepcopy(self.cfg["bindings"])
        for it in items:
            new = {k: v for k, v in it["set"].items() if k in OPEN}
            if it.get("i") is None:
                b = core.normalize_binding({"layer": "Always", "dst_axis": "LeftX", "profile": machine})
                trial.append(b)
            else:
                b = trial[int(it["i"])]
                if not core.belongs(b, machine):
                    raise ValueError("That control isn't on this machine any more")
                if b.get("profile") != machine:
                    own = {**copy.deepcopy(b), "name": core.nice_name(b), "profile": machine}
                    own.pop("not_profiles", None)
                    b["not_profiles"] = sorted(set(b.get("not_profiles", [])) | {machine})
                    trial.append(own)
                    b = own
            for k, v in new.items():
                if v is None:
                    b.pop(k, None)
                else:
                    b[k] = v
            if it.get("remove"):
                b["gone"] = True
        trial = [core.normalize_binding(b) for b in trial if not b.pop("gone", False)]
        for b in trial:
            self.sound(b)
        core.compute_outputs({**self.cfg, "active_profile": machine, "bindings": trial}, [0.7] * 8, [True] * 100, {})
        self.cfg["bindings"], self.pulse = trial, {}
        self.save()

    def do_undo(self):
        if self.undo:
            self.cfg["bindings"], self.undo, self.pulse = self.undo, copy.deepcopy(self.cfg["bindings"]), {}
            self.save()

    def do_standard(self, machine):
        """This machine's controls as they were on 28 December 2026."""
        backup(time.strftime("settings %Y-%m-%d %H%M%S.json"))
        self.keep()
        out = core.give(self.cfg["bindings"], machine, [b for b in self.known if core.belongs(b, machine)])
        self.cfg["bindings"], self.pulse = out, {}
        self.save()

    def do_remove(self, i):
        self.keep()
        backup(time.strftime("settings %Y-%m-%d %H%M%S.json"))
        del self.cfg["bindings"][int(i)]
        self.pulse = {}
        self.save()

    def do_find(self, on=True):
        """Waits for the joystick or switch that gets moved."""
        self.finder = {"axes": self.axes[:], "buttons": self.buttons[:], "found": None} if on else None
        return {"ok": 1}

    def look(self):
        F = self.finder
        if F and not F["found"] and len(F["axes"]) == len(self.axes):
            for i, (a, b) in enumerate(zip(F["buttons"], self.buttons)):
                if a != b and b:
                    F["found"] = {"type": "button", "index": i}
            for i, (a, b) in enumerate(zip(F["axes"], self.axes)):
                if abs(a - b) > 0.45:
                    F["found"] = {"type": "axis", "index": i}
            if not F["found"] and F["buttons"] != self.buttons:
                F["buttons"] = self.buttons[:]

    def do_measure(self, what="start"):
        if what == "start":
            if self.joy is None:
                raise ValueError("Connect the Boxer first")
            self.wiz = Measure()                    # nothing moves in the game meanwhile, see run()
        elif what == "finish" and self.wiz and self.wiz.step == "flick":
            self.wiz.finish()
        elif what == "stop":
            self.wiz = None
        elif what == "back" and self.before:
            self.cfg["travel"], self.before = self.before, self.cfg["travel"]
            self.save()

    def do_radio(self, id=None):
        """The radio in the picture. Without an id: the one that is plugged in."""
        if id is not None and id not in radio.RADIOS:
            raise ValueError("That radio isn't known")
        self.cfg["radio"] = {**self.cfg.get("radio", {}), "auto": id is None}
        self.teach = None
        self.pick_radio(id or (radio.which(self.joy.get_name()) if self.joy else None) or self.rid)
        self.save()

    def do_teach(self, what="start"):
        if what == "start":
            if self.joy is None:
                raise ValueError("Connect the radio first")
            if self.auto:
                raise ValueError("Nothing to check: BoxStick knows how this Boxer is set up")
            self.wiz, self.teach = None, radio.Teach(self.rid, (len(self.raw[0]), len(self.raw[1])))
        elif what == "stop":
            if self.teach and not self.teach.kept:
                self.note_check()
            self.teach = None
        elif what == "go" and self.teach:
            self.teach.go()
        elif what == "skip" and self.teach:
            self.teach.skip()
        elif what == "forget":
            self.cfg.get("maps", {}).pop(self.rid, None)
            self.cfg.get("radio_problems", {}).pop(self.rid, None)
            self.pick_radio(self.rid)
            self.save()

    def note_check(self):
        """What the check saw, to find out what went wrong if it did."""
        try:
            with open(os.path.join(ROOT, "check_log.json"), "w", encoding="utf-8") as f:
                json.dump({"at": time.strftime("%Y-%m-%d %H:%M:%S"), "axes": self.raw[0], "buttons": [i for i, b in enumerate(self.raw[1]) if b], "size": [len(self.raw[0]), len(self.raw[1])],
                           "seen": self.teach.log, "result": {k: self.teach.result.get(k) for k in ("axes", "dials")} if self.teach.result else None, "step": self.teach.at}, f)
        except OSError:
            pass

    def first_dials(self, table):
        """The first time a dial arrives it gets something useful to do. In its middle it changes nothing."""
        given = self.cfg.setdefault("dials_given", [])
        for n, (i, what, name) in zip(radio.dials(self.rid), ((4, "camera", "Camera speed"), (5, "sens", "Joystick sensitivity"))):
            if n in table.get("dials", {}) and n not in given:
                given.append(n)
                if not any(b["src_type"] == "axis" and int(b["src_index"]) == i for b in self.cfg["bindings"]):
                    self.cfg["bindings"].append(core.normalize_binding({"name": name, "layer": "Always", "src_index": i, "dst_kind": "set", "dst_set": what}))

    def do_forget(self, id):
        self.cfg.get("name_prints", {}).pop(id, None)
        self.save()

    def setup_file(self, name):
        name = re.sub(r"[^\w .-]", "", str(name)).strip(" .")[:60]
        if not name:
            raise ValueError("Give it a name")
        return os.path.join(SETUPS, name + ".json"), name

    def do_setup(self, what, name):
        p, name = self.setup_file(name)
        if what == "save":
            os.makedirs(SETUPS, exist_ok=True)
            core.save_config(self.cfg, p)
            self.say("Saved as %s" % name)
        elif what == "load":
            new = core.load_config(p)
            backup(time.strftime("settings %Y-%m-%d %H%M%S.json"))
            self.release()
            for m in self.cfg.get("machines", []):          # machines added after this setup was saved stay, with their controls
                if m["id"] not in dict(core.machines(new)):
                    new.setdefault("machines", []).append(m)
                    new["bindings"] = core.give(new["bindings"], m["id"], [b for b in self.cfg["bindings"] if core.belongs(b, m["id"])])
            new["active_profile"], new["name_prints"] = self.cfg.get("active_profile"), {**new.get("name_prints", {}), **self.cfg.get("name_prints", {})}
            self.cfg, self.pulse, self.undo = new, {}, None
            self.save()
            self.say("%s is in use" % name)
        elif what == "remove":
            os.makedirs(os.path.join(ROOT, "backups"), exist_ok=True)
            os.replace(p, os.path.join(ROOT, "backups", time.strftime("setup %Y-%m-%d %H%M%S ") + os.path.basename(p)))

    def fresh(self):
        self.ver += 1

    def do_update(self, what="check"):
        if what == "go":
            self.updater.go()
        else:
            self.updater.check(loud=True)
        self.ver += 1

    def do_donate(self):
        """In the person's own browser. BoxStick itself never sees a payment."""
        if DONATE.startswith("https://"):
            webbrowser.open(DONATE)

    def do_quit(self):
        self.alive = False

    # ---------- life
    def show(self):
        """Another start: True when the window is still there."""
        for _ in range(2):
            if (self.win is not None and self.win.poll() is None) or time.time() - self.server.last < 2.5:
                return True
            time.sleep(1.5)
        self.alive = False
        return False

    def newer(self, now):
        """New files were put in place: when they are complete, start again with them."""
        try:
            f = files()
        except OSError:
            return False
        if f == self.files:
            self.changed = None
        elif self.changed is None or self.changed[0] != f:
            self.changed = (f, now)
        elif now - self.changed[1] > 3:
            for p in f:
                try:
                    with open(p, encoding="utf-8") as h:
                        compile(h.read(), p, "exec")
                except (SyntaxError, ValueError, OSError):
                    return False
            return True
        return False

    def run(self):
        try:
            import ctypes
            ctypes.windll.winmm.timeBeginPeriod(1)          # Windows then wakes us every millisecond instead of every 15
        except Exception:
            pass
        threading.Thread(target=self.watch_screen, daemon=True).start()
        overlay.start(self)
        threading.Thread(target=gamelog.run, args=(self,), daemon=True).start()
        drawn = slow = 0.0
        again = False
        while self.alive:
            now = time.time()
            self.read()
            self.work()
            self.fkeys()
            self.look()
            if self.wiz and self.axes:
                self.wiz.tick(now, self.axes)
                if self.wiz.step == "done" and self.wiz.result and not self.wiz.why:
                    self.before, self.cfg["travel"], self.wiz.why = self.cfg["travel"], self.wiz.result, "saved"
                    self.save()
            if self.teach and not self.teach.kept:
                self.teach.tick(now, *self.raw)
                if self.teach.result is not None:
                    self.teach.kept = True
                    self.note_check()
                    self.cfg.setdefault("maps", {})[self.rid] = self.teach.result
                    self.cfg.setdefault("radio_problems", {})[self.rid] = self.teach.problems
                    if self.rid != "boxer" and self.teach.result["axes"] != [[0, 1], [1, 1], [2, 1], [3, 1]]:
                        self.cfg["travel"] = {}                 # the joysticks have other numbers now: measure again
                    self.first_dials(self.teach.result)
                    self.pick_radio(self.rid)
                    self.save()
            if self.want and not self.running and self.joy is not None:
                self.start()
            elif self.running and not self.want:
                self.release()
            self.whose(now)
            hands_off = self.strange or self.wiz is not None or self.teach is not None or self.finder is not None or self.turn.free
            live = self.live = self.cfg if hands_off else core.tuned(self.cfg, self.axes)
            self.out, self.layer, self.doing = core.compute_outputs(live, *(([], []) if hands_off else (self.axes, self.buttons)), self.pulse, now)
            if self.running:
                self.send(self.out)
            if now - drawn > 0.03:
                drawn = now
                self.snapshot()
            if now - slow > 1:
                slow = now
                if self.dirty and now - self.dirty > 1:
                    self.save()
                if self.win is not None and self.win.poll() is not None and now - self.server.last > 6:
                    self.alive = False
                if self.cfg.get("updates", True) and now - self.started > 5 and now - self.updater.asked > 86400:
                    self.updater.check()
                if self.updater.ready:
                    again, self.alive = True, False
                elif self.updater.step != "loading" and self.newer(now):
                    again, self.alive = True, False
            time.sleep(0.002)
        self.release()
        self.save()
        self.snapshot()
        time.sleep(0.4)
        if self.win is not None and self.win.poll() is None:
            self.win.terminate()
        pygame.quit()
        if again:
            subprocess.Popen([sys.executable, os.path.join(ROOT, "boxer_mapper.py"), "--again"], cwd=ROOT)
        os._exit(0)


def other():
    """Is Boxer Mapper already running? Then its window is still there."""
    from .server import PORT
    for _ in range(25):
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/hello" % PORT, timeout=8) as r:
                said = json.loads(r.read())
        except (OSError, ValueError):
            return False
        if said.get("app") != "Boxer Mapper":
            return False
        if not said.get("closing") and "--again" not in sys.argv:
            return True
        time.sleep(0.4)
    return True


def main():
    from . import server
    if other():
        print("BoxStick is already running. Its window is open.")
        time.sleep(3)
        return 0
    app = App()
    app.take_in()
    for left in range(20, -1, -1):              # the last one may still be letting go of the port
        try:
            app.server = server.serve(app)
            break
        except OSError:
            if not left:
                print("Port %d is used by another program, so BoxStick can't open its window." % server.PORT)
                input("Press Enter to close")
                return 1
            time.sleep(0.3)
    if "--no-window" in sys.argv:
        print("http://127.0.0.1:%d/#%s" % (server.PORT, app.server.key), flush=True)
    else:
        print("BoxStick is running. Close its window to stop.")
        app.win = server.open_window(app.server)
    app.run()
    return 0
