"""Runs Guardrails on clips uploaded on the dashboard's camera demo, each clip one camera. Started by `npm run demo`.

The real models and tracker, unchanged. This adds uploading, an analysis of the clips (demo/analysis.py), and play, pause and
start over, because Guardrails itself plays a recording once and stops. It starts with no film: the page asks for clips. It listens on this
computer only: there is no login.
usage: python demo/engine.py <guardrails folder> [port]
"""
import json
import math
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

root, port = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 8010
sys.path.insert(0, root)
import cv2
import uvicorn
from fastapi import Body, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from guardrails.engine import Engine
from guardrails.mesh import Transit
from guardrails.vision import Detector, Embedder
from server import make_app

import analysis


# Everything that uses the graphics card runs on this one thread. Each new thread costs it several seconds to get going.
# The analysis of new clips has a thread of its own, as the film holds this one; the film waits, paused, while it runs.
worker, analyser = ThreadPoolExecutor(1), ThreadPoolExecutor(1)

# Clips people upload. Outside the OneDrive folder, because films are large. Each upload gets a folder of its own:
# Windows will not delete a film that is still open, so the old one is removed only once it has stopped.
# One folder per engine (by port): starting a second engine, say to test, must not delete the clips the first is playing.
CLIPS = Path(tempfile.gettempdir()) / "guardrails-demo-clips" / str(port)
MAX_CLIPS, MAX_BYTES = 4, 4 * 2 ** 30           # more cameras than this is too slow on a laptop graphics card
KINDS = {"mp4", "mov", "m4v", "avi", "mkv", "webm"}
FFMPEG = shutil.which("ffmpeg")
# What operators did outside a film: clips uploaded. A film keeps its
# own audit.log beside its clips.
AUDIT = Path(__file__).parent / "audit.log"


def audit(**event):
    with AUDIT.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"at": time.time(), "by": "operator", "who": "unauthenticated", **event}) + "\n")


def load_models():
    detector, embed = Detector(), Embedder()
    detector.load(), embed.load()
    return detector, embed


class Unmapped(Transit):
    """Nobody knows where the clips were filmed, so nobody knows how long the walk between them takes, and it differs
    from clip to clip. Guardrails' own rule for cameras without a map distance then holds: a few seconds to several
    minutes are all about as likely, and the match rests on how the person looks. A trip the operator confirms
    still teaches it the real time."""

    def _reach(self, a):
        return {b: (share, None) for b, (share, _) in super()._reach(a).items()}


RED, GREEN, FONT = (0, 0, 230), (0, 190, 0), cv2.FONT_HERSHEY_SIMPLEX


def drawn(cam, offences):
    """Camera.picture, with whoever is being followed in a thick red box under a red label that says what they did.
    Everybody else keeps a thin green box. Drawn when somebody looks, as in Guardrails."""
    def picture():
        view = cam.view
        if view is None or view[2]:
            return view and view[2]
        frame, boxes, _ = view
        h, w = frame.shape[:2]
        r = 960 / w
        small = cv2.resize(frame, (960, int(h * r)))
        for tid, ((x1, y1, x2, y2), case, name) in sorted(boxes.items(), key=lambda b: b[1][1] is not None):     # red on top
            x1, y1, x2, y2 = (int(v * r) for v in (x1, y1, x2, y2))
            if not case:
                cv2.rectangle(small, (x1, y1), (x2, y2), GREEN, 2)
                kind = cam.tracks.get(tid, {}).get("kind", "person")
                label = f"{'Person' if kind == 'person' else 'Vehicle'} {tid}" + (f" {name}" if name else "")
                label = label.encode("ascii", "ignore").decode()
                (tw, th), _ = cv2.getTextSize(label, FONT, 0.45, 1)
                top = y1 - th - 6 if y1 - th - 6 >= 0 else y2
                cv2.rectangle(small, (x1 - 1, top), (x1 + tw + 6, top + th + 6), GREEN, -1)
                cv2.putText(small, label, (x1 + 2, top + th + 2), FONT, 0.45, (0, 0, 0), 1)
                continue
            cv2.rectangle(small, (x1, y1), (x2, y2), RED, 4)
            # OpenCV writes ASCII only
            text = f"CASE {case}" + (f": {offences[case]}" if case in offences else "")
            text = text.encode("ascii", "ignore").decode()
            (tw, th), _ = cv2.getTextSize(text, FONT, 0.6, 2)
            top = y1 - th - 10 if y1 - th - 10 >= 0 else y2
            cv2.rectangle(small, (x1 - 2, top), (x1 + tw + 10, top + th + 10), RED, -1)
            cv2.putText(small, text, (x1 + 4, top + th + 4), FONT, 0.6, (255, 255, 255), 2)
        view[2] = cv2.imencode(".jpg", small)[1].tobytes()
        return view[2]
    return picture


class Film(Engine):
    """An engine that waits for Play. The first picture is worked out at once, so there is something to see and to click."""

    def __init__(self, config, models):
        super().__init__(config)
        self.detector, self.embed = models          # loaded once at the start: that takes a while
        for kind in self.transit:                   # in place: the mesh holds this same table
            self.transit[kind] = Unmapped(self.graph, self.graph, kind)
        self.offences = {}                          # case -> what the operator says they did
        self.auto = None                            # {cam, t, x, y, offence}: the analysis's suspect, marked when they appear
        for cam in self.cameras.values():
            cam.picture = drawn(cam, self.offences)
        self.go = threading.Event()
        # a camera with delay_s < 0 starts that much later
        self.length = max(c.cap.get(cv2.CAP_PROP_FRAME_COUNT) / c.fps - c.delay for c in self.cameras.values())
        self.background = ThreadPoolExecutor(1)
        super().step()
        self.t += self.step_s

    def step(self):
        self.go.wait()
        if not self.stopping.is_set():
            super().step()
            a = self.auto
            if a and self.t >= a["t"] - 1e-6:       # the same frames as in the analysis, so the same box is there
                self.auto = None
                case = self.mark(a["cam"], a["x"], a["y"], reason="fits the victim's description")
                if case and a.get("offence"):
                    self.offences[case.id] = a["offence"]

    def stop(self):
        self.stopping.set(), self.go.set()


def play(config):
    film = worker.submit(Film, config, models).result()
    film.ended = worker.submit(film.run)
    return film


class NoFilm:
    """Before any clips are uploaded. Guardrails' web server finds no camera, case or alert in it, and answers 404."""
    cameras, crops = {}, {}

    def state(self):
        return {"t": 0, "session": "none", "cameras": [], "cases": [], "alerts": [], "faults": []}

    def stop(self):
        pass

    def __getattr__(self, name):
        raise KeyError(name)


class Stage:
    """Stands in for the engine in Guardrails' own web server, so that the film can be started over or swapped."""

    def __init__(self):
        self.film, self.config, self.names = NoFilm(), None, {}
        self.pending = None                                         # folder that clips are being uploaded to
        self.change = threading.Lock()
        self.analysis, self.files, self.mark = None, {}, None        # of the clips in use: progress and report, pictures, suspect

    def __getattr__(self, name):
        return getattr(self.film, name)

    def state(self):
        f = self.film
        film = None if self.config is None else {"playing": f.go.is_set() and not f.ended.done(), "done": f.ended.done(),
                                                  "length": round(f.length, 1), "names": self.names, "offences": f.offences}
        out = {**f.state(), "film": film, "analysis": self.analysis}
        for c in out["cameras"]:            # what each camera sees right now, for its caption
            cam = f.cameras.get(c["id"])
            kinds = [cam.tracks.get(tid, {}).get("kind") for tid in list(cam.boxes)] if cam else []
            c["people"], c["vehicles"] = kinds.count("person"), kinds.count("vehicle")
        return out

    def restart(self):
        if self.config:
            self.use(self.config, self.names)

    def use(self, config, names):
        """Stop the film and start one on `config`. If that fails, the old film comes back and the error is raised."""
        with self.change:
            old = self.film
            old.stop()
            try:
                self.film = play(config)
                if config != self.config:
                    self.analysis, self.files, self.mark = None, {}, None
                self.film.auto = dict(self.mark) if self.mark else None
                self.config, self.names = config, names
            except Exception:
                self.film = play(self.config) if self.config else NoFilm()
                raise
            finally:
                for c in old.cameras.values():
                    c.cap.release()
            keep = {Path(self.config).parent, self.pending}
            for folder in CLIPS.glob("*"):
                if folder not in keep:
                    shutil.rmtree(folder, ignore_errors=True)


    def analyse(self, offence, description):
        """Look through the clips in use for the person described, in the background. The page shows the progress."""
        run = {"status": "running", "step": "Starting", "share": 0, "report": None, "error": None}
        self.analysis, config, names = run, self.config, dict(self.names)

        def job():
            try:
                report, files, mark = analysis.analyse(config, models, yolo, names, offence, description, lambda g, kind: Unmapped(g, g, kind),
                                                       lambda step, share: run.update(step=step, share=round(share, 2)))
                with self.change:
                    if self.analysis is not run:        # other clips since
                        return
                    if mark:
                        mark["offence"] = offence
                    self.files, self.mark = files, mark
                    self.film.auto = dict(mark) if mark else None
                    run.update(status="done", report=report)
            except Exception as e:
                run.update(status="failed", error=f"{type(e).__name__}: {e}"[:300])
        analyser.submit(job)


class Clip(BaseModel):
    slot: int = Field(ge=1, le=MAX_CLIPS)
    name: str = Field(default="", max_length=40)
    start: float = Field(default=0, ge=0, le=3600)      # second of the demo at which this clip begins


def prepare(raw, folder, slot):
    """Make an uploaded clip quick for OpenCV to read: upright, at most 1920 pixels a side, 30 pictures a second,
    no sound. Phones film in 4K, at 60 a second, in HEVC and turned on their side; that would play in slow motion.
    Without ffmpeg the clip is used as it is. Returns what the page shows about it."""
    out = folder / f"cam{slot}.mp4"
    if FFMPEG:
        done = subprocess.run([FFMPEG, "-v", "error", "-y", "-i", str(raw), "-an",
                               "-vf", "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                               "-fpsmax", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", str(out)],
                              capture_output=True, timeout=900)
        if done.returncode:
            out.unlink(missing_ok=True)
            raw.unlink(missing_ok=True)
            raise HTTPException(422, "This file could not be read as a video.")
        raw.unlink()
    else:
        out = raw.rename(folder / f"cam{slot}{raw.suffix}")
    cap = cv2.VideoCapture(str(out))
    try:
        ok, frame = cap.read()
        fps, frames = cap.get(cv2.CAP_PROP_FPS) or 25, cap.get(cv2.CAP_PROP_FRAME_COUNT)
    finally:
        cap.release()
    if not ok:
        out.unlink(missing_ok=True)
        raise HTTPException(422, "This file could not be read as a video. An .mp4 file works best.")
    return {"slot": slot, "seconds": round(frames / fps, 1), "width": frame.shape[1], "height": frame.shape[0]}


def clip_config(folder, clips):
    """A cameras.json for uploaded clips. Guardrails wants a place for each camera; these are made up, a row of
    cameras in the order given, all linked to each other. Distances are not used: see Unmapped."""
    lat0, lon0, apart = 0.0, 0.0, 30.0
    cameras = []
    for i, c in enumerate(clips):
        source = next(folder.glob(f"cam{c.slot}.*"), None)
        if source is None:
            raise HTTPException(422, f"Clip {c.slot} was not uploaded")
        cameras.append({"id": f"cam{c.slot}", "lat": lat0, "lon": lon0 + i * apart / (111_320 * math.cos(math.radians(lat0))),
                        "source": source.name, "delay_s": -c.start})
    path = folder / "cameras.json"
    path.write_text(json.dumps({"_note": "Uploaded clips. Positions are made up and not used.",
                                "neighbours": max(1, len(cameras) - 1), "max_link_m": apart * len(cameras) + 1, "cameras": cameras},
                               indent=1), encoding="utf-8")
    return path


shutil.rmtree(CLIPS, ignore_errors=True)        # clips from an earlier run
models = worker.submit(load_models).result()    # now, so that the first clips start quickly
yolo = str(Path(root) / "weights" / "yolo11s.pt")
analyser.submit(analysis.preload, yolo)         # SigLIP and the crime model, while nobody is waiting
stage = Stage()
app = make_app(stage)


@app.post("/clips/{slot}")
async def upload(slot: int, kind: str, request: Request):
    """One clip as the raw body, sent one at a time. Clip 1 starts a new set and the others join it.
    The file name is made here, never taken from the request."""
    kind = kind.lower()
    if not 1 <= slot <= MAX_CLIPS or kind not in KINDS:
        raise HTTPException(422, f"Clips 1 to {MAX_CLIPS}, as {', '.join(sorted(KINDS))}")
    if slot == 1:
        stage.pending = CLIPS / secrets.token_hex(6)
        stage.pending.mkdir(parents=True)
    elif stage.pending is None:
        raise HTTPException(409, "Send clip 1 first")
    folder, size = stage.pending, 0
    raw = folder / f"upload{slot}.{kind}"
    with raw.open("wb") as f:
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_BYTES:
                break
            f.write(chunk)
    if size > MAX_BYTES or size == 0:
        raw.unlink()
        raise HTTPException(413 if size else 422, "A clip can be at most 4 GB" if size else "The clip was empty")
    return await run_in_threadpool(prepare, raw, folder, slot)


@app.post("/cases/{case_id}/offence")
def offence(case_id: int, text: str = Body(max_length=60, embed=True)):
    """What the operator says the person in this case did, shown on the pictures and in the case's story. Empty: nothing."""
    film = stage.film
    if stage.config is None or case_id not in film.mesh.cases:
        raise HTTPException(404, "no such case")
    text = re.sub(r"\s+", " ", text).strip()
    if text:
        film.offences[case_id] = text
    else:
        film.offences.pop(case_id, None)
    for cam in film.cameras.values():          # draw the label now, also while paused
        if cam.view:
            cam.view[2] = None
    audit(event="offence", case=case_id, characters=len(text))      # not the words
    return {}


@app.post("/film/use")
def use_clips(cameras: list[Clip] = Body(min_length=1, max_length=MAX_CLIPS, embed=True), offence: str = Body("", max_length=60),
              description: str = Body("", max_length=300)):
    """Use the clips just uploaded, each as one camera, in this order, and look through them for the person described."""
    if stage.pending is None:
        raise HTTPException(409, "Upload the clips first")
    if len({c.slot for c in cameras}) < len(cameras):
        raise HTTPException(422, "The same clip twice")
    path = clip_config(stage.pending, cameras)
    names = {f"cam{c.slot}": re.sub(r"\s+", " ", c.name).strip() or f"Camera {i + 1}" for i, c in enumerate(cameras)}
    try:
        stage.use(str(path), names)
    except (RuntimeError, OSError) as e:
        raise HTTPException(422, f"These clips could not be played: {e}")
    stage.pending = None
    stage.analyse(" ".join(offence.split()), " ".join(description.split()))
    audit(event="own_clips", cameras=len(cameras), description_characters=len(description))       # not the words
    return {}


@app.get("/analysis/{kind}/{cam}/{track}")
def analysis_picture(kind: str, cam: str, track: int):
    """A person's photo, or a whole picture with the suspect in a red box, from the last analysis."""
    jpeg = stage.files.get(f"{kind}/{cam}/{track}")
    if not jpeg:
        raise HTTPException(404)
    return Response(jpeg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.post("/film/{action}")
def film(action: str):
    if stage.config is None:
        raise HTTPException(409, "Upload clips first")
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
