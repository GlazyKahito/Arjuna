"""Fetch a blind-gap test set: 7 non-overlapping cameras of one synthetic NVIDIA retail scene.

Source: huggingface.co/datasets/nvidia/PhysicalAI-SmartSpaces (cc-by-4.0, open, no sign-up), MTMC_Tracking_2024/test/scene_070.
SYNTHETIC footage (Omniverse render + Cosmos Transfer), not real cameras. Scene is 800 s at 30 fps, 24 people, 10 cameras.
We take the first CLIP seconds of 7 cameras that never see the same person at the same moment (checked below from the
ground truth), at 2 frames/s. Only byte ranges are fetched (video head + the index at the file's end); raw heads (~0.5 GB) are deleted after clips are cut.
Nothing downloaded is executed or unpickled. usage: .venv/bin/python eval/get_gap_data.py
"""
import collections, itertools, json, math, os, struct, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np

SCENE, CAMS, CLIP, FPS = "scene_070", [625, 627, 628, 629, 630, 631, 633], 300, 30
BASE = f"https://huggingface.co/datasets/nvidia/PhysicalAI-SmartSpaces/resolve/main/MTMC_Tracking_2024/test/{SCENE}"
OUT = Path("data/gaps"); RAW = OUT / "raw" / SCENE
HEAD_FRACTION = 0.45          # of the file, enough for CLIP s of an 800 s clip (bitrate is roughly even)


def curl(url, out, rng=None):
    cmd = ["curl", "-sfL", "--retry", "3", "-A", "gap-eval/1.0", "-o", str(out)] + (["-r", rng] if rng else []) + [url]
    subprocess.run(cmd, check=True)


def fetch_video(cam):
    dst, url = RAW / f"{cam}.mp4", f"{BASE}/camera_{cam:04d}/video.mp4"
    if dst.exists(): return
    if (OUT / f"{cam}.mp4").exists(): return
    tmp = RAW / f"{cam}.part"
    hdr = subprocess.run(["curl", "-sIL", "-A", "gap-eval/1.0", url], capture_output=True, text=True).stdout.lower()
    size = int([l for l in hdr.splitlines() if l.startswith("content-length")][-1].split(":")[1])
    chunk = lambda a, b: subprocess.run(["curl", "-sfL", "--retry", "3", "-r", f"{a}-{b}", url], capture_output=True, check=True).stdout
    atoms, pos = {}, 0                     # walk top-level atoms with 16-byte reads to find 'moov'
    while pos < size:
        h = chunk(pos, pos + 15); n, kind = struct.unpack(">I4s", h[:8])
        if n == 1: n = struct.unpack(">Q", h[8:16])[0]
        atoms[kind], pos = (pos, n), pos + n
    m0, mn = atoms[b"moov"]
    head = int(size * HEAD_FRACTION)
    with open(tmp, "wb") as f:               # sparse file: real head + real index, zeros between (never decoded)
        f.truncate(size); f.write(chunk(0, head - 1)); f.seek(m0); f.write(chunk(m0, m0 + mn - 1))
    tmp.rename(dst)


def make_clip(cam):
    dst = OUT / f"{cam}.mp4"
    if dst.exists(): return
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-t", str(CLIP), "-i", str(RAW / f"{cam}.mp4"),
                    "-vf", f"select=not(mod(n\\,{FPS // 2})),setpts=N/2/TB", "-r", "2", "-an",
                    "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", str(dst)], check=True)


def main():
    RAW.mkdir(parents=True, exist_ok=True)
    gt = RAW / "ground_truth.txt"
    if not gt.exists(): curl(f"{BASE}/ground_truth.txt", gt)
    for c in CAMS:
        if not (RAW / f"calibration_{c}.json").exists(): curl(f"{BASE}/camera_{c:04d}/calibration.json", RAW / f"calibration_{c}.json")
    a = np.loadtxt(gt, usecols=range(9)); a = a[a[:, 2] < CLIP * FPS]
    # 1. blind-gap check: same person visible in two chosen cameras at once? same 1.5 m ground cell?
    sel = a[np.isin(a[:, 0], CAMS)]
    at = collections.defaultdict(set)
    for c, p, f in sel[:, :3].astype(int): at[p, f // 15].add(c)
    both = collections.Counter(pair for cs in at.values() for pair in itertools.combinations(sorted(cs), 2))
    cell = {c: set(map(tuple, np.floor(sel[sel[:, 0] == c][:, 7:9] / 1.5).astype(int))) for c in CAMS}
    shared = {(x, y): len(cell[x] & cell[y]) for x, y in itertools.combinations(CAMS, 2) if cell[x] & cell[y]}
    print(f"people seen by two chosen cameras at the same moment: {sum(both.values())} (must be 0); shared ground cells: {shared or 'none'}")
    assert not both and not shared
    # 2. calibration check: does the supplied homography map the box foot to the labelled world point?
    cams, errs, k = [], [], 6_371_000 * math.pi / 180
    mids = {}
    for c in CAMS:
        H = np.linalg.inv(np.array(json.load(open(RAW / f"calibration_{c}.json"))["homography matrix"]))   # file maps world -> pixel
        H /= H[2, 2]
        r = sel[sel[:, 0] == c][::50]
        q = (H @ np.c_[r[:, 3] + r[:, 5] / 2, r[:, 4] + r[:, 6], np.ones(len(r))].T).T
        errs.append(np.median(np.linalg.norm(q[:, :2] / q[:, 2:] - r[:, 7:9], axis=1)))
        m = H @ (960, 800, 1.0)                      # map position of a camera = ground point mid lower image (calibration only)
        mids[c] = (m[0] / m[2], m[1] / m[2])
        cams.append({"id": f"C{c}", "source": f"{c}.mp4", "homography": H.tolist()})
    print("homography foot -> world median error per camera (m):", np.round(errs, 2))
    ox, oy = mids[CAMS[0]]
    for c, cam in zip(cams, CAMS):
        c["lat"], c["lon"] = 40.0 + (mids[cam][1] - oy) / k, -75.0 + (mids[cam][0] - ox) / k / math.cos(math.radians(40.0))
    # 3. labels per half-second step: {person: {cam: [x1,y1,x2,y2]}} and world position
    labels = [collections.defaultdict(dict) for _ in range(CLIP * 2)]
    for c, p, f, x, y, w, h, wx, wy in sel.tolist():
        if f % 15 == 0 and f // 15 < len(labels): labels[int(f) // 15][int(p)][f"C{int(c)}"] = [x, y, x + w, y + h, wx, wy]
    json.dump(labels, open(OUT / "labels.json", "w"))
    json.dump({"_note": "SYNTHETIC NVIDIA PhysicalAI-SmartSpaces scene_070 (cc-by-4.0), 7 non-overlapping cameras. Map positions derived from calibration.",
               "neighbours": 3, "max_link_m": 100, "cameras": cams}, open(OUT / "cameras.json", "w"), indent=1)
    with ThreadPoolExecutor(7) as ex: list(ex.map(fetch_video, CAMS))
    with ThreadPoolExecutor(4) as ex: list(ex.map(make_clip, CAMS))
    for c in CAMS: (RAW / f"{c}.mp4").unlink(missing_ok=True)       # sparse raw heads, no longer needed
    print("done", sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file()) // 10 ** 6, "MB in data/gaps")


if __name__ == "__main__":
    main()
