"""Road-incident rules on tracked boxes. They only raise alerts; a human confirms.

Zones and directions are in normalised image coordinates (0..1).
"""
from collections import defaultdict, deque


def inside(pt, poly):
    x, y, hit = *pt, False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


class Rules:
    def __init__(self, rules):
        self.rules = rules or []
        self.hist = defaultdict(lambda: deque(maxlen=200))  # track -> (t, x, y)
        self.fired = set()

    def forget(self, track_id):
        self.hist.pop(track_id, None)
        self.fired -= {(i, track_id) for i in range(len(self.rules))}

    def check(self, t, track_id, kind, foot):
        h = self.hist[track_id]
        h.append((t, *foot))
        out = []
        for i, r in enumerate(self.rules):
            if (i, track_id) in self.fired or kind not in r.get("kinds", ["person", "vehicle"]):
                continue
            if "zone" in r and not inside(foot, r["zone"]):
                continue
            bad = False
            if r["type"] == "restricted_zone":
                bad = True
            elif r["type"] == "wrong_way":
                dx, dy = foot[0] - h[0][1], foot[1] - h[0][2]
                bad = dx * r["allowed"][0] + dy * r["allowed"][1] < -r.get("min_move", 0.15)
            elif r["type"] == "stopped":
                old = [p for p in h if t - p[0] >= r.get("seconds", 10)]
                bad = bool(old) and abs(foot[0] - old[-1][1]) + abs(foot[1] - old[-1][2]) < 0.02
            if bad:
                self.fired.add((i, track_id))
                out.append(r.get("name", r["type"]))
        return out
