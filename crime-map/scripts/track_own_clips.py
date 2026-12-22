"""
Draws tracked boxes on the team's three staged clips with the same detector Guardrails uses (YOLO11s, ByteTrack):
people in red, cars and other vehicles in grey, each with the number the tracker keeps for it from frame to frame.

    python scripts/track_own_clips.py C:/dev/guardrails

Reads public/footage/own-cam1..3-raw.mp4 (the untouched clips; made from own-camN.mp4 on the first run) and writes
public/footage/own-camN.mp4, which the map plays. Needs Ultralytics, OpenCV and ffmpeg.
"""
import shutil
import subprocess
import sys
from pathlib import Path

import cv2
from ultralytics import YOLO

OUT = Path(__file__).resolve().parent.parent / "public" / "footage"
PERSON, VEHICLES = 0, {1: "Bicycle", 2: "Car", 3: "Motorbike", 5: "Bus", 7: "Truck"}


def main(guardrails: Path) -> None:
    model = YOLO(str(guardrails / "weights" / "yolo11s.pt"))
    for n in (1, 2, 3):
        clip, raw = OUT / f"own-cam{n}.mp4", OUT / f"own-cam{n}-raw.mp4"
        if not raw.exists():
            shutil.copyfile(clip, raw)
        cap = cv2.VideoCapture(str(raw))
        fps, w, h = cap.get(cv2.CAP_PROP_FPS) or 30, int(cap.get(3)), int(cap.get(4))
        scale = 960 / max(w, h)
        W, H = int(w * scale) // 2 * 2, int(h * scale) // 2 * 2
        out = subprocess.Popen(
            ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-",
             "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-g", str(int(fps)), "-movflags", "+faststart", str(clip)],
            stdin=subprocess.PIPE)
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            frame = cv2.resize(frame, (W, H))
            result = model.track(frame, persist=True, classes=[PERSON, *VEHICLES], conf=0.3, imgsz=960, tracker="bytetrack.yaml", verbose=False)[0]
            if result.boxes.id is not None:
                for (x1, y1, x2, y2), kind, ident in zip(result.boxes.xyxy.int().tolist(), result.boxes.cls.int().tolist(), result.boxes.id.int().tolist()):
                    colour = (40, 40, 230) if kind == PERSON else (200, 200, 200)
                    label = f"{'Person' if kind == PERSON else VEHICLES[kind]} {ident}"
                    cv2.rectangle(frame, (x1, y1), (x2, y2), colour, 2)
                    (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
                    cv2.rectangle(frame, (x1, max(0, y1 - th - 8)), (x1 + tw + 8, max(th + 8, y1)), colour, -1)
                    cv2.putText(frame, label, (x1 + 4, max(th + 4, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255) if kind == PERSON else (20, 20, 20), 1, cv2.LINE_AA)
            out.stdin.write(frame.tobytes())
        out.stdin.close()
        out.wait()
        model.predictor.trackers[0].reset()
        print("tracked", clip.name)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
