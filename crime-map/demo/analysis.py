"""After the clips are uploaded: who fits the victim's description, what they wore, which cameras saw them, and which clip the
crime model flags. Each answer says which model it came from. Nothing here decides guilt: the description comes from a person,
and the report is for a person to check against the footage.

Models, all run on this computer:
- YOLO11s and OSNet-AIN (Guardrails' own): find and follow people, and tell whether two sightings are the same person.
- SigLIP base: compares the victim's words with each person's pictures, and reads clothing colours from them.
- The UCF-Crime model (CLIP ViT-B/16 features and a small network, specs/evaluation.md in Guardrails): how much each clip
  looks like a crime. One number per clip: it cannot point at a moment in clips this short, name an offence or pick a person.
"""
import math
import os
import re
import string
import threading
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

# Where the SigLIP and crime model files are: Guardrails' main folder, which keeps the larger models.
WEIGHTS = Path(os.environ.get("GUARDRAILS_WEIGHTS", "C:/dev/guardrails"))
SIGLIP, CRIME_CLIP, CRIME_NETS = WEIGHTS / "weights/siglip_base", WEIGHTS / "weights/crime_clip_b16", WEIGHTS / "data/crime/bench/model_clip.pt"
COLOURS = ["black", "white", "grey", "red", "blue", "green", "yellow", "brown", "pink", "orange", "purple", "beige"]
PART = {"top": (0.18, 0.5), "bottoms": (0.52, 0.88)}       # of a person's box: chest to waist, hips to ankles
SHOT = 0.5          # s between pictures kept of a person
PICTURES = 4        # of each person, the clearest one from each part of their time in view
SHORT = 1.0         # s: people in view for less than this are too briefly seen to name
SETTLE = 2.0        # s a track is watched before it is followed, as Guardrails' footage check does
BAGS = [24, 26, 28]  # COCO: backpack, handbag, suitcase
AUTO = 0.9          # how sure the matcher must be to count two sightings as one person: Guardrails' own bar
UNIT, PICK, SMOOTH = 32, (8, 24), 4      # the crime model's own: frames per unit, frames looked at, smoothing in units

_models, _lock = {}, threading.Lock()


def clock(s):
    s = max(0, round(s))
    return f"{s // 60}:{s % 60:02d}"


def preload(yolo_path):
    """Load the models now, at the start, so that the first analysis does not wait for them. Missing ones are skipped."""
    _models["yolo_path"] = yolo_path
    if SIGLIP.exists():
        _siglip()
    if CRIME_NETS.exists() and CRIME_CLIP.exists():
        _crime()


# ---------------------------------------------------------------- 1. everyone in every clip

def record(config, models, progress):
    """Run Guardrails' engine over the clips at full speed, as guardrails/footage.py does, and keep what it saw."""
    from guardrails.engine import Engine
    e = Engine(config, realtime=False)
    e.detector, e.embed = models
    e.background = ThreadPoolExecutor(1)
    seen, kinds, shots, stills, told, size = defaultdict(list), {}, defaultdict(list), {}, [], {}
    process = e._process

    def watching(cam, frame, found):
        size[cam.id] = frame.shape[1], frame.shape[0]
        for d in found:
            if d.get("id") is None:
                continue
            key, box = (cam.id, int(d["id"])), [int(v) for v in d["box"]]
            kinds[key] = d["kind"]
            seen[key].append((round(e.t, 2), box))
            if d["kind"] != "person":
                continue
            area = (box[2] - box[0]) * (box[3] - box[1])
            if not shots[key] or e.t - shots[key][-1][1] >= SHOT:
                shots[key].append((area, round(e.t, 2), cv2.imencode(".jpg", d["crop"])[1].tobytes()))
            if key not in stills or area > stills[key][0]:
                r = 960 / frame.shape[1]
                small = cv2.resize(frame, (960, round(frame.shape[0] * r)))
                stills[key] = (area, round(e.t, 2), cv2.imencode(".jpg", small)[1].tobytes(), [v * r for v in box])
        process(cam, frame, found)

    def observe(cam, track, kind, first, t, emb, path=None):
        told.append((cam, int(track), kind, float(first), float(t), emb))

    e._process, e.mesh.observe = watching, observe
    end = max(c.cap.get(cv2.CAP_PROP_FRAME_COUNT) / c.fps - c.delay for c in e.cameras.values())
    try:
        while e.t < end:
            e.step()
            e.t += e.step_s
            progress(min(e.t / end, 1))
    finally:
        e.background.shutdown()
        for c in e.cameras.values():
            c.cap.release()
    best = {}
    for key, s in shots.items():         # the clearest picture from each part of the time in view
        parts = [s[i * len(s) // PICTURES:(i + 1) * len(s) // PICTURES] for i in range(PICTURES)]
        best[key] = [max(p, key=lambda x: x[0])[2] for p in parts if p]
    return {"seen": dict(seen), "kinds": kinds, "shots": best, "stills": stills, "told": told, "size": size, "graph": e.graph,
            "start": {c.id: -c.delay for c in e.cameras.values()},
            "files": {c.id: str(Path(config).parent / c.cfg["source"]) for c in e.cameras.values()}}


def follow(rec, mark, transit):
    """The cameras' sightings of the person on track `mark`, as Guardrails' matcher finds them by itself after being shown
    that track once (guardrails/footage.py, follow). [(cam, track, p)], p how sure it is that it is the same person."""
    from guardrails.engine import CALIBRATION
    from guardrails.mesh import Mesh
    kind = rec["kinds"][mark]
    mesh = Mesh({k: transit(rec["graph"], k) for k in CALIBRATION}, CALIBRATION, auto=0.9)
    steps = [s for s in rec["told"] if s[2] == kind]
    mine = [n for n, s in enumerate(steps) if s[:2] == mark]
    if not mine:
        return [(*mark, 1.0)]
    start = next((n for n in mine if steps[n][4] - steps[n][3] >= SETTLE), mine[-1])
    case, now = None, None
    for n, s in enumerate(steps):
        if case and s[4] != now:
            mesh.tick(s[4])
        now = s[4]
        if n == start:
            case = mesh.open_case(*s, "fits the description", None)
        else:
            mesh.observe(*s, None)
    out = []
    for h in case.trail:
        if (h["cam"], h["track"]) not in [(c, t) for c, t, _ in out]:
            out.append((h["cam"], h["track"], float(h["p"])))
    return out


# ---------------------------------------------------------------- 2. SigLIP: the description, and clothing

def _siglip():
    with _lock:
        if "siglip" not in _models:
            import torch
            from tokenizers import Tokenizer
            from transformers import AutoModel, SiglipImageProcessor
            model = AutoModel.from_pretrained(str(SIGLIP)).eval()
            _models["siglip"] = model, SiglipImageProcessor.from_pretrained(str(SIGLIP)), Tokenizer.from_file(str(SIGLIP / "tokenizer.json")), torch
        return _models["siglip"]


def _words(tok, text):
    """As SiglipTokenizer does, without needing SentencePiece: lower case, no punctuation, </s> at the end, padded with </s>
    to 64, which is how the model was trained."""
    text = re.sub(r"\s+", " ", text.lower().translate(str.maketrans("", "", string.punctuation))).strip()
    ids = tok.encode(text).ids
    ids = (ids if ids and ids[-1] == 1 else ids + [1])[:64]
    return ids + [1] * (64 - len(ids))


class Looks:
    def __init__(self):
        self.model, self.pictures, self.tok, self.torch = _siglip()

    def _unit(self, x):
        x = getattr(x, "pooler_output", x)
        return x / x.norm(dim=-1, keepdim=True)

    def texts(self, texts):
        with self.torch.no_grad():
            return self._unit(self.model.get_text_features(input_ids=self.torch.tensor([_words(self.tok, t) for t in texts])))

    def images(self, images):
        with self.torch.no_grad():
            return self._unit(self.model.get_image_features(**self.pictures(images=images, return_tensors="pt")))

    def fit(self, description, people):
        """{person: how well their pictures fit the words}, as SigLIP's own estimate that the words describe the picture."""
        t = self.texts([f"a photo of a person wearing {description}."])
        scale, bias = float(self.model.logit_scale.exp()), float(self.model.logit_bias)
        out = {}
        for key, ims in people.items():
            cos = float((self.images(ims) @ t.T).mean())
            out[key] = 1 / (1 + math.exp(-(cos * scale + bias)))
        return out

    def clothes(self, images):
        """{"top": "grey", "bottoms": "white or grey"}: the colour SigLIP picks for each part of the body, and the next one too
        when it is nearly as likely. From the pictures alone, never from the victim's words."""
        t = self.texts([f"a photo of {c} clothing." for c in COLOURS])
        out = {}
        for part, (a, b) in PART.items():
            crops = [im.crop((0, int(im.height * a), im.width, int(im.height * b))) for im in images]
            p = ((self.images(crops) @ t.T).mean(0) * 100).softmax(0)
            (p1, p2), (i1, i2) = p.topk(2)
            out[part] = COLOURS[i1] + (f" or {COLOURS[i2]}" if p2 >= 0.6 * p1 else "")
        return out


def pictures(jpegs):
    from PIL import Image
    out = []
    for j in jpegs:
        im = cv2.imdecode(np.frombuffer(j, np.uint8), cv2.IMREAD_COLOR)
        out.append(Image.fromarray(cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
    return out


# ---------------------------------------------------------------- 3. the crime model

def _crime():
    with _lock:
        if "crime" not in _models:
            import torch
            from torch import nn
            from transformers import CLIPVisionModelWithProjection

            class Net(nn.Module):           # as in Guardrails' train/ucf_bench_train.py
                def __init__(self, d, drop):
                    super().__init__()
                    self.register_buffer("m", torch.zeros(d))
                    self.register_buffer("s", torch.ones(d))
                    self.f = nn.Sequential(nn.Dropout(drop / 2), nn.Linear(d, 256), nn.ReLU(), nn.Dropout(drop), nn.Linear(256, 32), nn.ReLU(),
                                           nn.Dropout(drop / 2), nn.Linear(32, 1))

                def forward(self, x):
                    return self.f((x - self.m) / self.s).squeeze(-1)

            saved = torch.load(CRIME_NETS, map_location="cpu", weights_only=True)
            nets = []
            for sd in saved["nets"]:
                n = Net(sd["m"].shape[0], saved["config"]["drop"])
                n.load_state_dict(sd)
                nets.append(n.eval())
            # on the graphics card in half precision when there is one, as the model's features were made in training
            device = "cuda" if torch.cuda.is_available() else "cpu"
            clip = CLIPVisionModelWithProjection.from_pretrained(str(CRIME_CLIP), dtype=torch.float16 if device == "cuda" else torch.float32).to(device).eval()
            _models["crime"] = clip, nets, saved["config"], torch
        return _models["crime"]


def _units(path):
    """As Guardrails' train/ucf_bench_extract.py: per 32 frames, frames 8 and 24 squashed to 224x224, and a 4x4 grid of motion."""
    def pack(buf, small):
        a = [cv2.cvtColor(cv2.resize(buf[min(p, len(buf) - 1)], (224, 224), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB) for p in PICK]
        g = np.stack(small).astype(np.float32)
        d = np.abs(g[1:] - g[:-1]).mean(0) if len(g) > 1 else np.zeros((64, 64), np.float32)
        return np.stack(a), d.reshape(4, 16, 4, 16).mean((1, 3)).ravel() / 32
    cap, buf, small = cv2.VideoCapture(path), [], []
    try:
        while True:
            ok, f = cap.read()
            if not ok:
                break
            if len(buf) % 4 == 0:
                small.append(cv2.cvtColor(cv2.resize(f, (64, 64), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY))
            buf.append(f)
            if len(buf) == UNIT:
                yield pack(buf, small)
                buf, small = [], []
        if buf:
            yield pack(buf, small)
    finally:
        cap.release()


def crime_score(path):
    """How much the clip looks like a crime, 0 to 1, as the model scores a video: the mean of its top units."""
    clip, nets, cfg, torch = _crime()
    device, dtype = clip.device, clip.dtype
    mc = torch.tensor((.48145466, .4578275, .40821073), device=device, dtype=dtype).view(1, 3, 1, 1)
    sc = torch.tensor((.26862954, .26130258, .27577711), device=device, dtype=dtype).view(1, 3, 1, 1)
    looks, motion = [], []
    for frames, grid in _units(path):
        x = torch.from_numpy(frames).permute(0, 3, 1, 2).to(device, dtype) / 255
        with torch.no_grad():
            looks.append(clip(pixel_values=(x - mc) / sc).image_embeds.float().mean(0).half().float().cpu().numpy())     # stored as float16 in training
        motion.append(grid.astype(np.float16).astype(np.float32))
    if not looks:
        return None
    e = np.stack(looks)
    e = e / np.linalg.norm(e, axis=1, keepdims=True) * e.shape[1] ** .5
    x = np.concatenate([np.stack(motion), e], 1)
    if cfg["ctx"]:
        x = np.concatenate([x, np.repeat(x.mean(0, keepdims=True), len(x), 0)], 1)
    with torch.no_grad():
        s = np.mean([torch.sigmoid(n(torch.from_numpy(x))).numpy() for n in nets], 0)
    r = np.arange(-3 * SMOOTH, 3 * SMOOTH + 1)
    g = np.exp(-r ** 2 / 2 / SMOOTH ** 2)
    s = np.convolve(np.pad(s, 3 * SMOOTH, mode="edge"), g / g.sum(), "valid")
    k = max(1, math.ceil(len(s) * cfg["top"]))
    return round(float(np.sort(s)[-k:].mean()), 3)


# ---------------------------------------------------------------- 4. the report

def _bag(still):
    """Is a bag on or beside the person in this picture? YOLO11s on the whole picture, as a bag held at the side is often outside
    the person's box."""
    from ultralytics import YOLO
    with _lock:
        if "bags" not in _models:
            _models["bags"] = YOLO(_models["yolo_path"])
    _, _, jpeg, (x1, y1, x2, y2) = still
    frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    r = _models["bags"](frame, imgsz=1600, conf=0.15, classes=BAGS, verbose=False)[0]      # Guardrails' own detector settings
    pad = 0.3 * (x2 - x1)
    for b in r.boxes.xyxy.tolist():
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        if x1 - pad <= cx <= x2 + pad and y1 <= cy <= y2:
            return True
    return False


def _way(boxes, width):
    (x0, x1) = ((boxes[0][0] + boxes[0][2]) / 2, (boxes[-1][0] + boxes[-1][2]) / 2)
    if x1 - x0 > 0.15 * width:
        return "moving left to right across the picture"
    if x0 - x1 > 0.15 * width:
        return "moving right to left across the picture"
    return "staying in about the same part of the picture"


def marked_still(still, label):
    _, _, jpeg, (x1, y1, x2, y2) = still
    frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    x1, y1, x2, y2 = (int(v) for v in (x1, y1, x2, y2))
    cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 0, 255), 4)
    (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 2)
    top = y1 - th - 10 if y1 - th - 10 >= 0 else y2
    cv2.rectangle(frame, (x1 - 2, top), (x1 + tw + 10, top + th + 10), (0, 0, 255), -1)
    cv2.putText(frame, label, (x1 + 4, top + th + 4), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
    return cv2.imencode(".jpg", frame)[1].tobytes()


def analyse(config, models, yolo_path, names, offence, description, transit, say):
    """-> (report, pictures {path: jpeg}, where to mark the suspect when the footage is played). say(step, share done)."""
    _models["yolo_path"] = yolo_path
    say("Finding everyone in every clip", 0)
    rec = record(config, models, lambda share: say("Finding everyone in every clip", 0.7 * share))
    name = lambda cam: names.get(cam, cam)
    people = {k: v for k, v in rec["shots"].items() if rec["kinds"].get(k) == "person" and v
              and rec["seen"][k][-1][0] - rec["seen"][k][0][0] >= SHORT}
    files = {}

    say("Scoring each clip with the crime model", 0.72)
    crime = {"available": CRIME_NETS.exists() and CRIME_CLIP.exists(), "scores": {}, "flagged": None}
    if crime["available"]:
        for cam, path in rec["files"].items():
            crime["scores"][cam] = crime_score(path)
        ranked = sorted((s, c) for c, s in crime["scores"].items() if s is not None)
        if ranked and ranked[-1][0] >= 0.1:
            crime["flagged"] = ranked[-1][1]

    say("Comparing everyone with the description" if description else "Looking at who is on the flagged clip", 0.82)
    looks = Looks()
    imgs = {k: pictures(v) for k, v in people.items()}
    fit = looks.fit(description, imgs) if description and imgs else {}
    # Who to follow. With a description: whoever fits it best. Without one: the person on the clip the crime model flagged,
    # the one in view longest if there are several. That says who was there, not who did it: the report says so.
    scene = sorted((k for k in people if k[0] == crime["flagged"]), key=lambda k: rec["seen"][k][-1][0] - rec["seen"][k][0][0], reverse=True)
    best, picked = (max(fit, key=fit.get), "description") if fit else (scene[0], "scene") if scene else (None, None)
    report = {"offence": offence, "description": description, "people": len(people), "cameras": [name(c) for c in rec["start"]],
              "crime": {**crime, "scores": {name(c): s for c, s in crime["scores"].items()}, "flagged": crime["flagged"] and name(crime["flagged"])},
              "suspect": None, "others": []}
    mark = None
    if best:
        say("Following them across the cameras", 0.9)
        # The matcher follows forward in time from one sighting, as a live system does, and links each camera to one next
        # camera. So it is started from every person, and the links it is sure of (AUTO, its own bar for following someone
        # without asking) are joined up: whoever is linked to the best fit, directly or through others, is the same person.
        links = defaultdict(dict)
        for key in people:
            for c, t, p in follow(rec, key, transit)[1:]:
                if (c, t) in people and p >= AUTO:
                    links[key][c, t] = links[c, t][key] = max(p, links[key].get((c, t), 0))
        mine, todo = {best}, [best]
        while todo:
            for other in links[todo.pop()]:
                if other not in mine and other[0] not in {c for c, _ in mine}:      # one sighting per camera
                    mine.add(other)
                    todo.append(other)
        trail = [(c, t, 1.0 if (c, t) == best else max(links[c, t].values())) for c, t in mine]
        ims = [im for c, t, _ in trail if (c, t) in imgs for im in imgs[c, t]]
        wears = looks.clothes(ims) if ims else {}
        bag = any(_bag(rec["stills"][c, t]) for c, t, _ in trail if (c, t) in rec["stills"])
        sightings = []
        for c, t, p in trail:
            boxes, s0 = rec["seen"][c, t], rec["start"][c]
            shots, photo = rec["shots"].get((c, t)), f"photo/{c}/{t}"
            if shots:
                files[photo] = shots[len(shots) // 2]
            if (c, t) in rec["stills"]:
                files[f"still/{c}/{t}"] = marked_still(rec["stills"][c, t], "SUSPECT")
            sightings.append({"camera": name(c), "cam": c, "track": t, "from": round(boxes[0][0] - s0, 1), "to": round(boxes[-1][0] - s0, 1),
                              "sure": round(p, 2), "by": picked if (c, t) == best else "appearance", "way": _way([b for _, b in boxes], rec["size"][c][0]),
                              "photo": photo if shots else None, "still": f"still/{c}/{t}" if (c, t) in rec["stills"] else None})
        sightings.sort(key=lambda s: s["from"] + rec["start"][s["cam"]])
        cams_seen = {s["cam"] for s in sightings}
        # Shown beside them so the choice can be checked: the next best fits, or the others on the flagged clip.
        others = sorted(((f, k) for k, f in fit.items() if k not in mine), reverse=True)[:3] if fit else [(None, k) for k in scene if k not in mine][:3]
        for f, (c, t) in others:
            files[f"photo/{c}/{t}"] = rec["shots"][c, t][len(rec["shots"][c, t]) // 2]
        report["others"] = [{"camera": name(c), "fit": None if f is None else round(f, 3), "photo": f"photo/{c}/{t}"} for f, (c, t) in others]
        report["suspect"] = {"picked": picked, "fit": round(fit[best], 3) if fit else None, "wears": wears, "bag": bag,
                             "sightings": sightings, "not_seen": [name(c) for c in rec["start"] if c not in cams_seen],
                             "on_flagged": crime["flagged"] in cams_seen if crime["flagged"] else None}
        # Where to mark them when the footage is played: on the clip the crime model flagged, where the case starts, if they
        # are on it; else their first camera. A little after they appear. The live matcher then follows them from there.
        first = next((x for x in sightings if x["cam"] == crime["flagged"]), sightings[0])
        c, t = first["cam"], first["track"]
        at = next(((tt, b) for tt, b in rec["seen"][c, t] if tt >= rec["seen"][c, t][0][0] + 1.0), rec["seen"][c, t][-1])
        w, h = rec["size"][c]
        mark = {"cam": c, "t": at[0], "x": (at[1][0] + at[1][2]) / 2 / w, "y": (at[1][1] + at[1][3]) / 2 / h}
    say("Done", 1)
    return report, files, mark
