"""Evaluate guardrails.plates on Indian plate crops (data/plates/zenitsu, text-labelled).

    .venv/bin/python -I eval/plates_eval.py raw      # run models, cache slot posteriors
    .venv/bin/python -I eval/plates_eval.py report   # accuracy / calibration / by height
    .venv/bin/python -I eval/plates_eval.py track    # vote + match on simulated multi-view tracks

The labelled set is plate crops (not whole vehicles). Detection on whole-vehicle
scenes is probed by pasting crops into a synthetic canvas ("embed").
"""
import json, re, sys, time
from pathlib import Path
import cv2, numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from guardrails import plates as P  # noqa: E402

DATA = ROOT / "data/plates/zenitsu"
CACHE = ROOT / "data/plates/cache_raw.npz"
norm = lambda s: re.sub(r"[^A-Z0-9]", "", (s or "").upper())


def lev(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (x != y))
    return d[-1]


def labels():
    L = json.load(open(DATA / "labels.json"))
    for l in L:
        l["gt"] = norm(l["text"])
    return [l for l in L if 6 <= len(l["gt"]) <= 10]


def raw():
    L = labels()
    R = P.PlateReader(temperature=1.0)
    probs = np.zeros((len(L), P.SLOTS, P.NC + 1), np.float32)
    det = np.zeros(len(L)); hgt = np.zeros(len(L)); ms = np.zeros((len(L), 3))
    for i, l in enumerate(L):
        im = cv2.imread(str(DATA / l["file"]))
        hgt[i] = im.shape[0]
        t0 = time.perf_counter(); d = R.detect(im); t1 = time.perf_counter()
        if d is None:
            ms[i] = (t1 - t0) * 1e3, 0, 0
            continue
        x1, y1, x2, y2, s = d
        pl = im[y1:y2, x1:x2]
        t2 = time.perf_counter(); pr, _ = R.read_plate_image(pl); t3 = time.perf_counter()
        probs[i] = pr; det[i] = s; ms[i] = (t1 - t0) * 1e3, (t3 - t2) * 1e3, 1
        # box height on the crop (pixel height of the plate region actually read)
        hgt[i] = y2 - y1
    np.savez(CACHE, probs=probs, det=det, hgt=hgt, ms=ms)
    print("n", len(L), "det rate", (det > 0).mean(), "ms det/ocr (detected)",
          ms[det > 0, 0].mean(), ms[det > 0, 1].mean())


def decode_all(probs, det, T):
    out = []
    for i in range(len(probs)):
        if det[i] == 0:
            out.append(("", [], 0.0)); continue
        out.append(P.decode(P._temper(probs[i], T)))
    return out


def fit_T(probs, det, L, idx):
    best = None
    for T in (0.8, 1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3):
        nll = []
        for i in idx:
            if det[i] == 0: continue
            p = P._temper(probs[i], T)
            g = L[i]["gt"]
            for k in range(P.SLOTS):
                c = P.CHARS.index(g[k]) if k < len(g) else P.PAD
                nll.append(-np.log(max(p[k, c], 1e-9)))
        m = np.mean(nll); print(f"  T={T}: slot NLL {m:.4f}")
        if best is None or m < best[0]: best = (m, T)
    return best[1]


def report():
    L = labels(); z = np.load(CACHE); probs, det, hgt, ms = z["probs"], z["det"], z["hgt"], z["ms"]
    n = len(L); even = np.arange(0, n, 2); odd = np.arange(1, n, 2)
    print("fit T on even half:"); T = fit_T(probs, det, L, even); print("T =", T)
    dec = decode_all(probs, det, T)
    gt = [l["gt"] for l in L]
    ok = np.array([d[0] == g for d, g in zip(dec, gt)])
    cacc = np.array([max(0, 1 - lev(d[0], g) / len(g)) for d, g in zip(dec, gt)])
    conf = np.array([d[2] for d in dec])
    detd = det > 0
    print(f"\nALL n={n}  detection {detd.mean():.3f}  exact(all) {ok.mean():.3f}  exact(detected) {ok[detd].mean():.3f}  char acc(all) {cacc.mean():.3f}")
    # threshold from even half: highest coverage with wrong-confident <= 1% of answered
    def stats(idx, th):
        a = np.array([i for i in idx if detd[i] and conf[i] >= th and len(dec[i][0]) >= P.MIN_LEN])
        if len(a) == 0: return 0, 0, 0, 0
        return len(a) / len(idx), ok[a].mean(), (~ok[a]).sum() / len(idx), (~ok[a]).mean()
    print("\nthreshold sweep (even half): th coverage acc_answered wrong/all wrong/answered")
    for th in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95):
        print(" ", th, *[f"{x:.3f}" for x in stats(even, th)])
    th = float(sys.argv[2]) if len(sys.argv) > 2 else P.MIN_CONF
    print(f"\nHELD-OUT odd half at th={th}: coverage {stats(odd, th)[0]:.3f} acc_answered {stats(odd, th)[1]:.3f} wrong/all {stats(odd, th)[2]:.4f} wrong/answered {stats(odd, th)[3]:.4f}")
    print("  all rows at th:", [f"{x:.3f}" for x in stats(range(n), th)])
    print("\nby plate pixel height (all rows): bucket n det exact(all) char acc coverage@th acc_answered wrong/answered")
    for lo, hi in ((0, 16), (16, 24), (24, 32), (32, 48), (48, 80), (80, 1e9)):
        idx = np.array([i for i in range(n) if lo <= hgt[i] < hi])
        if len(idx) == 0: continue
        s = stats(idx, th)
        print(f"  {lo}-{hi}: {len(idx)} {detd[idx].mean():.2f} {ok[idx].mean():.3f} {cacc[idx].mean():.3f} {s[0]:.2f} {s[1]:.3f} {s[3]:.3f}")
    print(f"\nms/crop (detected): detector {ms[detd,0].mean():.1f}  ocr {ms[detd,1].mean():.1f}  total {ms[detd,:2].sum(1).mean():.1f}")
    # pad-aware failure kinds
    wrong = [i for i in range(n) if detd[i] and not ok[i]]
    k = {"len differs": sum(len(dec[i][0]) != len(gt[i]) for i in wrong),
         "same len": sum(len(dec[i][0]) == len(gt[i]) for i in wrong)}
    print("wrong detected:", len(wrong), k)
    return T


if __name__ == "__main__":
    {"raw": raw, "report": report}[sys.argv[1]]()
