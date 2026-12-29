"""Reads which machine the game shows, from the name in its bottom left panel."""


def name_fingerprint(g, w, h, k=1.0):
    """g: greyscale bytes (w*h) of the bottom-left screen area.  Finds the top edge of the game's
    black machine panel (its height differs per machine) and returns a 64-cell profile of the
    bright lettering in the name row just below it, plus the band itself (for debugging).
    Returns (None, None) when no panel is on screen."""
    # The panel sits on the bottom edge: a light grey body (~204) under a dark title bar (~18) that
    # holds the machine name. Its right part is always empty, so look there: walk up from the bottom
    # through the light body, then through the dark bar; the bar's top edge is what we want.
    xa, xb = int(w * 0.56), int(w * 0.80)
    span = max(1, xb - xa)

    def flat(y, lo, hi):
        return sum(1 for x in range(xa, xb) if lo <= g[y * w + x] <= hi) >= 0.95 * span

    def darkish(y):
        return sum(1 for x in range(xa, xb) if 14 <= g[y * w + x] <= 22) >= 0.6 * span

    if not flat(h - 1, 150, 255):          # the light panel body must reach the bottom
        return None, None
    y = h - 1
    while y > 0 and not darkish(y):         # up through the body (its text is mid-grey, not this dark)
        y -= 1
    bar_bottom = y
    if bar_bottom < 1 or not (flat(bar_bottom + 1, 150, 255) or flat(min(h - 1, bar_bottom + 2), 150, 255)):
        return None, None
    top = bar_bottom - int(16 * k)          # the title bar is ~17 px tall at 1440p
    if top < 1:
        return None, None
    dark_rows = sum(1 for yy in range(top, bar_bottom + 1)
                    if sum(1 for x in range(xa, xb) if 14 <= g[yy * w + x] <= 22) >= 0.6 * span)
    if dark_rows < 0.7 * (bar_bottom - top + 1):   # no dark title bar there -> not the panel
        return None, None
    y0, y1 = top + int(4 * k), min(h, top + int(15 * k) + 1)
    cx0, cx1 = int(w * 0.12), int(w * 0.88)
    cols = 64
    fp = []
    for c in range(cols):
        x0 = cx0 + c * (cx1 - cx0) // cols
        x1 = max(x0 + 1, cx0 + (c + 1) * (cx1 - cx0) // cols)
        fp.append(sum(1 for y in range(y0, y1) for x in range(x0, x1) if g[y * w + x] > 42))
    band = (w, y1 - y0, bytes(g[y * w + x] for y in range(y0, y1) for x in range(w)))
    return fp, band


def fingerprint_distance(a, b):
    """0 = same lettering, 1 = completely different."""
    if not a or not b or len(a) != len(b):
        return 9.0
    sm = lambda v: [sum(v[max(0, i - 2):i + 3]) for i in range(len(v))]   # forgive a pixel or two of shift
    a, b = sm(a), sm(b)
    return sum(abs(x - y) for x, y in zip(a, b)) / max(1, sum(a) + sum(b))


class ScreenReader:
    """Reads the machine name ("LOADER", "HAULER"...) from the game's bottom-left panel with plain
    Windows GDI (no extra packages)."""
    REGION = (0.0, 0.075, 0.70, 0.985)   # x from..to, y from..to, as fractions of the screen

    def __init__(self):
        import ctypes
        self.ct = ctypes
        self.u32, self.g32 = ctypes.windll.user32, ctypes.windll.gdi32
        self.sw, self.sh = self.u32.GetSystemMetrics(0), self.u32.GetSystemMetrics(1)
        self.last_raw = None

    def grab(self):
        ct = self.ct
        x0 = int(self.REGION[0] * self.sw); x1 = int(self.REGION[1] * self.sw)
        y0 = int(self.REGION[2] * self.sh); y1 = int(self.REGION[3] * self.sh)
        w, h = max(1, x1 - x0), max(1, y1 - y0)
        hdc = self.u32.GetDC(0)
        mdc = self.g32.CreateCompatibleDC(hdc)
        bmp = self.g32.CreateCompatibleBitmap(hdc, w, h)
        self.g32.SelectObject(mdc, bmp)
        self.g32.BitBlt(mdc, 0, 0, w, h, hdc, x0, y0, 0x00CC0020)  # SRCCOPY

        class BMI(ct.Structure):
            _fields_ = [("biSize", ct.c_uint32), ("biWidth", ct.c_int32), ("biHeight", ct.c_int32),
                        ("biPlanes", ct.c_uint16), ("biBitCount", ct.c_uint16), ("biCompression", ct.c_uint32),
                        ("biSizeImage", ct.c_uint32), ("biXPelsPerMeter", ct.c_int32),
                        ("biYPelsPerMeter", ct.c_int32), ("biClrUsed", ct.c_uint32), ("biClrImportant", ct.c_uint32)]
        bmi = BMI()
        bmi.biSize, bmi.biWidth, bmi.biHeight = ct.sizeof(BMI), w, -h
        bmi.biPlanes, bmi.biBitCount = 1, 32
        buf = (ct.c_ubyte * (w * h * 4))()
        self.g32.GetDIBits(mdc, bmp, 0, h, buf, ct.byref(bmi), 0)
        self.g32.DeleteObject(bmp); self.g32.DeleteDC(mdc); self.u32.ReleaseDC(0, hdc)
        data = bytes(buf)
        g = bytes((data[i] + data[i + 1] + data[i + 2]) // 3 for i in range(0, len(data), 4))
        fp, band = name_fingerprint(g, w, h, self.sh / 1440.0)
        self.last_raw = band
        self.last_region = (w, h, g)
        return fp
