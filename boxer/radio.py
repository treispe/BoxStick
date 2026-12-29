"""Which RadioMaster radio it is, what it sends for each switch, and what is wrong with that."""
import json
import os

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "web", "radios.json"), encoding="utf-8") as f:
    RADIOS = {r["id"]: r for r in json.load(f)}
# our own number for every position: first, last, middle. The controls use these, so they stay the same on every radio
IDS = {"SA": (1, 2, 24), "SB": (3, 5, 4), "SC": (6, 8, 7), "SD": (9, 10, 25), "SE": (11, 12, 26), "SF": (13, 14, 27), "SG": (28, 29, 30), "SH": (31, 32, 33),
       **{"SW%d" % i: (None, 33 + i, None) for i in range(1, 7)}, **{"TR%d" % i: (None, 39 + i, None) for i in range(1, 9)}}
SIZE, LOOSE = 48, 64                    # buttons that belong to no switch come after 64
STAYS = ("SA", "SD", "SE")              # when one of these springs back, a press turns it on and the next press turns it off
WAYS = ["Push the left joystick to the right and hold it", "Push the left joystick forward and hold it",
        "Push the right joystick forward and hold it", "Push the right joystick to the right and hold it"]


def which(usb):
    """The radio's id from its USB name. Longer names first, so a TX16S MK3 isn't taken for a TX16S."""
    n = (usb or "").lower()
    hits = [(len(w), r["id"]) for r in RADIOS.values() for w in r["usb"] if w in n]
    return max(hits)[1] if hits else None


def springs(rid):
    """Numbers of the positions that only last while a finger is on them."""
    return {IDS[s][1] for s, d in RADIOS[rid]["sw"].items() if d.get("spring") and s not in STAYS} | set(range(34, 48))


def extra(rid, what):
    """What this radio has besides its joysticks and switches: "dials", "six" buttons that are one switch, "trims"."""
    return (RADIOS[rid].get("more") or {}).get(what)


def dials(rid):
    """The names of its dials and sliders. They are our directions 4, 5, 6 and 7."""
    return [d[0] for d in extra(rid, "dials") or []]


def switches(rid):
    """[(name, numbers of its positions from top to bottom)] of this radio."""
    r = RADIOS[rid]
    L = [(s, [IDS[s][0], IDS[s][2], IDS[s][1]] if d["n"] == 3 else [IDS[s][0], IDS[s][1]]) for s, d in r["sw"].items()]
    return L + ([("SW%d" % i, [None, 33 + i]) for i in range(1, 7)] if any(p[1] == "SW1" for p in r["plan"]) or extra(rid, "six") else []) + ([("TR%d" % i, [None, 39 + i]) for i in range(1, 9)] if extra(rid, "trims") else [])


def sends(rid, table):
    """Which of the extras (dials, six small buttons, trims) this radio was seen to send."""
    t = table or {"sw": {}}
    return {"dials": sorted(t.get("dials", {})), "six": "SW1" in t["sw"], "trims": sorted(s for s in t["sw"] if s.startswith("TR"))} if RADIOS[rid].get("more") else None


def planned(rid):
    """What the radio sends when it is set up as our guide says."""
    sw = {}
    for ch, s, n, b in RADIOS[rid]["plan"]:
        if b is None:
            sw[s] = {"a": ch - 1, "v": [-1, 0, 1]}
        elif RADIOS[rid]["edge"] and not RADIOS[rid]["adv"]:
            sw[s] = {"b": [None, [b, 1]]}
        else:
            sw[s] = {"b": [[b + i, 1] for i in range(n)]} if n > 1 else {"b": [None, [b, 1]]}
    return {"axes": [[0, 1], [1, 1], [2, 1], [3, 1]], "sw": sw}


def ours(rid):
    """What a Boxer sends for its buttons when the extras are set up as our guide says. Only the order of the directions differs per PC."""
    m, t = RADIOS[rid]["more"], planned(rid)
    t["sw"].update({"SW%d" % (i + 1): {"b": [None, [m["six"][1] + i, 1]]} for i in range(6)})
    t["sw"].update({"TR%d" % (i + 1): {"b": [None, [m["trims"][i][1], 1]]} for i in range(8)})       # the last one is number 0: EdgeTX 2.10 leaves out number 28
    return t


def known(order):
    """A Boxer set up as in our guide, without any check: which direction is what follows from the radio's own program.
    "sim": one stick is still on "Sim" there. EdgeTX up to 2.10 then gives its place to S1, so that stick is lost, and the last place repeats CH1."""
    t = ours("boxer")
    t["axes"], t["dials"] = ([[99, 1], [3, 1], [4, 1], [2, 1]], {"S1": [0, 1], "S2": [1, 1]}) if order == "sim" else ([[2, 1], [4, 1], [5, 1], [3, 1]], {"S1": [0, 1], "S2": [1, 1]})
    if order == "sim":
        t["sw"].pop("TR8")
    return t


def order(axes, now):
    """Told by the third and the last direction: with a stick on "Sim" they are the same one, to the last digit."""
    a, b = axes[2], axes[5]
    return "axis" if abs(a - b) > 0.004 else "sim" if abs(a) > 0.4 and abs(b) > 0.4 else now


def sound(table):
    """False for a check that went wrong: two joysticks on one direction."""
    got = [a[0] for a in table.get("axes", [])] + [d[0] for d in table.get("dials", {}).values()]
    return len(set(got)) == len(got)


class Translator:
    """From what the radio sends to our own numbers."""
    def __init__(self, rid, table):
        self.rid, self.table = rid, table
        self.sw = [(s, ids, table["sw"].get(s)) for s, ids in switches(rid)]
        self.last, self.on, self.was = {}, {}, {}
        used = {p[0] for _, _, t in self.sw if t and "b" in t for p in t["b"] if p}
        self.used, self.dials = used, {t["a"] for _, _, t in self.sw if t and "a" in t}
        self.turns = [table.get("dials", {}).get(n) for n in dials(rid)] if dials(rid) else None
        spring = {s for s, d in RADIOS[rid]["sw"].items() if d.get("spring")}
        self.latch = [s for s in STAYS if s in spring]

    def run(self, axes, buttons):
        get = lambda i: axes[i] if i < len(axes) else 0.0
        out_a = [get(a) * s for a, s in self.table["axes"]] + [0.0 if i in self.dials else v for i, v in enumerate(axes[4:], 4)]
        if self.turns:                                           # always our directions 4 and up
            out_a = out_a[:4] + [get(t[0]) * t[1] if t else 0.0 for t in self.turns]
        out = [False] * (LOOSE + len(buttons))
        for i, b in enumerate(buttons):
            if b and i not in self.used:
                out[LOOSE + i] = True
        for s, ids, t in self.sw:
            if not t:
                continue
            if "b" in t:
                at = next((p for p, f in enumerate(t["b"]) if f and f[0] < len(buttons) and bool(buttons[f[0]]) == bool(f[1])), None)
                if at is None:
                    at = next((p for p, f in enumerate(t["b"]) if f is None), self.last.get(s, 0))
            else:
                v = get(t["a"])
                at = min(range(len(t["v"])), key=lambda p: abs(v - t["v"][p]))
            self.last[s] = at
            if s in self.latch:
                if at and not self.was.get(s):
                    self.on[s] = not self.on.get(s, False)
                self.was[s] = at
                at = len(ids) - 1 if self.on.get(s) else 0
            if ids[at] is not None:
                out[ids[at]] = True
        return out_a, out


class Watch:
    """Notices while playing that two switches always move together: then the radio sends the same for both."""
    def __init__(self, rid):
        six = bool(extra(rid, "six"))                     # there the six buttons are one switch: one goes on, another off
        self.names = {i: s for s, ids in switches(rid) for i in ids if i is not None and not (six and s.startswith("SW"))}
        self.old, self.pairs, self.alone = None, {}, {}

    def see(self, buttons):
        if self.old is not None and len(self.old) == len(buttons) and buttons != self.old:
            who = sorted({self.names[i] for i in range(min(SIZE, len(buttons))) if buttons[i] != self.old[i] and i in self.names})
            if len(who) == 2:
                self.pairs[tuple(who)] = self.pairs.get(tuple(who), 0) + 1
            for s in who if len(who) == 1 else ():
                self.alone[s] = self.alone.get(s, 0) + 1
        self.old = list(buttons)

    def found(self):
        return [{"kind": "together", "sw": a, "with": b} for (a, b), n in self.pairs.items() if n >= 4 and (self.alone.get(a, 0) == 0 or self.alone.get(b, 0) == 0)]


class Teach:
    """Asks for every joystick and every switch once, and remembers what the radio sends for it."""
    def __init__(self, rid, size=(0, 0)):
        self.rid, self.steps, self.rest, self.far_since, self.peak, self.log = rid, [("still", None, 0)], None, None, {}, []
        self.quick = rid == "boxer" and size[0] == 6 and size[1] >= 28       # set up as in our guide: only the directions are asked
        self.steps += [("axis", i, 0) for i in range(4)] + [("top", None, 0)]
        self.more = bool(RADIOS[rid].get("more"))
        L = switches(rid)
        for s, ids in L:
            if s[:2] != "TR" and not (s[:2] == "SW" and extra(rid, "six")):
                self.steps += [("sw", s, p) for p in range(1, len(ids))]
        if self.more:
            self.steps += [("dial", s, p) for s in dials(rid) for p in range(3)] + ([("six", "SW1", 0)] if extra(rid, "six") else []) + [("sw", s, 1) for s, _ in L if s.startswith("TR")]
        if self.quick:
            self.steps = [("still", None, 0)] + [("axis", i, 0) for i in range(4)] + [("dial", "S1", 3), ("dial", "S2", 3)]
        self.dials, self.six, self.seen, self.first, self.press = {}, [], set(), None, False
        self.at, self.base, self.win, self.axes, self.snaps, self.missing = 0, None, [], [None] * 4, {}, []
        self.wait_back, self.since, self.now, self.result, self.problems, self.go_top = False, None, 0.0, None, [], False
        self.kept, self.last = False, None

    def go(self):
        """"Continue": the dial is where it was asked to be."""
        kind, _, p = self.steps[self.at] if self.result is None else (None, None, 0)
        if kind == "dial" and p == 0:
            self.press = True
        elif kind == "top":
            self.skip()

    def calm(self, now, ax, bt, secs, tol=0.04):
        self.win.append((now, ax, bt))
        while self.win and now - self.win[0][0] > secs:
            self.win.pop(0)
        w = self.win
        return len(w) > 4 and now - w[0][0] > secs * 0.8 and all(x[2] == bt for x in w) and all(max(x[1][i] for x in w) - min(x[1][i] for x in w) < tol for i in range(len(ax)))

    def differs(self, ax, bt, base, tol=0.25):
        return bt != base[1] or any(abs(a - b) > tol for a, b in zip(ax, base[0]))

    def next(self, now):
        self.at += 1
        self.win, self.since, self.rest, self.far_since, self.peak = [], now, None, None, {}
        if self.at >= len(self.steps):
            self.finish()

    def skip(self, now=None):
        """"Nothing happens": this one isn't sent."""
        kind, what, p = self.steps[self.at] if self.result is None else (None, None, 0)
        if kind == "dial" or kind == "six" or (kind == "sw" and what.startswith("TR")):      # an extra that isn't set up is no problem
            group = {"dial": lambda s: s[0] == "dial" and s[1] == what, "six": lambda s: s[0] == "six", "sw": lambda s: s[0] == "sw" and s[1].startswith("TR")}[kind]
            if kind == "sw":
                self.snaps.pop(what, None)
            while self.at + 1 < len(self.steps) and group(self.steps[self.at + 1]):
                self.at += 1
            self.wait_back, self.first, self.press = False, None, False
            self.base = self.last or self.base
            self.next(now or self.now)
        elif kind in ("axis", "sw"):
            if kind == "sw":
                self.missing.append(what)
                while self.at + 1 < len(self.steps) and self.steps[self.at + 1][1] == what:
                    self.at += 1
            self.wait_back = False
            self.next(now or self.now)
        elif kind == "top":
            self.base = None
            self.go_top = True

    def tick(self, now, axes, buttons):
        if self.result is not None or not axes:
            return
        self.now, self.since = now, now if self.since is None else self.since
        ax, bt = list(axes), list(buttons)
        kind, what, p = self.steps[self.at]
        self.last = (ax, bt)
        calm = self.calm(now, ax, bt, 0.4, 0.15 if kind == "still" else 0.04)
        if kind == "still":
            if (calm and now - self.since > 1.2) or now - self.since > 4:
                self.base = (ax, bt)
                self.next(now)
        elif kind == "axis" or (kind == "dial" and p == 3):
            dial, used = kind == "dial", {a[0] for a in self.axes if a} | {d[0] for d in self.dials.values()}
            if self.rest is None:                                # where everything is when this is asked
                self.rest = ax if dial else self.base[0]
            if self.wait_back:
                i = self.axes[what][0]
                if abs(ax[i] - self.base[0][i]) < 0.3 or now - self.far_since > 6:
                    self.wait_back = False
                    self.next(now)
                return
            for i, v in enumerate(ax):                           # the farthest each one went, so a short push counts too
                if i not in used and abs(v - self.rest[i]) > abs(self.peak.get(i, 0.0)):
                    self.peak[i] = v - self.rest[i]
            i = max(self.peak, key=lambda k: abs(self.peak[k]), default=None)
            if i is None or abs(self.peak[i]) < 0.35:
                return
            self.far_since = now if self.far_since is None else self.far_since
            if now - self.far_since > 0.3:                       # not the first one that moves, but the one that moved most
                way = [i, 1 if self.peak[i] > 0 else -1]
                self.log.append([kind, what, {k: round(v, 2) for k, v in self.peak.items()}, way])
                self.far_since = now
                if dial:
                    self.dials[what] = way
                    self.next(now)
                else:
                    self.axes[what] = way
                    self.wait_back = what != 1                   # the left one may stay where it is put, forward and back
                    self.base = (self.base[0], bt)
                    if not self.wait_back:
                        self.next(now)
        elif kind == "top":
            if self.go_top and calm:
                self.go_top, self.base = False, (ax, bt)
                self.next(now)
        elif kind == "dial":
            sticks = {a[0] for a in self.axes if a} | {d[0] for d in self.dials.values()}
            if p == 0:
                if self.press and calm:
                    self.press, self.first = False, ax
                    self.next(now)
            elif p == 1:
                d = [(abs(v - self.first[i]), i) for i, v in enumerate(ax) if i not in sticks]
                far, i = max(d) if d else (0, 0)
                if far > 1.2 and calm:
                    self.dials[what] = [i, 1 if ax[i] > self.first[i] else -1]
                    self.next(now)
            elif calm and abs(ax[self.dials[what][0]]) < 0.12:
                self.base = (ax, bt)
                self.next(now)
        elif kind == "six":
            if self.first is None or not isinstance(self.first, tuple):
                self.first, self.seen = (ax, bt), set()
            self.seen |= {i for i, (a, b) in enumerate(zip(bt, self.first[1])) if a != b}
            if len(self.seen) == 6 and calm:                     # the radio numbers them in a row, from left to right
                self.six, self.base = sorted(self.seen), (ax, bt)
                self.next(now)
        elif kind == "sw":
            sticks = {a[0] for a in self.axes if a}
            loose = lambda a: [0.0 if i in sticks else v for i, v in enumerate(a)]
            ax = loose(ax)
            base = (loose(self.base[0]), self.base[1])
            S = self.snaps.setdefault(what, [base])
            if self.wait_back:
                if calm and not self.differs(ax, bt, base, 0.12):
                    self.wait_back = False
                    self.next(now)
                return
            if calm and self.differs(ax, bt, S[-1], 0.12) and self.differs(ax, bt, base, 0.12):
                S.append((ax, bt))
                last = self.at + 1 >= len(self.steps) or self.steps[self.at + 1][1] != what
                self.win = []
                if last:
                    self.wait_back = True
                else:
                    self.next(now)

    def finish(self):
        """For every position something that only this switch does. When there isn't, it is a problem to solve on the radio."""
        if self.quick:
            used = {a[0] for a in self.axes if a} | {d[0] for d in self.dials.values()}
            left = [i for i in range(6) if i not in used]
            lost = [i for i, a in enumerate(self.axes) if a is None]
            if len(lost) == 1 and len(left) == 1:                # only one can be the missing one
                self.axes[lost[0]] = [left[0], 1]
            elif len(self.dials) == 1 and not lost and len(left) == 1:
                self.dials["S2" if "S1" in self.dials else "S1"] = [left[0], 1]
            self.result = {**ours(self.rid), "axes": [a or [i, 1] for i, a in enumerate(self.axes)], "dials": self.dials}
            self.problems = [{"kind": "axis", "sw": ("left", "left", "right", "right")[i]} for i, a in enumerate(self.axes) if a is None]
            return
        table, P = {"axes": [a or [i, 1] for i, a in enumerate(self.axes)], "sw": {"SW%d" % (n + 1): {"b": [None, [b, 1]]} for n, b in enumerate(self.six)}}, []
        if self.more:
            table["dials"] = self.dials
        P += [{"kind": "axis", "sw": ("left", "left", "right", "right")[i]} for i, a in enumerate(self.axes) if a is None]
        got = [a[0] for a in self.axes if a]
        if len(set(got)) < len(got):
            P.append({"kind": "sameaxis", "sw": "left"})
        moved = {s: ({i for i in range(len(S[0][1])) if len({x[1][i] for x in S}) > 1}, {i for i in range(len(S[0][0])) if max(x[0][i] for x in S) - min(x[0][i] for x in S) > 0.12})
                 for s, S in self.snaps.items() if s not in self.missing and len(S) > 1}
        P += [{"kind": "none", "sw": s} for s in dict.fromkeys(self.missing)]
        for s, (mb, ma) in moved.items():
            S, n = self.snaps[s], len(self.snaps[s])
            clash = {o: (mb & moved[o][0]) for o in moved if o != s and mb & moved[o][0]}
            taken = set().union(*clash.values()) if clash else set()
            best = None
            for own in (mb - taken, mb):                         # first only what nobody else uses
                f = []
                for p in range(n):
                    f.append(next(([b, int(S[p][1][b])] for b in sorted(own) if S[p][1][b] and all(S[q][1][b] != S[p][1][b] for q in range(n) if q != p)), None))
                if f.count(None) == 2 and n == 3:                # a middle that is only "off" on a button that is on for both others
                    for p in range(n):
                        if f[p] is None:
                            f[p] = next(([b, int(S[p][1][b])] for b in sorted(own) if all(S[q][1][b] != S[p][1][b] for q in range(n) if q != p)), None)
                if f.count(None) <= 1:
                    best = ({"b": f}, own is mb and bool(taken))
                    break
            if best is None:
                a = next((a for a in sorted(ma) if all(abs(S[p][0][a] - S[q][0][a]) > 0.12 for p in range(n) for q in range(p))), None)
                if a is not None:
                    best = ({"a": a, "v": [round(x[0][a], 3) for x in S]}, any(a in moved[o][1] for o in moved if o != s))
            if best is None:
                P.append({"kind": "positions", "sw": s})
                continue
            table["sw"][s] = best[0]
            if best[1]:
                P.append({"kind": "overlap", "sw": s, "with": sorted(clash)[0] if clash else next(o for o in moved if o != s and moved[o][1] & ma)})
        seen, out = set(), []
        for x in P:                                              # "SC overlaps SD" and "SD overlaps SC" is one problem
            k = (x["kind"], *sorted((x["sw"], x.get("with", ""))))
            if k not in seen:
                seen.add(k)
                out.append(x)
        self.result, self.problems = table, out

    def state(self):
        kind, what, p = self.steps[self.at] if self.result is None else ("done", None, 0)
        n = len(dict(switches(self.rid)).get(what, [])) if kind == "sw" else 0
        return {"step": kind, "sw": what if kind in ("sw", "dial", "six") else None, "pos": p, "of": n, "say": WAYS[what] if kind == "axis" else "", "back": self.wait_back, "quick": self.quick, "seen": len(self.seen) if kind == "six" else 0,
                "slow": self.result is None and self.since is not None and self.now - self.since > 7, "part": self.at / len(self.steps), "problems": self.problems}
