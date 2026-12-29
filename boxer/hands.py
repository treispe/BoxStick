"""Notices when the person takes the mouse or the keyboard. It listens to the devices themselves, so what Steam, a game or
we ourselves send never counts, and a joystick that is moved always wins from a mouse that shakes along on the desk."""
import collections
import struct
import threading
import time

FKEYS = range(0x77, 0x7C)       # F8 to F12 choose a machine
HAND, SHOVE = 60, 900           # how far a mouse goes in 0.3 s when a hand moves it: normally, and while a joystick is in use


class Hands:
    def __init__(self, listen=True):
        self.lock, self.held, self.skip = threading.Lock(), set(), set(FKEYS)      # skip: keys that choose a machine
        self.press, self.moves, self.state = None, collections.deque(), "off"
        if listen:
            threading.Thread(target=self.run, daemon=True).start()

    # ---------- from the devices
    def key(self, vk, up, now):
        with self.lock:
            if up:
                self.held.discard(vk)
            elif vk not in self.held and vk not in self.skip and 0 < vk < 255:
                self.held.add(vk)
                self.press = (now, "a key")

    def mouse(self, dx, dy, button, now):
        with self.lock:
            if button:
                self.press = (now, "a mouse button")
            self.moves.append((now, dx, dy))

    def run(self):
        try:
            self.listen()
        except Exception as ex:
            self.state = "not available: %s" % ex       # then the joysticks simply keep control

    def listen(self):
        import ctypes
        from ctypes import wintypes as w
        u = ctypes.WinDLL("user32", use_last_error=True)
        k = ctypes.WinDLL("kernel32", use_last_error=True)

        class Device(ctypes.Structure):
            _fields_ = [("page", ctypes.c_ushort), ("usage", ctypes.c_ushort), ("flags", w.DWORD), ("target", w.HWND)]
        k.GetModuleHandleW.restype, k.GetModuleHandleW.argtypes = w.HMODULE, [w.LPCWSTR]
        u.CreateWindowExW.restype = w.HWND
        u.CreateWindowExW.argtypes = [w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD] + [ctypes.c_int] * 4 + [w.HWND, w.HMENU, w.HINSTANCE, w.LPVOID]
        u.RegisterRawInputDevices.argtypes = [ctypes.POINTER(Device), w.UINT, w.UINT]
        u.GetRawInputData.restype = w.UINT
        u.GetRawInputData.argtypes = [w.LPVOID, w.UINT, w.LPVOID, ctypes.POINTER(w.UINT), w.UINT]
        u.GetMessageW.argtypes = [ctypes.POINTER(w.MSG), w.HWND, w.UINT, w.UINT]
        u.DispatchMessageW.argtypes = [ctypes.POINTER(w.MSG)]
        win = u.CreateWindowExW(0, "STATIC", "BoxStick hands", 0, 0, 0, 0, 0, w.HWND(-3), None, k.GetModuleHandleW(None), None)
        if not win:
            raise ctypes.WinError(ctypes.get_last_error())
        both = (Device * 2)(Device(1, 2, 0x100, win), Device(1, 6, 0x100, win))         # mouse and keyboard, also while the game is in front
        if not u.RegisterRawInputDevices(both, 2, ctypes.sizeof(Device)):
            raise ctypes.WinError(ctypes.get_last_error())
        self.state, msg = "ready", w.MSG()
        buf, head = ctypes.create_string_buffer(256), 8 + 2 * ctypes.sizeof(ctypes.c_void_p)
        while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == 0x00FF:
                size = w.UINT(256)
                n = u.GetRawInputData(ctypes.c_void_p(msg.lParam), 0x10000003, buf, ctypes.byref(size), head)
                if n != 0xFFFFFFFF and n >= head + 16:
                    self.packet(buf.raw[:n], head, time.time())
            u.DispatchMessageW(ctypes.byref(msg))

    def packet(self, raw, head, now):
        """One event as Windows gives it. Without a device it was made by a program."""
        kind = struct.unpack_from("<I", raw, 0)[0]
        if not int.from_bytes(raw[8:8 + (head - 8) // 2], "little"):
            return
        if kind == 1:
            _, flags, _, vk = struct.unpack_from("<4H", raw, head)
            self.key(vk, bool(flags & 1), now)
        elif kind == 0:
            flags, _, buttons, _, _, dx, dy = struct.unpack_from("<4HIii", raw, head)
            if flags & 1:                               # a pen or a remote screen gives places, not steps
                dx, dy = 8, 0
            self.mouse(dx, dy, buttons & 0x0555, now)   # only presses, not letting go

    # ---------- for the program
    def poll(self, now, using):
        """What the person just did, or nothing. using: a joystick is being used right now."""
        with self.lock:
            while self.moves and now - self.moves[0][0] > 0.3:
                self.moves.popleft()
            p, self.press = self.press, None
            if p and now - p[0] < 0.5:
                return p[1]
            far = abs(sum(m[1] for m in self.moves)) + abs(sum(m[2] for m in self.moves))       # shaking to and fro adds up to nothing
            if len(self.moves) >= 4 and far > (SHOVE if using else HAND):
                self.moves.clear()
                return "the mouse"
        return ""


class Turn:
    """Who has control: the joysticks, or the mouse and keyboard."""
    def __init__(self):
        self.free, self.ref, self.why = False, None, ""
        self.last, self.moved = None, 0.0

    def using(self, now, axes, push):
        """Is a joystick moving, or being held away from its middle?"""
        a = list(axes[:4])
        if self.last is None or len(a) != len(self.last):
            self.last = a
        elif any(abs(x - y) > 0.05 for x, y in zip(a, self.last)):
            self.last, self.moved = a, now
        return now - self.moved < 1.0 or any(abs(p) > 0.25 for p in push)

    def human(self, why, axes, buttons):
        self.free, self.why, self.ref = True, why, (list(axes[:4]), list(buttons))

    def boxer(self, axes, buttons):
        """A joystick that is moved, or a switch that is flipped, takes control back."""
        if self.free and (len(self.ref[0]) != len(axes[:4]) or any(abs(a - b) > 0.08 for a, b in zip(self.ref[0], axes)) or list(buttons) != self.ref[1]):
            self.free = False
