"""Learns how far these joysticks really go and where they rest, so all the way is full speed. Hands stay on the joysticks."""
AX = 4                  # left sideways, left up/down, right up/down, right sideways


class Measure:
    def __init__(self):
        self.step, self.t, self.why = "rest", None, ""
        self.mid, self.lo, self.hi = [0.0] * AX, [0.0] * AX, [0.0] * AX
        self.win, self.count, self.armed, self.samples = [], [0, 0], [False, False], [[], []]
        self.result = None

    def still(self, now, ax, secs, tol=0.02):
        """True when nothing moved for a while."""
        self.win.append((now, ax))
        while self.win and now - self.win[0][0] > secs:
            self.win.pop(0)
        if len(self.win) < 5 or now - self.win[0][0] < secs * 0.85:
            return False
        return all(max(w[1][i] for w in self.win) - min(w[1][i] for w in self.win) < tol for i in range(AX))

    def near(self, ax, i):
        return abs(ax[i] - self.mid[i]) < 0.35 * min(self.hi[i] - self.mid[i], self.mid[i] - self.lo[i])

    def reached(self):
        """How far each of the eight ways was pushed, 0..1 of what is needed."""
        return [[min(1.0, (self.mid[i] - self.lo[i]) / 0.3), min(1.0, (self.hi[i] - self.mid[i]) / 0.3)] for i in range(AX)]

    def tick(self, now, axes):
        if len(axes) < AX or self.step == "done":
            return
        ax, self.why = list(axes[:AX]), ""
        calm = self.still(now, ax, 1.0 if self.step == "rest" else 0.45)
        if self.step == "rest":
            far = [i for i in range(AX) if abs(ax[i]) > 0.5]
            if far:
                self.why = "The %s joystick isn't in the middle." % ("left" if far[0] < 2 else "right")
            elif calm:
                self.mid, self.lo, self.hi = ax[:], ax[:], ax[:]
                self.go("round")
        elif self.step == "round":
            self.lo, self.hi = [min(a, b) for a, b in zip(self.lo, ax)], [max(a, b) for a, b in zip(self.hi, ax)]
            if min(min(r) for r in self.reached()) >= 1 and calm and all(self.near(ax, i) for i in range(AX)):
                self.samples = [[ax[0:2]], [ax[2:4]]]
                self.go("flick")
        elif self.step == "flick":
            self.lo, self.hi = [min(a, b) for a, b in zip(self.lo, ax)], [max(a, b) for a, b in zip(self.hi, ax)]
            for k in (0, 1):
                two = (2 * k, 2 * k + 1)
                if any(not self.near(ax, i) for i in two):
                    self.armed[k] = True
                elif self.armed[k] and calm:
                    self.armed[k] = False
                    self.samples[k].append(ax[two[0]:two[1] + 1])
                    self.count[k] = min(3, self.count[k] + 1)
            if min(self.count) >= 3:
                self.finish()

    def go(self, step):
        self.step, self.win = step, []

    def finish(self):
        from .core import EDGE
        self.result = {}
        for i in range(AX):
            v = [s[i % 2] for s in self.samples[i // 2]] or [self.mid[i]]
            mid = (min(v) + max(v)) / 2
            side = max(0.1, min(self.hi[i] - mid, mid - self.lo[i])) * EDGE
            self.result[str(i)] = {"mid": round(mid, 4), "lo": round(self.lo[i], 4), "hi": round(self.hi[i], 4),
                                   "slack": round(min(0.12, (max(v) - min(v)) / 2 / side + 0.006), 4)}
        self.go("done")

    def state(self):
        return {"step": self.step, "why": self.why, "reached": self.reached() if self.step != "rest" else [[0, 0]] * AX, "count": self.count, "result": self.result}
