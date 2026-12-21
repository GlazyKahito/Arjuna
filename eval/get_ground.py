"""Pixel -> ground-metre homography per WILDTRACK camera, fitted ONLY on frames after the test clip
(the stand-in for an installer calibrating a camera). Also stores true ground positions."""
import json, re, struct, subprocess, zlib
import cv2, numpy as np
URL = "https://huggingface.co/datasets/sein123/wildtrack/resolve/main/Wildtrack_dataset_full.zip"
b = subprocess.run(["curl", "-sfL", "-r", "0-1100000", URL], capture_output=True, check=True).stdout
frames, i = {}, 0
while (i := b.find(b"PK\x03\x04", i)) >= 0:
    nl, xl = struct.unpack("<2H", b[i+26:i+30]); n = b[i+30:i+30+nl].decode("utf8", "replace")
    m = re.fullmatch(r"Wildtrack_dataset/annotations_positions/(\d+)\.json", n)
    if m: frames[int(m[1])] = json.loads(zlib.decompressobj(-15).decompress(b[i+30+nl+xl:]))
    i += 4
def xy(p): return -3 + .025 * (p % 480), -9 + .025 * (p // 480)
json.dump([{str(p["personID"]): xy(p["positionID"]) for p in frames[f]} for f in range(0, 300, 5)], open("data/wildtrack/positions.json", "w"))
out = {}
for c in ("C1", "C3", "C4", "C6"):
    def pts(sel): return [(((v["xmin"]+v["xmax"])/2, v["ymax"]), xy(p["positionID"])) for f, fr in frames.items() if sel(f) for p in fr
                          for v in p["views"] if v["viewNum"] == int(c[1])-1 and v["xmin"] > 0 and v["ymax"] < 1075 and v["xmax"] < 1915]
    tr, te = pts(lambda f: f >= 600), pts(lambda f: f < 300)
    H, _ = cv2.findHomography(np.float32([a for a, _ in tr]), np.float32([g for _, g in tr]), cv2.RANSAC, 0.3)
    e = np.linalg.norm(cv2.perspectiveTransform(np.float32([[a for a, _ in te]]), H)[0] - np.float32([g for _, g in te]), axis=1)
    print(c, "fit on", len(tr), "| ground error on test frames, metres p50/p90:", np.percentile(e, [50, 90]).round(2)); out[c] = H.tolist()
json.dump(out, open("data/wildtrack/homography.json", "w"))
