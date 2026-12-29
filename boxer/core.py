"""Boxer Mapper's inside: which stick or switch does what, and the ways to tell the game."""
import copy
import json
import os
import time

try:
    import pyvjoy
    VJOY_IMPORT_ERROR = None
except Exception as e:  # missing package, missing driver or DLL mismatch
    pyvjoy = None
    VJOY_IMPORT_ERROR = str(e)

try:
    import vgamepad as vg
    XBOX_IMPORT_ERROR = None
except Exception as e:  # package or ViGEmBus driver missing
    vg = None
    XBOX_IMPORT_ERROR = str(e)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG_PATH = os.path.join(ROOT, "boxer_mapper_config.json")

VJOY_AXES = {"X": 0x30, "Y": 0x31, "Z": 0x32, "Rx": 0x33, "Ry": 0x34,
             "Rz": 0x35, "Slider": 0x36, "Dial": 0x37}
VJOY_MIN, VJOY_MAX = 0x1, 0x8000
VJOY_CENTER = (VJOY_MIN + VJOY_MAX) // 2
LAYERS = ["Always", "Layer A", "Layer B", "Camera"]
MOUSE_TARGETS = ["MoveX", "MoveY", "RightButton", "LeftButton", "MiddleButton"]

XBOX_AXES = ["LeftX", "LeftY", "RightX", "RightY", "LT", "RT"]
XBOX_BUTTON_NAMES = ["A", "B", "X", "Y", "LB", "RB", "Back", "Start", "LStick", "RStick",
                     "DpadUp", "DpadDown", "DpadLeft", "DpadRight", "Guide"]


def xbox_button_const(name):
    B = vg.XUSB_BUTTON
    return {"A": B.XUSB_GAMEPAD_A, "B": B.XUSB_GAMEPAD_B, "X": B.XUSB_GAMEPAD_X, "Y": B.XUSB_GAMEPAD_Y,
            "LB": B.XUSB_GAMEPAD_LEFT_SHOULDER, "RB": B.XUSB_GAMEPAD_RIGHT_SHOULDER,
            "Back": B.XUSB_GAMEPAD_BACK, "Start": B.XUSB_GAMEPAD_START,
            "LStick": B.XUSB_GAMEPAD_LEFT_THUMB, "RStick": B.XUSB_GAMEPAD_RIGHT_THUMB,
            "DpadUp": B.XUSB_GAMEPAD_DPAD_UP, "DpadDown": B.XUSB_GAMEPAD_DPAD_DOWN,
            "DpadLeft": B.XUSB_GAMEPAD_DPAD_LEFT, "DpadRight": B.XUSB_GAMEPAD_DPAD_RIGHT,
            "Guide": B.XUSB_GAMEPAD_GUIDE}[name]


# ----------------------------------------------------------------- settings
FEEL = {"mode": "raw", "deadzone": 0.02, "sens": 1.2, "curve": 0.0, "camera": 1.0, "kick": 0.0}
PRESETS = {"raw": {"deadzone": 0.02, "sens": 1.2, "curve": 0.0},      # straight through: what the hand does is what the machine does
           "middle": {"deadzone": 0.03, "sens": 1.1, "curve": 0.35},
           "old": {}}                                                 # exactly as it was before 28 December 2026
REACH = 0.75            # before the joysticks are measured: how far they are taken to move the radio's own sticks
EDGE = 0.95             # full speed comes a hair before the very end, so it always comes
SPARE = {"note": "", "layer": "Always", "src_type": "axis", "src_index": 0, "dst_device": 1, "dst_kind": "axis", "dst_axis": "LeftX", "dst_button": 1,
         "dst_xbutton": "A", "dst_mouse": "MoveX", "dst_key": "M", "invert": False, "scale": 1.0, "threshold": 0.5, "direction": "+"}


def normalize_binding(b):
    return {**SPARE, "layer": "Layer A", "dst_axis": "X", **(b or {})}


def load_config(path=CONFIG_PATH):
    with open(path, "r", encoding="utf-8") as f:
        cfg = json.load(f)
    for k, v in (("output", "xbox"), ("deadzone", 0.03), ("mouse_speed", 900), ("bindings", []), ("name_prints", {}), ("active_profile", "foot"),
                 ("camera_switch", {"type": "none"}), ("layer_switch", {"type": "none"})):
        cfg.setdefault(k, copy.deepcopy(v))
    cfg["feel"] = {**FEEL, **cfg.get("feel", {})}
    cfg.setdefault("travel", {})
    cfg["bindings"] = [normalize_binding(b) for b in cfg["bindings"]]
    return cfg


def save_config(cfg, path=CONFIG_PATH):
    """Written beside it first, so a power cut can't leave half a file."""
    with open(path + ".new", "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=1)
    os.replace(path + ".new", path)


# ----------------------------------------------------------------- from the hand to the game
def apply_deadzone(v, dz):
    if dz >= 1 or abs(v) < dz:
        return 0.0
    return (1.0 if v > 0 else -1.0) * (abs(v) - dz) / (1.0 - dz)


def soft(v, e):
    return (1.0 if v >= 0 else -1.0) * ((1 - e) * abs(v) + e * abs(v) ** 3)


def clip(v):
    return max(-1.0, min(1.0, v))


DIAL = 4                # from here on a direction isn't a joystick, but a dial that stays where it is put
TUNE = {"camera": (3.0, 0.1, 4.0), "sens": (2.0, 0.3, 3.0)}       # what a dial can change: how many times at the end, and the limits


def tuned(cfg, axes):
    """The settings with what the dials make of them now. In the middle a dial changes nothing."""
    F = None
    for b in cfg["bindings"]:
        i, n = int(b["src_index"]), b.get("dst_set")
        if b["dst_kind"] == "set" and n in TUNE and DIAL <= i < len(axes) and belongs(b, cfg.get("active_profile")):
            F = F or dict(cfg["feel"])
            v = apply_deadzone(clip(-axes[i] if b.get("invert") else axes[i]), 0.05)
            most, lo, hi = TUNE[n]
            F[n] = max(lo, min(hi, float(F[n]) * most ** v))
    return {**cfg, "feel": F} if F else cfg


def notches(b, v, was, now):
    """A dial as a row of taps: one for every notch it is turned past, none gets lost. The control for the other way does the same sum,
    so the two always agree. was: [notches tapped so far, where the dial is, on until, next from, last seen, which way]"""
    x = v * float(b["step"]) / 2
    if was is None or now - was[4] > 0.4:                 # first look, or the joysticks were not in use: only remember the place
        was = [round(x), round(x), 0.0, 0.0, now, 0]
    was[4] = now
    if abs(x - was[1]) > 0.7:                             # a little more than half, so a dial between two notches doesn't chatter
        was[1] = round(x)
    if was[0] != was[1] and now >= was[3]:
        was[5] = 1 if was[1] > was[0] else -1
        was[0], was[2], was[3] = was[0] + was[5], now + 0.05, now + 0.1
    return was, now < was[2] and was[5] == (1 if b.get("direction", "+") == "+" else -1)


def zone(b, v, was, now):
    """A dial cut in parts, like the ranges of a gearbox: one tap when it comes into this part. was: [part, on until, last seen]"""
    i, n = int(b["zone"][0]), int(b["zone"][1])
    x = (v + 1) / 2 * n
    here = min(n - 1, max(0, int(x)))
    if was is None or now - was[2] > 0.4:
        was = [here, 0.0, now]
    if here != was[0] and (x < was[0] - 0.12 or x > was[0] + 1.12):         # a bit past the border
        was[0], was[1] = here, now + 0.08 if here == i else 0.0
    was[2] = now
    return was, now < was[1]


def follow(b, v, was, now):
    """A dial that something in the game follows, like the pitch of a blade: turn it a third, and the key is held for a third of
    the time the whole way takes. was: [where the blade should be now, which way it is going, last seen]. The other key's control does the same sum."""
    x, secs = (v + 1) / 2, float(b["follow"])
    if was is None or now - was[2] > 0.4:                 # first look, or the joysticks were not in use: only remember the place
        was = [x, 0, now]
    p, d, dt = was[0], was[1], now - was[2]
    to = 1.15 if x > 0.97 else -0.15 if x < 0.03 else x   # at the ends a bit longer, so it really gets there
    if not d and abs(x - p) > 0.03:
        d = 1 if x > p else -1
    if d:
        p += d * dt / secs
        if d * (p - to) >= 0:
            p, d = x, 0
        elif d * (p - x) > 0.05 and to == x:              # turned back meanwhile
            d = 0
    was[:] = [p, d, now]
    return was, d == (1 if b.get("direction", "+") == "+" else -1)


def travel(cfg, i, raw):
    """-1..1 of how far this joystick itself can go: the middle and both ends come from the measuring."""
    if i >= DIAL:
        return clip(raw)
    t = cfg.get("travel", {}).get(str(i))
    c, lo, hi = (t["mid"], t["lo"], t["hi"]) if t else (0.0, -REACH, REACH)
    d = raw - c
    return clip(d / (max(0.1, (hi - c) if d > 0 else (c - lo)) * EDGE))


def dead(cfg, i):
    """The dead zone, never smaller than what this joystick misses its middle by when it is let go."""
    return max(float(cfg["feel"]["deadzone"]), float(cfg.get("travel", {}).get(str(i), {}).get("slack", 0.0)))


def is_camera(b):
    return b["layer"] == "Camera" or (b["dst_kind"] == "mouse" and b.get("dst_mouse", "").startswith("Move")) or " look " in b["note"] or "camera" in b["note"].split("(")[0].lower()


def stick_value(cfg, b, axes):
    """What this binding makes of its joystick, -1..1."""
    i, f = int(b["src_index"]), cfg["feel"]
    if i >= DIAL:
        v = clip(-axes[i] if b.get("invert") else axes[i])
        if b["dst_kind"] == "axis" and b.get("dst_axis") in ("LT", "RT"):      # a trigger: nothing at one end, all the way at the other
            return clip((v + 1) / 2)
        return clip(apply_deadzone(v, 0.05))
    mw = b.get("mix_with")  # [axis index, scale]: throttle + steering for tank tracks
    if f["mode"] == "old":
        dz = float(cfg.get("deadzone", 0.03))
        v = apply_deadzone(axes[i], dz)
        if mw and int(mw[0]) < len(axes):
            v = clip(v + float(mw[1]) * apply_deadzone(axes[int(mw[0])], dz))
        v = apply_deadzone(-v if b.get("invert") else v, float(b.get("deadzone") or 0))
        return soft(v, float(b.get("expo") or 0)) * (1 if b["dst_kind"] in ("key", "button") else float(b.get("scale", 1)))
    v = apply_deadzone(travel(cfg, i, axes[i]), dead(cfg, i))
    if mw and int(mw[0]) < len(axes):
        j = int(mw[0])
        v = clip(v + float(mw[1]) * apply_deadzone(travel(cfg, j, axes[j]), dead(cfg, j)))
    v = soft(-v if b.get("invert") else v, float(f["curve"])) * float(b.get("sens", 1.0))
    if is_camera(b):
        return clip(v) * min(1.0, abs(float(b.get("scale", 1)))) * float(f["camera"])
    v = clip(v * float(f["sens"]))
    k = float(f["kick"])                         # jumps over the dead zone the game itself has
    return v if not v or not k or b["dst_kind"] != "axis" else (1.0 if v > 0 else -1.0) * (k + (1 - k) * abs(v))


def feel_value(cfg, i, axes):
    """One joystick direction with today's settings, for the picture in the window."""
    return stick_value(cfg, {**SPARE, "src_index": i, "deadzone": cfg.get("deadzone", 0.03) if cfg["feel"]["mode"] == "old" else 0}, axes)


QUICK = 0.4             # seconds
SPRING = {14}            # switch positions that only last while a finger is on them; the radio decides (radio.py)


def switch_active(ls, axes, buttons):
    t, i = ls.get("type", "none"), int(ls.get("index", 0))
    if t == "button":
        return i < len(buttons) and buttons[i]
    if t == "axis" and i < len(axes):
        th = float(ls.get("threshold", 0.5))
        return axes[i] > th if th >= 0 else axes[i] < th
    return False


def active_layer(cfg, axes, buttons):
    if switch_active(cfg.get("camera_switch", {}), axes, buttons):
        return "Camera"
    return "Layer B" if switch_active(cfg.get("layer_switch", {}), axes, buttons) else "Layer A"


def belongs(b, prof):
    """Is this binding meant for this machine?"""
    return not (b.get("off") or (b.get("profile") and prof and b["profile"] != prof) or (prof and prof in b.get("not_profiles", [])))


def compute_outputs(cfg, axes, buttons, state=None, now=None):
    """Returns ({device: {"axes": {name: -1..1}, "buttons": {n: bool}}}, active layer, numbers of the bindings that do something)."""
    xbox, now, out, doing = cfg.get("output", "xbox") == "xbox", now or time.time(), {}, []
    state = {} if state is None else state

    def place(b):
        """The device, the kind and the name this binding writes to."""
        k = b["dst_kind"]
        if k == "key":
            return "keys", "buttons", b.get("dst_key", "M")
        if k == "mouse":
            m = b.get("dst_mouse", "MoveX")
            return "mouse", "axes" if m.startswith("Move") else "buttons", m
        dev = 1 if xbox else int(b["dst_device"])
        return (dev, "axes", b["dst_axis"]) if k == "axis" else (dev, "buttons", b.get("dst_xbutton", "A") if xbox else int(b["dst_button"]))
    # every output that is used anywhere starts centred / released, so whatever isn't active lets go of its controls
    for b in cfg["bindings"]:
        if b["dst_kind"] == "set":
            continue
        dev, kind, name = place(b)
        out.setdefault(dev, {"axes": {}, "buttons": {}})[kind].setdefault(name, 0.0 if kind == "axes" else False)

    layer, prof = active_layer(cfg, axes, buttons), cfg.get("active_profile")
    held = lambda j: j < len(buttons) and buttons[j]
    for bi, b in enumerate(cfg["bindings"]):
        i = int(b["src_index"])
        if b["dst_kind"] == "set" or b["layer"] not in ("Always", layer) or not belongs(b, prof) or i >= len(axes if b["src_type"] == "axis" else buttons):
            continue
        dev, kind, name = place(b)
        if b["src_type"] == "axis":
            v = stick_value(cfg, b, axes)
        else:
            v = float(bool(buttons[i]) != bool(b.get("invert")))
        hs = float(b.get("hold_seconds", 0) or 0)
        if hs:                                   # only counts once it has been held this long
            start = state.get(("hold", bi)) or now if v > 0.5 else None
            state[("hold", bi)] = start
            v = 1.0 if start is not None and now - start >= hs else 0.0
        # "unless": these buttons force this binding off; "only_if": all of these must be on
        if any(held(j) for j in b.get("unless", [])) or not all(held(j) for j in b.get("only_if", [])):
            v = 0.0
        if kind == "axes":
            out[dev]["axes"][name] += v if b["src_type"] == "axis" else v * float(b.get("scale", 1.0))
            on = abs(v) > 0.02
        else:
            if b["src_type"] == "axis" and b.get("follow") and i >= DIAL:
                state[bi], on = follow(b, v, state.get(bi), now)
            elif b["src_type"] == "axis" and b.get("zone") and i >= DIAL:
                state[bi], on = zone(b, v, state.get(bi), now)
            elif b["src_type"] == "axis" and b.get("step") and i >= DIAL:
                state[bi], on = notches(b, v, state.get(bi), now)
            elif b["src_type"] == "axis":
                th = float(b.get("threshold", 0.5))
                on = v > th if b.get("direction", "+") == "+" else v < -th
            else:
                on = v > 0.5
            if b.get("pulse"):                   # switch position -> game toggle: tap once whenever the switch changes
                was = state.get(bi)                 # [where the switch is, on until, when it was flipped]
                if was is None or was[0] != on:
                    tap = was and (on or (b["pulse"] != "in" and (b["src_type"] != "button" or i not in SPRING)))      # "in": only when it gets there. A switch that springs back: only the press counts
                    if tap and b["pulse"] != "in" and b["src_type"] == "button" and i not in SPRING and now - was[2] < QUICK:
                        state[bi] = (on, was[1], 0.0)          # there and back at once is one tap: that puts a switch right that got the wrong way round
                    else:
                        state[bi] = (on, now + 0.15 if tap else 0.0, now if tap else 0.0)
                on = now < state[bi][1]
            if on:
                out[dev]["buttons"][name] = True
        if on:
            doing.append(bi)
    for d in out.values():
        for k, v in d["axes"].items():
            d["axes"][k] = clip(v)
    return out, layer, doing


class VJoyOutput:
    def __init__(self):
        self.devs, self.last = {}, {}

    def send(self, out):
        for dev_id, d in out.items():
            dev = self.devs.get(dev_id)
            if dev is None:
                dev = pyvjoy.VJoyDevice(dev_id)
                self.devs[dev_id] = dev
            for name, v in d["axes"].items():
                val = int(round(VJOY_MIN + (v + 1.0) / 2.0 * (VJOY_MAX - VJOY_MIN)))
                key = (dev_id, "a", name)
                if self.last.get(key) != val:
                    dev.set_axis(VJOY_AXES[name], val)
                    self.last[key] = val
            for n, on in d["buttons"].items():
                key = (dev_id, "b", n)
                if self.last.get(key) != on:
                    dev.set_button(n, 1 if on else 0)
                    self.last[key] = on

    def release_all(self):
        for (dev_id, kind, ident) in list(self.last):
            dev = self.devs.get(dev_id)
            try:
                if kind == "a":
                    dev.set_axis(VJOY_AXES[ident], VJOY_CENTER)
                else:
                    dev.set_button(ident, 0)
            except Exception:
                pass
        self.last.clear()
        self.devs.clear()


class MouseOutput:
    """Moves the Windows mouse (relative, like a real mouse) and holds mouse buttons."""
    FLAGS = {"LeftButton": (0x0002, 0x0004), "RightButton": (0x0008, 0x0010), "MiddleButton": (0x0020, 0x0040)}
    WHEEL = {"WheelUp": 120, "WheelDown": -120}

    def __init__(self):
        import ctypes
        from ctypes import wintypes

        class MOUSEINPUT(ctypes.Structure):
            _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                        ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

        class _U(ctypes.Union):
            _fields_ = [("mi", MOUSEINPUT), ("pad", ctypes.c_byte * 32)]

        class INPUT(ctypes.Structure):
            _anonymous_ = ("u",)
            _fields_ = [("type", wintypes.DWORD), ("u", _U)]

        self.ctypes, self.INPUT = ctypes, INPUT
        self.send_input = ctypes.windll.user32.SendInput
        self.fx = self.fy = 0.0
        self.pressed = set()

    def _mouse(self, dx=0, dy=0, flags=0x0001, data=0):
        inp = self.INPUT()
        inp.type = 0  # INPUT_MOUSE
        inp.mi.dx, inp.mi.dy, inp.mi.dwFlags, inp.mi.mouseData = int(dx), int(dy), flags, data & 0xFFFFFFFF
        self.send_input(1, self.ctypes.byref(inp), self.ctypes.sizeof(inp))

    def send(self, part, speed, dt):
        part = part or {"axes": {}, "buttons": {}}
        self.fx += part["axes"].get("MoveX", 0.0) * speed * dt
        self.fy += part["axes"].get("MoveY", 0.0) * speed * dt
        dx, dy = int(self.fx), int(self.fy)
        if dx or dy:
            self.fx -= dx
            self.fy -= dy
            self._mouse(dx, dy)
        for name, on in part["buttons"].items():
            if name in self.WHEEL:
                if on and name not in self.pressed:
                    self._mouse(flags=0x0800, data=self.WHEEL[name])
                (self.pressed.add if on else self.pressed.discard)(name)
                continue
            if name not in self.FLAGS:
                continue
            if on and name not in self.pressed:
                self._mouse(flags=self.FLAGS[name][0])
                self.pressed.add(name)
            elif not on and name in self.pressed:
                self._mouse(flags=self.FLAGS[name][1])
                self.pressed.discard(name)

    def release_all(self):
        for name in [n for n in self.pressed if n in self.FLAGS]:
            try:
                self._mouse(flags=self.FLAGS[name][1])
            except Exception:
                pass
        self.pressed.clear()
        self.fx = self.fy = 0.0


class KeyOutput:
    """Holds keyboard keys down (scan codes, which games read)."""
    NAMES = {"Space": 0x20, "Backspace": 0x08, "Enter": 0x0D, "Tab": 0x09, "Shift": 0x10, "Ctrl": 0x11, "Alt": 0x12,
             "Esc": 0x1B, "F1": 0x70, "Up": 0x26, "Down": 0x28, "Left": 0x25, "Right": 0x27,
             "/": 0xBF, ",": 0xBC, ".": 0xBE,
             **{f"Keypad {n}": 0x60 + n for n in range(10)}}

    def __init__(self):
        import ctypes
        from ctypes import wintypes

        class KEYBDINPUT(ctypes.Structure):
            _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                        ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

        class _U(ctypes.Union):
            _fields_ = [("ki", KEYBDINPUT), ("pad", ctypes.c_byte * 32)]

        class INPUT(ctypes.Structure):
            _anonymous_ = ("u",)
            _fields_ = [("type", wintypes.DWORD), ("u", _U)]

        self.ctypes, self.INPUT = ctypes, INPUT
        self.user32 = ctypes.windll.user32
        self.down, self.count = set(), {}

    def _vk(self, name):
        if name in self.NAMES:
            return self.NAMES[name]
        if len(name) == 1 and name.isalnum():
            return ord(name.upper())
        raise ValueError(f"unknown key {name}")

    def _key(self, name, up):
        vk = self._vk(name)
        scan = self.user32.MapVirtualKeyW(vk, 0)
        inp = self.INPUT()
        inp.type = 1  # INPUT_KEYBOARD
        inp.ki.wVk, inp.ki.wScan = 0, scan
        inp.ki.dwFlags = 0x0008 | (0x0002 if up else 0)  # SCANCODE (+ KEYUP)
        if vk in (0x25, 0x26, 0x27, 0x28):
            inp.ki.dwFlags |= 0x0001  # extended key
        self.user32.SendInput(1, self.ctypes.byref(inp), self.ctypes.sizeof(inp))

    def _press(self, name, up):
        """One key, or keys together like "Alt+O". Alt stays down until the last one that needs it lets go."""
        parts = name.split("+")
        for k in reversed(parts) if up else parts:
            n = self.count.get(k, 0)
            self.count[k] = max(0, n - 1) if up else n + 1
            if (n == 1) if up else (n == 0):
                self._key(k, up)

    def send(self, part):
        for name, on in (part or {"buttons": {}})["buttons"].items():
            if on and name not in self.down:
                if self.count.get("Alt") and name in ("Tab", "Esc", "Space"):          # with Alt, Windows would leave the game
                    continue
                self._press(name, False)
                self.down.add(name)
            elif not on and name in self.down:
                self._press(name, True)
                self.down.discard(name)

    def release_all(self):
        for name in list(self.down):
            try:
                self._press(name, True)
            except Exception:
                pass
        self.down.clear()
        self.count.clear()

    @classmethod
    def knows(cls, name):
        return all(k in cls.NAMES or (len(k) == 1 and k.isalnum()) for k in name.split("+"))


class XboxOutput:
    """One virtual Xbox 360 controller (ViGEmBus via vgamepad)."""

    def __init__(self):
        self.pad = vg.VX360Gamepad()
        self.last = None

    def send(self, out):
        axes, buttons = {}, {}
        for d in out.values():
            axes.update(d["axes"])
            buttons.update(d["buttons"])
        state = (tuple(sorted(axes.items())), tuple(sorted(buttons.items())))
        if state == self.last:
            return
        self.last = state
        p = self.pad
        p.left_joystick_float(x_value_float=axes.get("LeftX", 0.0), y_value_float=axes.get("LeftY", 0.0))
        p.right_joystick_float(x_value_float=axes.get("RightX", 0.0), y_value_float=axes.get("RightY", 0.0))
        p.left_trigger_float(value_float=max(0.0, axes.get("LT", 0.0)))
        p.right_trigger_float(value_float=max(0.0, axes.get("RT", 0.0)))
        for name, on in buttons.items():
            if name not in XBOX_BUTTON_NAMES:
                continue
            (p.press_button if on else p.release_button)(button=xbox_button_const(name))
        p.update()

    def release_all(self):
        try:
            self.pad.reset()
            self.pad.update()
        except Exception:
            pass
        self.last = None


def fix_radio_buttons(btn, cfg):
    """The Boxer's USB button ranges overlap: SD flipped also lights button 6 (SC up) and SC down
    also lights button 5 (SB bottom). Work out the real switch positions from the buttons that
    don't overlap: SC up = neither SC middle (7) nor SC down (8); SB bottom only if SC isn't down."""
    if not cfg.get("radio_overlap_fix", True) or len(btn) < 11:
        return btn
    b = list(btn)
    b[6] = (not btn[7]) and (not btn[8])
    b[5] = btn[5] and not btn[8]
    return b


def is_radio(name):
    n = name.lower()
    return any(w in n for w in ("boxer", "radiomaster", "edgetx", "opentx", "tx16s", "tx12", "zorro"))


# ----------------------------------------------------------------- names people understand
MACHINES = [("foot", "On foot"), ("excavator", "Excavator"), ("dozer", "Dozer"), ("loader", "Loader"), ("rampant", "Rampant"), ("hauler", "Hauler")]


def machines(cfg):
    """All machines: the ones BoxStick comes with, and the ones added in the window."""
    return MACHINES + [(m["id"], m["name"]) for m in cfg.get("machines", [])]


def give(bindings, machine, copies=(), drop=None):
    """The controls after a machine got copies of others. drop: numbers of its own that make room, or None for all of them.
    A control that several machines share is only taken off this one."""
    out = []
    for i, b in enumerate(copy.deepcopy(bindings)):
        if (belongs(b, machine) or b.get("profile") == machine) if drop is None else i in drop:
            if b.get("profile"):
                continue
            b["not_profiles"] = sorted(set(b.get("not_profiles", [])) | {machine})
        out.append(b)
    for b in copy.deepcopy(list(copies)):
        b.update(name=nice_name(b), profile=machine)
        b.pop("not_profiles", None)
        out.append(b)
    return out


NAMES = {"Drive (stick, dozer)": "Drive forward and back", "Steer": "Steer", "Arm up/down": "Arm or blade up and down", "Bucket tilt": "Bucket or blade tilt",
         "Camera up/down (SF)": "Camera up and down", "Camera left/right (SF)": "Camera left and right", "Horn SF": "Horn",
         "Hold LB (off for SE camera / SC blade)": "Right joystick moves the blade", "Hold LB (off for SE camera)": "Right joystick moves the arm",
         "Hold LB (bed on right stick; off for SE camera)": "Right joystick moves the bed",
         "Hold grade SA": "Hold grade", "Auto (hold grade) SA": "Hold grade", "Blade angle SC up (SD off)": "Blade angle left", "Blade angle SC down (SD off)": "Blade angle right",
         "Blade pitch SC up (SD on)": "Blade pitch up", "Blade pitch SC down (SD on)": "Blade pitch down", "Bucket release SD": "Bucket release", "Lights SC up": "Lights",
         "Warning light SC up": "Warning light", "DIG (SD normal) swing (left stick L/R)": "Swing", "DIG (SD normal) arm (left stick fwd/back)": "Arm",
         "DIG (SD normal) boom (right stick fwd/back)": "Boom", "DIG (SD normal) bucket (right stick L/R)": "Bucket",
         "DRIVE (SD flipped) left track fwd": "Left track forward", "DRIVE (SD flipped) left track back": "Left track back",
         "DRIVE (SD flipped) right track fwd": "Right track forward", "DRIVE (SD flipped) right track back": "Right track back",
         "Camera L/R (SE)": "Camera left and right", "Camera up/down (SE)": "Camera up and down",
         "DRIVE (SD flipped) camera L/R (right stick)": "Camera left and right", "DRIVE (SD flipped) camera up/down (right stick)": "Camera up and down",
         "walk fwd/back (left stick)": "Walk forward and back", "walk sideways (left stick)": "Walk sideways",
         "look up/down (right stick)": "Look up and down", "look left/right (right stick)": "Look left and right",
         "Claw close: SC up -> key O": "Claw close", "Claw open: SC down -> key U": "Claw open",
         "Blade angle SC up (SD off) -> key E": "Blade angle, key E", "Blade angle SC down (SD off) -> key Q": "Blade angle, key Q",
         "Blade pitch SC up (SD flipped) -> key X": "Blade pitch, key X", "Blade pitch SC down (SD flipped) -> key Z": "Blade pitch, key Z",
         "Ripper up: SB top": "Ripper up", "Ripper down: SB bottom": "Ripper down", "Float SB bottom (tap on each change)": "Float"}


def nice_name(b):
    if b.get("name"):
        return b["name"]
    n = b["note"].strip()
    for w in ("EXC ", "FOOT ", "DOZER ", "LOADER ", "HAULER ", "RAMPANT "):
        if n.startswith(w):
            n = n[len(w):]
    return NAMES.get(n, n) or "No name yet"
