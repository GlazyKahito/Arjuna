"""One tracker for all ground-calibrated cameras of a site.

Every camera's detections update the same set of tracks, in metres. A person hidden in one view is
held by another, and a track has the same id in every camera, so there is nothing to hand off.
"""
import math

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

HOLD = {"person": 5.0, "vehicle": 3.0}      # s a track survives unseen
ACCEL = {"person": 1.0, "vehicle": 5.0}     # m/s^2, how abruptly things change speed
TOP = {"person": 7.0, "vehicle": 30.0}      # m/s
SPRINT = 0.6     # s since last seen, in which a sudden run is believed
NEW = 0.03                                  # density (per m^2) of things that are not tracked yet
LOOKS = 0.6                                 # appearance counts for less than in isolation: frames repeat


def to_metres(latlon, origin):
    k = 6_371_000 * math.pi / 180
    return (latlon[1] - origin[1]) * k * math.cos(math.radians(origin[0])), (latlon[0] - origin[0]) * k


class Ground:
    """Pixel box -> metres on the ground (x east, y north of the site origin) and its uncertainty.

    In a crowd the legs are often hidden, which would put a person metres too far away. So each camera
    learns how tall a person looks at each spot, and works down from the head when a box is too short."""

    def __init__(self, cfg, origin):
        self.H, self.seen, self.tall, self.calls = None, [], None, 0
        if "homography" in cfg:
            self.H = np.array(cfg["homography"], float)
        elif "ground_points" in cfg:              # [[px, py, lat, lon], ...], 4 or more
            src = np.float32([p[:2] for p in cfg["ground_points"]])
            dst = np.float32([to_metres(p[2:], origin) for p in cfg["ground_points"]])
            self.H = cv2.findHomography(src, dst)[0]

    def learn(self, boxes, height):
        """boxes: confident people. Fits box height = a*x + b*y + c, ignoring the too-short ones."""
        self.calls += 1
        self.seen = (self.seen + [((x1 + x2) / 2, y2, y2 - y1) for x1, y1, x2, y2 in boxes if y2 < height - 3])[-1500:]
        if len(self.seen) < 40 or (self.tall is not None and self.calls % 10):
            return
        d = np.array(self.seen)
        A, h, keep = np.c_[d[:, :2], np.ones(len(d))], d[:, 2], np.ones(len(d), bool)
        for _ in range(6):
            fit = np.linalg.lstsq(A[keep], h[keep], rcond=None)[0]
            r = h / np.maximum(A @ fit, 1)
            keep = (r > 0.9) & (r < 1.25)
            if keep.sum() < 20:
                return
        self.tall = fit

    def _map(self, x, y):
        q = self.H @ (x, y, 1.0)
        return q[:2] / q[2]

    def locate(self, box, height, person=True):
        if self.H is None:
            return None
        x, top, y, err = (box[0] + box[2]) / 2, box[1], box[3], 0.03
        cut = y >= height - 3
        if person and self.tall is not None:
            a, b, c = self.tall
            if b < 0.95:
                foot = (top + a * x + c) / (1 - b)          # where feet belong, given the head
                if cut or y - top < 0.85 * (foot - top):
                    y, err, cut = foot, 0.08, False
        if cut:
            return None
        p = self._map(x, y)
        s = float(np.linalg.norm(p - self._map(x, y - err * (y - top))))
        return (float(p[0]), float(p[1]), max(s, 0.2)) if s < 4 else None


class Site:
    def __init__(self, calibration):
        self.calibration, self.tracks, self.next_id, self.t = calibration, {}, 1, None

    def update(self, t, views):
        """views: {cam: [{kind, conf, emb, ground}]}. Sets d["id"] on each detection it can place."""
        dt = 0 if self.t is None else t - self.t
        self.t = t
        self.tracks = {i: k for i, k in self.tracks.items() if t - k["t"] <= (HOLD[k["kind"]] if k["n"] > 2 else 1.0)}
        F = np.eye(4); F[0, 2] = F[1, 3] = dt
        for k in self.tracks.values():
            q = ACCEL[k["kind"]] ** 2
            Q = q * np.kron([[dt ** 4 / 4, dt ** 3 / 2], [dt ** 3 / 2, dt ** 2]], np.eye(2))
            k["x"], k["P"] = F @ k["x"], F @ k["P"] @ F.T + Q
        # surest views first, so they place the tracks that vaguer views then join
        sure = lambda c: np.median([d["ground"][2] for d in views[c] if d["ground"]] or [9])
        for cam in sorted(views, key=sure):
            dets = [d for d in views[cam] if d["ground"]]
            ids = list(self.tracks)
            gain = np.array([[self._gain(self.tracks[i], d, cam) for d in dets] for i in ids]).reshape(len(ids), len(dets))
            for a, b in zip(*linear_sum_assignment(-np.maximum(gain, 0))):
                if gain[a, b] > 0:
                    self._join(ids[a], dets[b], cam, t)
            # Second look, for anyone who just broke into a run: far from where they should be, but
            # reachable, unclaimed, and looks right. Only just after they were last seen: with longer gaps
            # this grabs lookalikes (held-out WILDTRACK fell from 98.8% to 89.1%).
            ids = [i for i, k in self.tracks.items() if 0 < t - k["t"] <= SPRINT and k["looks"]]
            rest = [d for d in dets if d.get("id") is None and d["emb"] is not None]
            gain = np.array([[self._gain(self.tracks[i], d, cam, t) for d in rest] for i in ids]).reshape(len(ids), len(rest))
            for a, b in zip(*linear_sum_assignment(-np.maximum(gain, 0))):
                if gain[a, b] > 0:
                    self.tracks[ids[a]]["P"] += self._burst(self.tracks[ids[a]], t)
                    self._join(ids[a], rest[b], cam, t)
            for d in dets:
                if d.get("id") is None and d["conf"] >= 0.4:
                    s2 = d["ground"][2] ** 2
                    self.tracks[self.next_id] = {"kind": d["kind"], "x": np.array([*d["ground"][:2], 0, 0]), "n": 0, "t": t,
                                                 "P": np.diag([s2, s2, 2.0, 2.0] if d["kind"] == "person" else [s2, s2, 80, 80]), "looks": {}}
                    self._join(self.next_id, d, cam, t, fresh=True)
                    self.next_id += 1

    @staticmethod
    def _burst(k, t):
        """Extra uncertainty if they may have changed to any speed up to TOP since last seen."""
        v, dt = (TOP[k["kind"]] / 2) ** 2, min(t - k["t"], 1.5)
        return v * np.kron([[dt * dt, dt], [dt, 1]], np.eye(2))

    def _gain(self, k, d, cam, burst_t=None):
        """Log odds that d is this track rather than something new."""
        if k["kind"] != d["kind"]:
            return -1e3
        x, y, s = d["ground"]
        S = k["P"][:2, :2] + np.eye(2) * s * s
        if burst_t is not None:
            S = S + self._burst(k, burst_t)[:2, :2]
        e = np.array([x, y]) - k["x"][:2]
        g = -0.5 * float(e @ np.linalg.solve(S, e)) - math.log(2 * math.pi * math.sqrt(np.linalg.det(S)) * NEW)
        if d["emb"] is not None and k["looks"]:
            slope, offset = self.calibration[k["kind"]]
            look = k["looks"].get(cam)
            sim = float(look @ d["emb"]) if look is not None else max(float(v @ d["emb"]) for v in k["looks"].values())
            llr = slope * sim + offset
            if burst_t is not None and llr < 1:
                return -1e3
            g += LOOKS * float(np.clip(llr, -10, 6))
        return g

    def _join(self, i, d, cam, t, fresh=False):
        k = self.tracks[i]
        d["id"] = i
        k["n"] += 1
        k["t"] = t
        if not fresh:
            x, y, s = d["ground"]
            K = k["P"][:, :2] @ np.linalg.inv(k["P"][:2, :2] + np.eye(2) * s * s)
            k["x"] = k["x"] + K @ (np.array([x, y]) - k["x"][:2])
            k["P"] = k["P"] - K @ k["P"][:2]
        if d["emb"] is not None:
            old = k["looks"].get(cam)
            e = d["emb"] if old is None else 0.8 * old + 0.2 * d["emb"]
            k["looks"][cam] = e / np.linalg.norm(e)

    def where(self, i):
        k = self.tracks.get(i)
        return k and (float(k["x"][0]), float(k["x"][1]), float(math.sqrt(np.trace(k["P"][:2, :2]) / 2)))
