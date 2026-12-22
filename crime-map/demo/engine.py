"""Runs Guardrails on recorded film for the dashboard's camera demo. Started by `npm run demo`.

The real models and tracker, unchanged. This only adds play, pause and start over, because Guardrails
itself plays a recording once and stops. It listens on this computer only: there is no login.
usage: python demo/engine.py <guardrails folder> <cameras.json> [port]
"""
import json
import math
import os
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

root, config, port = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 8010
sys.path.insert(0, root)
import cv2
import uvicorn
from fastapi import Body, HTTPException
from guardrails.engine import Engine
from guardrails.predict import MODES, Past, Roads, expect
from guardrails.witness import understand
from server import make_app


# Everything that uses the graphics card runs on this one thread. Each new thread costs it several seconds to get going.
worker = ThreadPoolExecutor(1)


class Film(Engine):
    """An engine that waits for Play. The first picture is worked out at once, so there is something to see and to click."""

    def __init__(self, models=None):
        super().__init__(config)
        if models:
            self.detector, self.embed = models          # loading them again would take a while
        else:
            self.detector.load(), self.embed.load()
        self.go = threading.Event()
        self.length = max(c.cap.get(cv2.CAP_PROP_FRAME_COUNT) / c.fps for c in self.cameras.values())
        self.background = ThreadPoolExecutor(1)
        super().step()
        self.t += self.step_s

    def step(self):
        self.go.wait()
        if not self.stopping.is_set():
            super().step()

    def stop(self):
        self.stopping.set(), self.go.set()


def play(models=None):
    film = worker.submit(Film, models).result()
    film.ended = worker.submit(film.run)
    return film


class Stage:
    """Stands in for the engine in Guardrails' own web server, so that the film can be started over."""

    def __init__(self):
        self.film, self.change = play(), threading.Lock()

    def __getattr__(self, name):
        return getattr(self.film, name)

    def state(self):
        f = self.film
        return {**f.state(), "film": {"playing": f.go.is_set() and not f.ended.done(), "done": f.ended.done(), "length": round(f.length, 1)}}

    def restart(self):
        with self.change:
            old = self.film
            old.stop()
            self.film = play((old.detector, old.embed))
            for c in old.cameras.values():
                c.cap.release()


class Town:
    """The dashboard's own streets and cameras, for "where will they show up again?". Nothing to do with the film."""

    def __init__(self, folder=Path(__file__).parent.parent / "public" / "geo"):
        read = lambda name: json.loads((folder / name).read_text(encoding="utf-8"))
        self.roads = Roads(read("vidyavihar.json")["roads"])
        cameras = [c for c in read("cameras.json") if self.roads.nearest((c["lat"], c["lng"])) is not None]
        self.cameras = {c["id"]: (c["lat"], c["lng"]) for c in cameras}
        self.offline = {c["id"] for c in cameras if c.get("online") is False}
        self.places = {name if kind in name else f"{name} {kind}": (lat, lon) for name, kind, lon, lat in read("vidyavihar.json")["landmarks"]}
        # trips an operator confirmed: way of travelling, from, to, seconds, direction, camera before. No names, dates or pictures.
        self.file, self.change = Path(__file__).parent / "trips.json", threading.Lock()
        self.trips = json.loads(self.file.read_text(encoding="utf-8")) if self.file.exists() else []
        self.past = Past(self.trips)

    def remember(self, trips):
        with self.change:
            self.trips += trips
            new = self.file.with_suffix(".new")
            new.write_text(json.dumps(self.trips), encoding="utf-8")
            os.replace(new, self.file)
            self.past = Past(self.trips)


town = Town()
stage = Stage()
app = make_app(stage)


@app.get("/next")
def next_cameras(seen: str, waited: float = 0, mode: str = "walk", heading: float | None = None):
    """seen: camera@seconds,camera@seconds, oldest first. waited: seconds since the last one."""
    try:
        trail = [(c, float(t)) for c, t in (s.split("@") for s in seen.split(",")[-20:])]
    except ValueError:
        raise HTTPException(422, "seen must be camera@seconds,...")
    numbers = [waited, *(t for _, t in trail), *([heading] if heading is not None else [])]
    if mode not in MODES or any(c not in town.cameras for c, _ in trail) or not all(math.isfinite(n) and 0 <= n <= 1e6 for n in numbers):
        raise HTTPException(422, "unknown camera, way of travelling or time")
    if any(b < a for (_, a), (_, b) in zip(trail, trail[1:])):
        raise HTTPException(422, "sightings must be in order")
    r = expect(town.roads, town.cameras, trail, waited, mode, heading, town.offline, past=town.past)
    if r is None:
        raise HTTPException(404, "no streets there")
    area, total = [], 0.0       # the smallest patch of street that holds 80%
    for lat, lon, w in r["area"]:
        if total >= .8 or len(area) >= 3000:
            break
        area.append([round(lon, 5), round(lat, 5), round(w, 6)])
        total += w
    return {**r, "cameras": [{**c, "p": round(c["p"], 5)} for c in r["cameras"][:max(6, min(r["watch"], 40))]], "area": area,
            "trail": [[[round(x, 5), round(y, 5)] for y, x in way] for way in r["trail"]]}


@app.post("/next/learn")
def learn(mode: str = Body(), legs: list[tuple[str, str, float, float | None]] = Body(min_length=1, max_length=20)):
    """An operator says that this trip was real. legs: [from, to, seconds, compass degrees they left in or null]."""
    good = lambda a, b, s, h: a in town.cameras and b in town.cameras and 0 < s <= 7200 and (h is None or 0 <= h < 360)
    if mode not in MODES or not all(good(*leg) for leg in legs):
        raise HTTPException(422, "unknown camera, way of travelling, time or direction")
    stage.log("operator", event="remember_trip", mode=mode, legs=legs)
    town.remember([[mode, *leg, legs[i - 1][0] if i else None] for i, leg in enumerate(legs)])     # and the camera before
    return {"trips": len(town.trips)}


one_at_a_time = threading.Lock()


@app.post("/witness")
def witness(text: str = Body(max_length=600), near: str = Body()):
    """What a witness said -> fields for the operator to check. Sends the words, and only those, to Claude."""
    if near not in town.cameras:
        raise HTTPException(422, "unknown camera")
    if not one_at_a_time.acquire(blocking=False):
        raise HTTPException(429, "still busy with the last one")
    try:
        stage.log("operator", event="witness_words_sent", to="Claude", characters=len(text))     # not the words
        return understand(text, town.places, town.cameras[near])
    except ValueError as e:
        raise HTTPException(422, str(e))
    except (RuntimeError, OSError) as e:
        raise HTTPException(502, str(e))
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "Claude took too long")
    finally:
        one_at_a_time.release()


@app.post("/film/{action}")
def film(action: str):
    if action == "play":
        stage.film.go.set()
    elif action == "pause":
        stage.film.go.clear()
    elif action == "restart":
        stage.restart()
    else:
        raise HTTPException(404)
    return {}


print(f"Ready. Open the dashboard and choose Camera demo. (Engine: http://127.0.0.1:{port})", flush=True)
uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
stage.film.stop()
