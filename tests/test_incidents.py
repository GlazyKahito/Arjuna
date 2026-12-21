"""Incident rules on SIMULATED tracks (not real footage): noise ~0.4 m median, jumps, dropouts, id switches.

Run `python -m tests.test_incidents` for the measured rates; pytest checks they stay above/below the limits.
"""
import multiprocessing as mp

import numpy as np
import pytest

from guardrails.incidents import Incidents

PX = 50  # simulated pixels per metre


# --- tiny world: actors move on keyframes; the renderer adds tracker-like noise ---------------
def path(keys):
    k = np.array(keys, float)
    return lambda t: (np.interp(t, k[:, 0], k[:, 1]), np.interp(t, k[:, 0], k[:, 2]))


def drive(t0, x, y, v0, v_of, dur=40.0):
    """Vehicle on the x axis: v_of(dt) is speed dt s after t0."""
    ts = np.arange(0, dur, 0.05)
    xs = x + np.cumsum([v0 if i == 0 else v_of(a) for i, a in enumerate(ts)]) * 0.05
    return path([(t0 + a, xs[i], y) for i, a in enumerate(ts)])


def car(name, f, t0=0, t1=36, kind="vehicle"):
    return {"name": name, "kind": kind, "f": f, "t0": t0, "t1": t1, "fall": None}


def person(name, f, t0=0, t1=36, fall=None):
    return {"name": name, "kind": "person", "f": f, "t0": t0, "t1": t1, "fall": fall}


def walker(rng, name, x, y, t0=0, t1=36, v=None):
    v, a = v or rng.uniform(0.6, 1.6), rng.uniform(0, 6.28)
    return person(name, path([(0, x, y), (t1, x + v * t1 * np.cos(a), y + v * t1 * np.sin(a))]), t0, t1)


def render(rng, actors, drop=0.35, switch=0.5):
    """-> frames [(t, tracks)], id -> actor name"""
    fps = rng.uniform(2, 10)
    segs, who, nid = [], {}, [0]
    for a in actors:
        cuts = [a["t0"]]
        if rng.random() < drop:
            s = rng.uniform(a["t0"], a["t1"])
            cuts += [s, s + rng.uniform(0.4, 5)]
        cuts.append(a["t1"])
        tid = None
        for i in range(0, len(cuts) - 1, 2 if len(cuts) == 4 else 1):
            pass
        parts = [(cuts[0], cuts[1])] + ([(cuts[2], cuts[3])] if len(cuts) == 4 else [])
        for j, (s, e) in enumerate(parts):
            if j == 0 or rng.random() < switch or tid is None:
                nid[0] += 1
                tid = nid[0]
                who[tid] = a["name"]
            segs.append((a, tid, s, e))
    frames, t = [], 0.0
    end = max(a["t1"] for a in actors)
    while t < end:
        tr = []
        for a, tid, s, e in segs:
            if not s <= t <= e:
                continue
            x, y = a["f"](t)
            x, y = x + rng.normal(0, 0.34), y + rng.normal(0, 0.34)
            if rng.random() < 0.03:
                x, y = x + rng.choice([-1, 1]) * rng.uniform(2, 6), y + rng.uniform(-3, 3)
            w, h = (4.5, 1.5) if a["kind"] == "vehicle" else (0.5, 1.7)
            if a["fall"] is not None and t >= a["fall"]:
                w, h = h, w
            w, h = w * rng.normal(1, 0.06), h * rng.normal(1, 0.06)
            box = [(x - w / 2) * PX, (y - h) * PX, (x + w / 2) * PX, y * PX]
            tr.append({"id": tid, "kind": a["kind"], "x": x, "y": y, "sd": 0.4, "box": box})
        frames.append((t, tr))
        t += rng.uniform(0.7, 1.3) / fps
    return frames, who


# --- positive scenes ---------------------------------------------------------------------------
def hit_and_run(rng):
    v0, T = rng.uniform(6, 14), 6.0
    braked = rng.random() < 0.6
    fell = rng.random() < 0.75
    xs = -1.2 + 0.0                                    # car centre when it touches the person
    v_of = (lambda a: max(0, v0 - 8 * (a - T)) if a > T else v0) if braked else (lambda a: v0 * (1.2 if a > T else 1))
    veh = drive(0, xs - v0 * T, 0, v0, v_of)
    stop_x = xs + v0 ** 2 / 16 if braked else 0
    actors = [car("car", veh), person("victim", path([(0, 0, -1.4 * T), (T, 0, 0), (T + 1, 0.5, 0.2), (36, 0.5, 0.2)]),
                                       fall=T + 0.8 if fell else None)]
    names = {"car"}
    if braked:
        te = T + rng.uniform(2.5, 5)
        n_pass = rng.integers(0, 3)
        crowd = np.array([stop_x + rng.uniform(20, 35), rng.uniform(8, 14)])
        v = rng.uniform(4, 6)
        d = np.hypot(crowd[0] - stop_x, crowd[1] - 1.6)
        actors.append(person("driver", path([(te, stop_x - 0.5, 1.6), (te + d / v, *crowd), (36, *crowd)]), te,
                             te + d / v + (0 if rng.random() < 0.5 else 20)))
        for i in range(n_pass):
            to = np.array([0.5, 0.2]) if rng.random() < 0.5 else rng.uniform(-10, 10, 2) + [stop_x, 0]
            actors.append(person(f"pass{i}", path([(te + 0.5, stop_x + i, -1.6), (te + 0.5 + 10, *to)]), te + 0.5))
        for i in range(8):
            actors.append(walker(rng, f"crowd{i}", crowd[0] + rng.uniform(-3, 3), crowd[1] + rng.uniform(-3, 3), v=0.4))
    for i in range(rng.integers(0, 5)):
        actors.append(walker(rng, f"by{i}", rng.uniform(-20, 20), rng.uniform(-15, 15)))
    actors.append(car("parked", path([(0, 15, 6), (36, 15, 6)])))
    return actors, {"vehicle": "car", "victim": "victim", "driver": "driver" if braked else None}


def car_crash(rng):
    v1, v2, T = rng.uniform(7, 13), rng.uniform(5, 12), 6.0
    s1 = lambda a: max(0, v1 - 15 * (a - T)) if a > T else v1
    s2 = lambda a: max(0, v2 - 15 * (a - T)) if a > T else v2
    a = drive(0, -v1 * T - 1, 0, v1, s1)
    b = path([(0, 1.5, -v2 * T - 1), (T, 1.5, -1), (T + v2 / 15, 1.5, v2 ** 2 / 30 - 1), (36, 1.5, v2 ** 2 / 30 - 1)])
    actors = [car("car", a), car("car2", b)] + [walker(rng, f"by{i}", rng.uniform(-20, 20), rng.uniform(-15, 15)) for i in range(rng.integers(0, 5))]
    return actors, {"vehicle": "car", "victim": "car2", "driver": None}


# --- innocent look-alikes (nothing but `running` may be raised) --------------------------------
def parked_car(rng):
    pull = drive(0, -40, 3, 5, lambda a: max(0, 5 - 2 * a))      # parks gently
    actors = [car("car", pull), person("walker", path([(0, -20, 8), (30, 25, -5)]))]
    t = 6 + rng.uniform(0, 3)
    for i in range(rng.integers(1, 4)):
        actors.append(person(f"out{i}", path([(t, -22 + i, 3.9), (t + 6, rng.uniform(-30, 30), 12)]), t))
    actors.append(person("in", path([(0, -10, 10), (12, -22, 3.9)]), 0, 12))
    actors.append(car("passby", drive(0, -60, 0, 9, lambda a: 9), kind="vehicle"))
    return actors + [walker(rng, f"by{i}", rng.uniform(-20, 20), rng.uniform(-10, 10)) for i in range(3)], None


def bus_stop(rng):
    bus = drive(0, -60, 2, 8, lambda a: max(0, 8 - 1.5 * a), 60)
    actors = [car("bus", bus)] + [person(f"wait{i}", path([(0, 4 + rng.uniform(-2, 2), 5 + rng.uniform(-1, 1))] * 2), 0, 36)
                                  for i in range(5)]
    for i in range(rng.integers(2, 6)):
        actors.append(person(f"off{i}", path([(12 + i * 0.5, 6, 3.6), (22, 6 + rng.uniform(-8, 8), 14)]), 12 + i * 0.5))
    actors.append(person("board", path([(0, 4, 5), (14, 5, 3.8)]), 0, 14))
    return actors, None


def crossing(rng):
    v0, ped_x = rng.uniform(8, 12), 0
    gap = rng.uniform(2.5, 4.5)
    veh = drive(0, -v0 * 4 - gap - v0 ** 2 / 14, 0, v0, lambda a: max(0, v0 - 7 * (a - 4)) if a > 4 else v0)
    ped = path([(0, 0, -1.4 * 5.0), (5, 0, 0), (10, 0, 7)])
    if rng.random() < 0.3:                                  # hesitates when the car brakes
        ped = path([(0, 0, -1.4 * 5.0), (4.2, 0, -0.9), (5.2, 0, -0.9), (9, 0, 5)])
    return [car("car", veh), person("ped", ped), person("ped2", path([(0, 1.5, 6), (10, 1.5, -4)]))], None


def jogger(rng):
    y = rng.uniform(-4, -3)
    actors = [person("jog", path([(0, -40, y), (20, 40, y)])), car("car", drive(0, -80, 0, 10, lambda a: 10)),
              car("car2", drive(0, 30, -0.3 + 0, 0, lambda a: 0))]
    return actors + [walker(rng, f"by{i}", rng.uniform(-15, 15), rng.uniform(-10, 10)) for i in range(4)], None


def dense_crowd(rng):
    actors = [walker(rng, f"c{i}", rng.uniform(0, 15), rng.uniform(0, 15)) for i in range(25)]
    actors += [person(f"kid{i}", path([(0, rng.uniform(0, 15), rng.uniform(0, 15)), (10, rng.uniform(0, 15), rng.uniform(0, 15))]))
               for i in range(2)]
    actors += [car("parked", path([(0, 7, 7)] * 2)), car("slow", drive(0, -20, 8, 3, lambda a: max(0, 3 - 0.5 * a)))]
    return actors, None


def traffic_light(rng):
    v0 = rng.uniform(8, 12)
    lead = drive(0, -10, 0, v0, lambda a: max(0, v0 - 8 * (a - 4)) if a > 4 else v0)
    stop_lead = -10 + v0 * 4 + v0 ** 2 / 16
    back = drive(0, stop_lead - rng.uniform(6, 9) - v0 ** 2 / 14 - v0 * 8, 0, v0, lambda a: max(0, v0 - 7 * (a - 8)) if a > 8 else v0)
    actors = [car("lead", lead), car("back", back), person("ped", path([(0, stop_lead + 5, -9), (12, stop_lead + 5, 9)]))]
    return actors, None


def passing(rng):
    gap = rng.uniform(1.8, 3.5)
    actors = [car("car", drive(0, -60, 0, rng.uniform(8, 13), lambda a: 10)),
              person("ped", path([(0, 0, gap), (36, 0, gap)]))]
    if rng.random() < 0.3:
        actors[1] = person("ped", path([(0, 0, gap + 6), (5, 0, gap + 0.3), (36, 0, gap)]))
    return actors, None


POSITIVE = {"hit_and_run": hit_and_run, "car_crash": car_crash}
INNOCENT = {f.__name__: f for f in (parked_car, bus_stop, crossing, jogger, dense_crowd, traffic_light, passing)}


def run(scene, seed):
    rng = np.random.default_rng(seed)
    actors, truth = scene(rng)
    frames, who = render(rng, actors)
    inc, events = Incidents(), []
    for t, tracks in frames:
        events += inc.update(t, tracks)
    return events, who, truth


def named(e):
    return {tr["role"]: tr["id"] for tr in e["tracks"]}


def score_hit(seed, scene):
    events, who, truth = run(scene, seed)
    col = [e for e in events if e["rule"] == "collision" and {who[tr["id"]] for tr in e["tracks"]} == {truth["vehicle"], truth["victim"]}]
    left = {who[tr["id"]] for e in events if e["rule"] == "left_vehicle" for tr in e["tracks"] if tr["role"] == "possible_driver"}
    fled = any(e["rule"] == "fled" for e in events)
    return {"collision": bool(col), "driver_named": truth["driver"] in left if truth["driver"] else None,
            "n_named": len(left), "fled": fled if truth["driver"] or scene is hit_and_run else None,
            "other_collisions": sum(e["rule"] == "collision" for e in events) - len(col)}


def false_alarm(seed, scene):
    events = run(scene, seed)[0]
    return sorted({e["rule"] for e in events} - {"running"})


def _job(a):
    kind, name, seed = a
    return score_hit(seed, POSITIVE[name]) if kind == "hit" else false_alarm(seed, INNOCENT[name])


def report(n=200, n_innocent=60):
    out = {}
    jobs = [("hit", k, s) for k in POSITIVE for s in range(n)] + [("ok", k, 1000 + s) for k in INNOCENT for s in range(n_innocent)]
    with mp.get_context("spawn").Pool(3) as pool:
        done = dict(zip(jobs, pool.map(_job, jobs, chunksize=8)))
    for name in POSITIVE:
        r = [done["hit", name, s] for s in range(n)]
        pick = lambda k: [x[k] for x in r if x[k] is not None]
        out[name] = {k: round(float(np.mean(pick(k))), 3) for k in ("collision", "driver_named", "fled", "n_named") if pick(k)}
    for name in INNOCENT:
        a = [done["ok", name, 1000 + s] for s in range(n_innocent)]
        out[name] = {"false_alarm_rate": round(sum(map(bool, a)) / n_innocent, 3), "rules": sorted({x for r in a for x in r})}
    out["all_innocent"] = round(float(np.mean([out[k]["false_alarm_rate"] for k in INNOCENT])), 4)
    return out


# --- tests -------------------------------------------------------------------------------------
@pytest.mark.parametrize("seed", range(5))
def test_events_are_wellformed(seed):
    for e in run(hit_and_run, seed)[0]:
        assert e["rule"] in {"collision", "left_vehicle", "fled", "running"} and e["tracks"] and 0 < e["confidence"] <= 0.9
        assert "confirm" in e["reason"] or "could" in e["reason"].lower() or "any of them" in e["reason"] or "Weak" in e["reason"]


def test_uncalibrated_camera_falls_back_to_box_height():
    inc, ev = Incidents(), []
    for i in range(30):                                     # a person walking beside a parked car, no x/y given
        t = i * 0.2
        ev += inc.update(t, [{"id": 1, "kind": "vehicle", "x": None, "y": None, "sd": None, "box": [500, 300, 725, 375]},
                             {"id": 2, "kind": "person", "x": None, "y": None, "sd": None, "box": [100 + 12 * i, 100, 125 + 12 * i, 185]}])
    assert [e for e in ev if e["rule"] in {"collision", "left_vehicle"}] == []


def test_only_someone_in_the_cars_path_is_a_victim():
    """A person who walks up and stops: hit if in the car's line, just waiting at the kerb if 2 m to the side."""
    def rules(side):
        inc, ev = Incidents(), []
        for i in range(60):
            t = i * 0.2
            y = side - 1.4 * max(0, 6 - t)
            ev += inc.update(t, [{"id": 1, "kind": "vehicle", "x": 10 * (t - 6), "y": 0.0, "sd": 0.4, "box": [0, 0, 225, 75]},
                                 {"id": 2, "kind": "person", "x": 0.0, "y": y, "sd": 0.4, "box": [0, 0, 25, 85]}])
        return {e["rule"] for e in ev}
    assert "collision" in rules(0.2)
    assert "collision" not in rules(-2.0)


def test_hit_and_run_rates():
    r = report(200)
    assert r["hit_and_run"]["collision"] >= 0.85 and r["car_crash"]["collision"] >= 0.85
    assert r["hit_and_run"]["driver_named"] >= 0.7
    for name in INNOCENT:
        assert r[name]["false_alarm_rate"] <= 0.03, (name, r[name])


if __name__ == "__main__":
    import json
    print(json.dumps(report(200), indent=1))
