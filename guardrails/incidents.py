"""Hit-and-run alerts from tracks: which vehicle, victim and possible driver to follow.

Alerts for a human to confirm, never accusations. Tracks are noisy (ids drop for seconds, positions
jump), so everything uses medians over short windows and waits a few seconds after a contact to see
what happened next (victim falls or stops, vehicle brakes hard or leaves).
Tracks: [{id, kind: "person"|"vehicle", x, y, sd, box}], x/y metres on the ground (None = guess from box height).
"""
import math
from collections import deque

import numpy as np

from .tracker import HEIGHT

CONTACT = 2.0      # m between tracked points that counts as touching (plus half the position sd)
CLOSING = 2.0      # m/s the gap must shrink by
MOVING = 2.5       # m/s a vehicle must be doing to hurt someone
FOLLOW = 3.5       # s watched after contact before deciding
RUN = 3.0          # m/s, a sustained run
FAR = 10.0         # m from the scene that counts as leaving it
WIDTH = 1.3        # m from the vehicle's line that it can still touch (half a car plus a body)
BRAKE = 4.0        # m/s lost within 1.5 s, hard braking


def window(pts, a, b):
    return [p for p in pts if a <= p[0] <= b]


def vel(pts, a, b):
    """Median velocity over [a, b] (robust to jumps); None when there are too few points."""
    p = np.array([q[:3] for q in pts if a <= q[0] <= b])
    m = len(p) // 2
    if len(p) < 3 or p[-1, 0] - p[0, 0] < 0.4 * (b - a):
        return None
    dt = p[m:, None, 0] - p[None, :m, 0]
    ok = dt >= 0.3 * (b - a)
    if not ok.any():
        return None
    d = (p[m:, None, 1:] - p[None, :m, 1:])[ok] / dt[ok][:, None]
    return np.median(d, 0)


def speed(pts, a, b):
    v = vel(pts, a, b)
    return None if v is None else float(np.hypot(*v))


def at(pts, t):
    """Median position over the 0.6 s up to t."""
    p = window(pts, t - 0.6, t)
    return np.median([q[1:3] for q in p], 0) if p else None


def dist(a, b):
    return float(np.hypot(*(a - b))) if a is not None and b is not None else math.inf


def off_line(p, a, v):
    """Metres from p to the straight line a vehicle at a drives with velocity v."""
    return math.inf if p is None or a is None or v is None else abs(float(v[0] * (p[1] - a[1]) - v[1] * (p[0] - a[0]))) / max(float(np.hypot(*v)), 1e-6)


class Incidents:
    def __init__(self):
        self.h = {}          # id -> {kind, pts (t, x, y, aspect), seen, sd, born, cont, run}
        self.pending = []    # contacts waiting for the follow-up
        self.scenes = {}     # vehicle id -> {t, xy, hit, victim, occupants}
        self.done = set()
        self.succ = {}       # id that vanished -> id that carried on (an id switch)

    def update(self, t, tracks):
        """One frame of tracks -> list of events {t, rule, tracks: [{id, role}], confidence, reason}."""
        now, out = set(), []
        for d in tracks:
            self._add(t, d, now)
        self._contacts(t, now)
        out += self._resolve(t) + self._hard_stops(t, now)
        out += self._occupants(t) + self._leaving(t) + self._running(t, now)
        self.h = {i: k for i, k in self.h.items() if t - k["seen"] < 120}
        self.scenes = {i: s for i, s in self.scenes.items() if t - s["t"] < 120}
        return out

    # --- bookkeeping -------------------------------------------------------------------------
    def _add(self, t, d, now):
        x1, y1, x2, y2 = d["box"]
        if d.get("x") is None:                      # uncalibrated: metres from the object's own height
            s = HEIGHT[d["kind"]] / max(y2 - y1, 1)
            x, y = (x1 + x2) / 2 * s, y2 * s
        else:
            x, y = d["x"], d["y"]
        k = self.h.get(d["id"])
        if k is None:
            k = self.h[d["id"]] = {"kind": d["kind"], "pts": deque(maxlen=60), "born": t, "run": -9,
                                   "first": (x, y), "wide": (x2 - x1) > (y2 - y1) * 1.1,
                                   "cont": self._continues(t, d["kind"], (x, y), now)}
            if k["cont"]:
                self.succ[k["cont"]] = d["id"]
        k["pts"].append((t, x, y, (y2 - y1) / max(x2 - x1, 1)))
        k["seen"], k["sd"] = t, min(d.get("sd") or 0.0, 3.0)
        now.add(d["id"])

    def _continues(self, t, kind, xy, now):
        """A 'new' track that is just an id switch: the nearest same-kind track that vanished within 5 s,
        if it is close enough to have walked/driven here. Returns its id or None."""
        best = None
        for i, o in self.h.items():
            if o["kind"] != kind or i in now or i in self.succ or not 0 < t - o["seen"] <= 5:
                continue
            v = speed(o["pts"], o["seen"] - 1.5, o["seen"]) or 1.5
            d = dist(np.array(o["pts"][-1][1:3]), np.array(xy))
            if d < 1.5 + min(v, 8) * (t - o["seen"]) and (best is None or d < best[0]):
                best = d, i
        return best and best[1]

    # --- collisions --------------------------------------------------------------------------
    def _contacts(self, t, now):
        live = {i: self.h[i] for i in now}
        veh = [i for i, k in live.items() if k["kind"] == "vehicle"]
        for v in veh:
            kv = live[v]
            sv = speed(kv["pts"], t - 1.5, t)
            pv = at(kv["pts"], t)
            if sv is None or sv < MOVING:
                continue
            for p, kp in live.items():
                other = kp["kind"] == "person" or (p > v and kp["kind"] == "vehicle")
                reach = CONTACT * (1.5 if kp["kind"] == "vehicle" else 1) + 0.5 * (kv["sd"] + kp["sd"])
                if not other or p == v or dist(pv, at(kp["pts"], t)) > reach or t - kp["born"] < 1:
                    continue
                gap = dist(at(kv["pts"], t - 1), at(kp["pts"], t - 1)) - dist(pv, at(kp["pts"], t))
                if gap < CLOSING * (1.5 if kp["kind"] == "vehicle" else 1) or any(
                        c["v"] == v and c["p"] == p and t - c["t"] < 10 for c in self.pending):
                    continue
                self.pending.append({"t": t, "v": v, "p": p, "xy": pv, "vel": vel(kv["pts"], t - 1.5, t), "pre": sv, "kind": kp["kind"],
                                     "pre_p": speed(kp["pts"], t - 2.5, t - 0.3) or 0.0})

    def _resolve(self, t):
        out, keep = [], []
        for c in self.pending:
            if t - c["t"] < FOLLOW:
                keep.append(c)
                continue
            ev = self._judge(t, c)
            if ev:
                out.append(ev)
        self.pending = keep
        return out

    def _judge(self, t, c):
        kv, kp, tc = self.h[c["v"]], self.h[c["p"]], c["t"]
        after = speed(kv["pts"], tc + 1, tc + FOLLOW)
        left = kv["seen"] < tc + 1.5 and (speed(kv["pts"], tc - 1.5, kv["seen"]) or 0) >= MOVING
        brake = after is not None and after < 0.4 * c["pre"] and c["pre"] - after >= MOVING
        flee = left or (after is not None and after >= 0.8 * c["pre"] and after >= BRAKE)
        if c["kind"] == "vehicle":                  # vehicle-vehicle: someone stops dead and they stay together
            other = speed(kp["pts"], tc + 1, tc + FOLLOW)
            hit = brake or (other is not None and other < 0.4 * c["pre_p"] and c["pre_p"] >= MOVING)
            if not hit or dist(at(kv["pts"], kv["seen"]), at(kp["pts"], kp["seen"])) > 8:
                return None
            reason = "two vehicles came together at speed and then stopped dead"
            roles, conf = [(c["v"], "vehicle"), (c["p"], "vehicle")], 0.6
            fall = stop = False
        else:
            asp = [p[3] for p in window(kp["pts"], tc - 2, tc)], [p[3] for p in window(kp["pts"], tc + 0.3, tc + FOLLOW)]
            fall = len(asp[0]) > 1 and len(asp[1]) > 1 and np.median(asp[0]) > 1.4 and np.median(asp[1]) < 1.0
            ps = speed(kp["pts"], tc + 1, tc + FOLLOW)
            stop = c["pre_p"] >= 0.7 and ps is not None and ps < min(0.6, 0.5 * c["pre_p"])
            if stop and not fall:                   # people also stop at the kerb to let a car pass
                rest = [p[1:3] for p in window(kp["pts"], tc + 1, tc + FOLLOW)]
                stop = off_line(np.median(rest, 0), c["xy"], c["vel"]) <= WIDTH
            if 2 * fall + stop + (brake or flee) < 2:
                return None
            why = ["the person's box went from tall to wide" if fall else "the person stopped dead" if stop else "",
                   "the vehicle braked hard" if brake else "the vehicle kept going or left view" if flee else ""]
            reason = "a moving vehicle reached a person, then " + " and ".join(w for w in why if w)
            roles, conf = [(c["v"], "vehicle"), (c["p"], "victim")], 0.45 + 0.25 * fall + 0.1 * stop + 0.1 * (brake or flee)
        s = self.scenes.setdefault(c["v"], {"occupants": []})
        for o in s["occupants"]:                    # people already seen leaving are re-reported as part of a hit
            self.done.discard((c["v"], o))
        s.update(t=tc, xy=c["xy"], hit=True, occupants=[])
        return self._event(t, "collision", roles, conf, "Possible collision, please confirm: " + reason + ".", tc)

    @staticmethod
    def _event(t, rule, roles, conf, reason, t_contact=None):
        e = {"t": t, "rule": rule, "tracks": [{"id": i, "role": r} for i, r in roles],
             "confidence": round(min(conf, 0.9), 2), "reason": reason}
        if t_contact is not None:
            e["t_contact"] = t_contact
        return e

    def _hard_stops(self, t, now):
        """A vehicle that braked from speed to stopped: a place where occupants getting out matter."""
        for v in now:
            k = self.h[v]
            if k["kind"] != "vehicle" or v in self.scenes:
                continue
            b = speed(k["pts"], t - 1.5, t)
            a = speed(k["pts"], t - 3, t - 1.5) if b is not None and b < 1.0 else None
            if a is not None and a - b >= BRAKE:
                self.scenes[v] = {"t": t, "xy": at(k["pts"], t), "hit": False, "occupants": []}
        return []

    # --- driver and fleeing ------------------------------------------------------------------
    def _occupants(self, t):
        out = []
        for v, s in self.scenes.items():
            for p, k in self.h.items():
                if k["kind"] != "person" or k["cont"] or k["wide"] or (v, p) in self.done or t < k["born"] + 0.8 or not s["t"] - 1 <= k["born"] <= s["t"] + 60:
                    continue
                kv = self.h[v]
                where = at(kv["pts"], k["born"])
                if where is None:
                    where = at(kv["pts"], kv["seen"])
                if dist(where, np.array(k["first"])) > 3.0 or (speed(kv["pts"], k["born"] - 0.8, k["born"] + 0.8) or 0) > 1.0:
                    continue
                self.done.add((v, p))
                s["occupants"].append(p)
                n = len(s["occupants"])
                why = "after a possible collision" if s["hit"] else "after it braked hard"
                out.append(self._event(t, "left_vehicle", [(v, "vehicle"), (p, "possible_driver")], 0.6 if s["hit"] else 0.3,
                                       f"A person appeared right beside a stopped vehicle {why}; {n} so far, any of them could be "
                                       "the driver or a passenger. Do not assume which."))
        return out

    def _leaving(self, t):
        out = []
        for v, s in self.scenes.items():
            kv = self.h[v]
            if s["hit"] and (v, "veh") not in self.done and t - s["t"] < 40 and dist(at(kv["pts"], kv["seen"]), s["xy"]) >= 5:
                sp = speed(kv["pts"], kv["seen"] - 2, kv["seen"]) or 0.0
                gone = t - kv["seen"] >= 2 and sp >= 3
                far = kv["seen"] == t and dist(at(kv["pts"], t), s["xy"]) >= 15 and sp >= 3
                if gone or far:
                    self.done.add((v, "veh"))
                    out.append(self._event(t, "fled", [(v, "vehicle")], 0.6,
                                           "The vehicle left the scene of a possible collision" + (" and went out of view" if gone else "") + ". Please confirm."))
            for p in s["occupants"]:
                while p in self.succ:
                    p = self.succ[p]
                kp = self.h.get(p)
                if kp is None or (p, "ran") in self.done:
                    continue
                sp = speed(kp["pts"], kp["seen"] - 2, kp["seen"]) or 0.0
                away = dist(at(kp["pts"], kp["seen"]), s["xy"]) >= FAR
                if sp >= RUN and away and (kp["seen"] == t or t - kp["seen"] >= 2):
                    self.done.add((p, "ran"))
                    out.append(self._event(t, "fled", [(p, "possible_driver"), (v, "vehicle")], 0.5 if s["hit"] else 0.25,
                                           "This person left a stopped vehicle and is running away from the scene"
                                           + ("" if kp["seen"] == t else ", out of view now") + ". Could be unrelated."))
        return out

    def _running(self, t, now):
        out = []
        for i in now:
            k = self.h[i]
            if k["kind"] != "person" or (i, "run") in self.done or t - k["run"] < 0.5:
                continue
            k["run"] = t
            p = window(k["pts"], t - 3, t)
            if len(p) < 4 or np.hypot(p[-1][1] - p[0][1], p[-1][2] - p[0][2]) < 0.6 * RUN * (p[-1][0] - p[0][0]):
                continue                            # cheap screen before the robust estimate
            sp = speed(k["pts"], t - 3, t)
            if sp is not None and sp >= RUN and k["pts"][-1][0] - k["pts"][0][0] >= 2.4:
                self.done.add((i, "run"))
                out.append(self._event(t, "running", [(i, "runner")], 0.3,
                                       f"Person moving at about {sp:.1f} m/s for 3 s. Weak signal on its own: could be a jogger."))
        return out
