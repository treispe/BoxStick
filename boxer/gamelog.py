"""Which attachment is on which machine. Dirt Town writes that in its log file the moment it changes; this only reads along."""
import os
import re
import time

PATH = os.path.join(os.environ.get("APPDATA", ""), "Dirt Town", "dirttown.log")
ON = re.compile(r"^equip: (\w+) on (\w+) at tick \d+")
LOCKED = re.compile(r"^(\w+): coupler locked, the (\w+) ")
FIRST = {"excavator_bucket": "Digging bucket", "large_bucket": "Bucket"}         # what a machine comes with

KNOWN = {"excavator": ["planing_bucket", "rock_bucket", "rock_claw", "breaker", "tiltrotator"]}        # what the game sells for it


def same(a, b):
    """The game may write tilt_rotator for the tiltrotator."""
    a, b = (a or "").replace("_", ""), (b or "").replace("_", "")
    return bool(a and b) and (a == b or (min(len(a), len(b)) > 5 and (a in b or b in a)))


def plain(name):
    """"delivered_excavator_bucket" and "excavator_own_bucket" are both the excavator_bucket; "excavator_2" is an excavator."""
    return re.sub(r"_\d$", "", name[10:] if name.startswith("delivered_") else name).replace("_own_", "_")


def nice(tool):
    return FIRST.get(tool) or tool.replace("_", " ").capitalize()


def read(line):
    """(machine, tool) when the line says that something was put on. The tool is a rough word when the game doesn't say more."""
    m = ON.match(line)
    if m:
        return plain(m.group(2)), plain(m.group(1)), True
    m = LOCKED.match(line)
    return (plain(m.group(1)), m.group(2), False) if m else None


class GameLog:
    def __init__(self, path=PATH):
        self.path, self.at, self.rest = path, 0, b""

    def news(self):
        """Every line since the last time. The game starts a new file when it starts."""
        try:
            size = os.path.getsize(self.path)
            if size < self.at:
                self.at, self.rest = 0, b""
            if size == self.at:
                return []
            with open(self.path, "rb") as f:
                f.seek(self.at)
                data = f.read(8_000_000)
        except OSError:
            return []
        self.at += len(data)
        *lines, self.rest = (self.rest + data).split(b"\n")
        return [r for r in (read(q.decode("utf-8", "replace").rstrip()) for q in lines if q.startswith(b"equip: ") or b": coupler locked" in q) if r]


def run(app):
    log = GameLog()
    while app.alive:
        for r in log.news():
            app.todo.put((app.put_on, r, None))
        time.sleep(0.4)
