"""Indian number-plate reading, per-track voting and cross-camera matching.

Pipeline: vehicle crop (BGR) -> plate detector (YOLOv9-t, ONNX) -> plate OCR
(fast-plate-ocr CCT-S v2 global, ONNX) -> per-slot character distributions.

    PlateReader().read(crop)  -> (text, confidence, box) | None
    PlateVote().add(read)     -> merge noisy reads of one track
    match(a, b)               -> log likelihood ratio "same plate" (nats)

Design rules
* The Indian format is a SOFT prior. It can only break near-ties between
  candidates the OCR itself already considers plausible; it never invents a
  character the model gave little mass to, so a wrong plate is not "repaired"
  into a different valid-looking one.
* read() returns None rather than guess when the plate is not found, too short,
  or below the confidence threshold. read_full() exposes everything.
* match() works on character distributions, not strings, so a blurry read
  agrees only weakly, confusable pairs (0/O/D, 8/B, 1/I, 5/S, 2/Z) cost little
  and a partial read is matched against the overlapping part only.

Weights (see weights/plate_det, weights/plate_ocr): MIT-licensed code and
release assets from ankandrew/open-image-models and ankandrew/fast-plate-ocr.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

_ROOT = Path(__file__).resolve().parent.parent
DET_PATH = _ROOT / "weights/plate_det/yolo-v9-t-640-license-plates-end2end.onnx"
OCR_PATH = _ROOT / "weights/plate_ocr/cct_s_v2_global.onnx"

CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"  # model alphabet = CHARS + "_" (pad)
NC = len(CHARS)
SLOTS = 10
PAD = NC  # index of the pad class in the 37-wide model output

# Fitted on the zenitsu09 Indian crops (eval/plates_eval.py, even-index half).
TEMPERATURE = 1.0
MIN_CONF = 0.5
MIN_LEN = 6

STATES = set(
    "AN AP AR AS BR CG CH DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL "
    "OD OR PB PY RJ SK TN TR TS UA UK UP WB".split()
)
_STD = re.compile(r"^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{4})$")
_BH = re.compile(r"^\d{2}BH\d{4}[A-HJ-NP-Z]{2}$")

PRIOR_FULL = 1.5  # nats: state code valid + standard layout (or BH series)
PRIOR_SHAPE = 0.7  # nats: standard layout, unknown state code


def format_prior(text: str) -> float:
    """Soft log-prior bonus (nats) for looking like an Indian plate."""
    if _BH.match(text):
        return PRIOR_FULL
    m = _STD.match(text)
    if not m:
        return 0.0
    return PRIOR_FULL if m.group(1) in STATES else PRIOR_SHAPE


# --------------------------------------------------------------------------
# data


@dataclass
class PlateRead:
    """One OCR read: slot posteriors plus decoded text."""

    text: str
    conf: float  # calibrated whole-plate confidence in [0, 1]
    box: tuple[int, int, int, int]  # x1, y1, x2, y2 in vehicle-crop pixels
    probs: np.ndarray  # (SLOTS, NC+1) temperature-scaled slot posteriors
    det_score: float
    height: int  # plate box height in pixels
    char_conf: list[float] = field(default_factory=list)


@dataclass
class VotedPlate:
    text: str
    char_conf: list[float]  # posterior of each chosen character
    post: np.ndarray  # (SLOTS, NC+1) fused slot posteriors
    n_reads: int
    conf: float  # whole-plate confidence in [0, 1]


# --------------------------------------------------------------------------
# decoding


def _temper(p: np.ndarray, t: float) -> np.ndarray:
    if t == 1.0:
        return p
    q = np.power(np.clip(p, 1e-9, 1.0), 1.0 / t)
    return q / q.sum(-1, keepdims=True)


def decode(post: np.ndarray, beam: int = 24, topk: int = 4, prior: bool = True):
    """Beam-decode (SLOTS, NC+1) posteriors, left-aligned with trailing pad.

    Candidates only come from each slot's top-k model characters, so the
    format prior can only choose between characters the OCR already supports.
    Returns (text, per-char posterior, whole-plate confidence).
    """
    lp = np.log(np.clip(post, 1e-9, 1.0))
    beams = [("", 0.0, False)]
    for i in range(SLOTS):
        nxt = []
        top = np.argsort(-post[i])[:topk]
        for s, sc, done in beams:
            if done:
                nxt.append((s, sc + lp[i, PAD], True))
                continue
            for c in top:
                if c == PAD:
                    if s:  # empty plate not allowed
                        nxt.append((s, sc + lp[i, PAD], True))
                else:
                    nxt.append((s + CHARS[c], sc + lp[i, c], False))
        nxt.sort(key=lambda b: -b[1])
        beams = nxt[:beam]
    if not beams:
        return "", [], 0.0
    scored = [(sc + (format_prior(s) if prior else 0.0), s, sc) for s, sc, _ in beams]
    scored.sort(key=lambda t: -t[0])
    _, text, _ = scored[0]
    cc = [float(post[i, CHARS.index(ch)]) for i, ch in enumerate(text)]
    # whole-plate confidence: geometric mean of char posteriors times
    # (probability that the plate really ends here)
    end = float(post[len(text), PAD]) if len(text) < SLOTS else 1.0
    conf = float(math.exp(np.mean(np.log(np.clip(cc, 1e-9, 1))))) * min(1.0, end + 0.05) if cc else 0.0
    return text, cc, conf


# --------------------------------------------------------------------------
# reader


def _letterbox(im: np.ndarray, size: int):
    h, w = im.shape[:2]
    r = min(size / h, size / w)
    nw, nh = int(round(w * r)), int(round(h * r))
    dw, dh = (size - nw) / 2, (size - nh) / 2
    if (nw, nh) != (w, h):
        im = cv2.resize(im, (nw, nh), interpolation=cv2.INTER_LINEAR)
    t, b = int(round(dh - 0.1)), int(round(dh + 0.1))
    l, rr = int(round(dw - 0.1)), int(round(dw + 0.1))
    im = cv2.copyMakeBorder(im, t, b, l, rr, cv2.BORDER_CONSTANT, value=(114, 114, 114))
    return im, r, dw, dh


class PlateReader:
    """Detect and read one plate in a vehicle crop. CPU / ONNX Runtime."""

    def __init__(self, det_path=DET_PATH, ocr_path=OCR_PATH, det_thresh=0.3,
                 min_conf=None, temperature=None, threads=2):
        import onnxruntime as ort

        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        prov = ["CPUExecutionProvider"]
        self.det = ort.InferenceSession(str(det_path), sess_options=so, providers=prov)
        self.ocr = ort.InferenceSession(str(ocr_path), sess_options=so, providers=prov)
        self.det_thresh = det_thresh
        self.min_conf = MIN_CONF if min_conf is None else min_conf
        self.temperature = TEMPERATURE if temperature is None else temperature

    # -- detection
    def detect(self, crop: np.ndarray):
        """Best plate box (x1, y1, x2, y2, score) in crop pixels, or None."""
        if crop is None or crop.ndim != 3 or min(crop.shape[:2]) < 8:
            return None
        im, r, dw, dh = _letterbox(crop, 640)
        x = im[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255.0
        out = self.det.run(None, {self.det.get_inputs()[0].name: np.ascontiguousarray(x)})[0]
        out = out[out[:, 6] >= self.det_thresh]
        if len(out) == 0:
            return None
        o = out[np.argmax(out[:, 6])]
        H, W = crop.shape[:2]
        x1 = max(0, int((o[1] - dw) / r)); y1 = max(0, int((o[2] - dh) / r))
        x2 = min(W, int((o[3] - dw) / r)); y2 = min(H, int((o[4] - dh) / r))
        if x2 - x1 < 6 or y2 - y1 < 4:
            return None
        return x1, y1, x2, y2, float(o[6])

    # -- ocr
    def _ocr(self, plates: list[np.ndarray]) -> np.ndarray:
        batch = np.stack([cv2.resize(cv2.cvtColor(p, cv2.COLOR_BGR2RGB), (128, 64),
                                     interpolation=cv2.INTER_LINEAR) for p in plates]).astype(np.uint8)
        return self.ocr.run(["plate"], {"input": batch})[0].reshape(-1, SLOTS, NC + 1)

    def read_plate_image(self, plate: np.ndarray) -> tuple[np.ndarray, float]:
        """OCR an already-cropped plate. Two-line (square) plates are split in halves."""
        h, w = plate.shape[:2]
        if w / max(h, 1) >= 2.1:
            return _temper(self._ocr([plate])[0], self.temperature), 1.0
        top, bot = plate[: h // 2 + 1], plate[h // 2:]
        pt, pb = self._ocr([top, bot])
        pt, pb = _temper(pt, self.temperature), _temper(pb, self.temperature)
        nt = int(np.sum(np.cumprod(pt.argmax(-1) != PAD)))
        nb = int(np.sum(np.cumprod(pb.argmax(-1) != PAD)))
        rows = np.concatenate([pt[:nt], pb[:nb]])[:SLOTS]
        pad = np.zeros((SLOTS - len(rows), NC + 1)); pad[:, PAD] = 1.0
        return np.concatenate([rows, pad]), 0.0

    def read_full(self, crop: np.ndarray) -> PlateRead | None:
        """Detect + OCR; no confidence/length rejection (use read() for that)."""
        d = self.detect(crop)
        if d is None:
            return None
        x1, y1, x2, y2, s = d
        px, py = int(0.03 * (x2 - x1)), int(0.05 * (y2 - y1))
        H, W = crop.shape[:2]
        pl = crop[max(0, y1 - py): min(H, y2 + py), max(0, x1 - px): min(W, x2 + px)]
        post, _ = self.read_plate_image(pl)
        text, cc, conf = decode(post)
        if not text:
            return None
        return PlateRead(text, conf, (x1, y1, x2, y2), post, s, y2 - y1, cc)

    def read(self, vehicle_crop_bgr: np.ndarray):
        """(text, confidence, (x1, y1, x2, y2)) or None if no confident plate."""
        r = self.read_full(vehicle_crop_bgr)
        if r is None or len(r.text) < MIN_LEN or r.conf < self.min_conf:
            return None
        return r.text, r.conf, r.box


# --------------------------------------------------------------------------
# voting over a track


class PlateVote:
    """Merge noisy reads of one tracked vehicle.

    Slot posteriors of reads with the modal length are fused in log space.
    Reads of one track are strongly correlated (same pixels, adjacent frames),
    so the total evidence is divided by sqrt(sum of weights) instead of
    treating n reads as n independent witnesses.
    """

    def __init__(self, min_conf: float = 0.2):
        self.min_conf = min_conf
        self.reads: list[PlateRead] = []

    def add(self, read: PlateRead | None) -> None:
        if read is not None and read.conf >= self.min_conf and read.text:
            self.reads.append(read)

    @staticmethod
    def _weight(r: PlateRead) -> float:
        return float(np.clip(r.height / 24.0, 0.3, 1.0)) * max(r.conf, 0.05)

    def result(self) -> VotedPlate | None:
        if not self.reads:
            return None
        lens: dict[int, float] = {}
        for r in self.reads:
            lens[len(r.text)] = lens.get(len(r.text), 0.0) + self._weight(r)
        mode = max(lens, key=lens.get)
        use = [r for r in self.reads if len(r.text) == mode]
        w = np.array([self._weight(r) for r in use])
        w = w / w.max()
        lp = sum(wi * np.log(np.clip(r.probs, 1e-9, 1)) for wi, r in zip(w, use))
        lp = lp / max(1.0, math.sqrt(w.sum()))
        lp -= lp.max(-1, keepdims=True)
        post = np.exp(lp); post /= post.sum(-1, keepdims=True)
        text, cc, conf = decode(post)
        if not text:
            return None
        return VotedPlate(text, cc, post, len(use), conf)


# --------------------------------------------------------------------------
# matching

# visually confusable groups; a read of one char leaks CONFUSE mass to the others
_GROUPS = ["0OQD", "8B", "1I", "5S", "2Z", "6G", "17"]
CONFUSE = 0.06
FLOOR = 0.01  # uniform floor: any read can be wrong
_P_DIGIT, _P_LETTER = 0.6, 0.4  # char base rates in Indian plates
PI = np.array([_P_DIGIT / 10 if c.isdigit() else _P_LETTER / 26 for c in CHARS])
PI = PI / PI.sum()
GAP_INTERNAL = -2.5  # a char missing in the middle of one read
GAP_END = -0.7  # chars of one read beyond the other's extent (partial read)


def _confusion() -> np.ndarray:
    C = np.eye(NC)
    for g in _GROUPS:
        idx = [CHARS.index(c) for c in g]
        for i in idx:
            for j in idx:
                if i != j:
                    C[i, j] += CONFUSE / (len(idx) - 1)
    return C / C.sum(1, keepdims=True)


_C = _confusion()


def _chars(v: VotedPlate) -> np.ndarray:
    """(len(text), NC) smoothed distributions over real characters."""
    p = v.post[: len(v.text), :NC]
    p = p / p.sum(1, keepdims=True)
    p = p @ _C
    return (1 - FLOOR) * p + FLOOR / NC


def match(a: VotedPlate | None, b: VotedPlate | None) -> float:
    """Log likelihood ratio (nats) that two voted reads are the same plate.

    H1: both are noisy views of one plate; H0: independent plates drawn with
    Indian character base rates. Per aligned character the evidence is
    log sum_c pa(c) pb(c) / pi(c): large for confident agreement, ~0 for a
    blurry read, negative for confident disagreement (confusable pairs leak
    mass to each other so they are barely penalised). Reads of different
    length are aligned with free-ish ends (partial reads) and a heavier
    penalty for gaps inside the plate. Returns 0.0 if either is None.
    """
    if a is None or b is None:
        return 0.0
    A, B = _chars(a), _chars(b)
    m, n = len(A), len(B)
    S = np.log((A @ (B / PI).T).clip(1e-12))  # (m, n) pair evidence
    NEG = -1e9
    # overlap alignment: leading/trailing unaligned chars cost GAP_END each,
    # internal gaps cost GAP_INTERNAL.
    D = np.full((m + 1, n + 1), NEG)
    D[0, :] = GAP_END * np.arange(n + 1)
    D[:, 0] = GAP_END * np.arange(m + 1)
    D[0, 0] = 0.0
    for i in range(1, m + 1):
        for j in range(1, n + 1):
            gi = GAP_INTERNAL if 1 < j < n else GAP_END
            gj = GAP_INTERNAL if 1 < i < m else GAP_END
            D[i, j] = max(D[i - 1, j - 1] + S[i - 1, j - 1],
                          D[i - 1, j] + (GAP_INTERNAL if 0 < j < n else GAP_END),
                          D[i, j - 1] + (GAP_INTERNAL if 0 < i < m else GAP_END))
    # trailing gaps: finishing on the last row or column is cheaper
    best = D[m, n]
    for i in range(m + 1):
        best = max(best, D[i, n] + GAP_END * (m - i))
    for j in range(n + 1):
        best = max(best, D[m, j] + GAP_END * (n - j))
    # selection among placements of a shorter read inside a longer one
    return float(best - math.log(1 + abs(m - n)))
