# Tracking in hard conditions

`eval/conditions.py` makes degraded copies of one labelled traffic video in memory, runs the detector and the camera tracker
on each exactly as `eval/traffic_tracking.py` does (yolo11s, ordinary camera, vehicles from 64 px, `tracker.py`), and scores
them with `eval/motmetrics_small.py`. It measures only; nothing was tuned on it.

```sh
python C:/dev/gr/tools/turn.py eval/conditions.py [video] [frames]   # default detrac_64_MVI_39271, first 150 frames; about 90 s
```

UA-DETRAC `detrac_64_MVI_39271` (a held-out video), first 150 labelled frames, 5 frames a second:

| Condition | IDF1 | MOTA | Found | ID switches | IDF1 vs clean |
|---|---|---|---|---|---|
| clean | 30.8% | 8.2% | 20.4% | 0 | |
| 1 of 3 frames kept (1.7 fps) | 19.5% | 2.2% | 19.0% | 17 | -11.3 pts |
| 1 of 5 frames kept (1 fps) | 22.0% | 1.2% | 19.3% | 7 | -8.8 pts |
| night (gamma 1.6, 30% light, noise sd 6) | 29.6% | 4.4% | 20.7% | 5 | -1.2 pts |
| rain (900 streaks, slight blur) | 30.6% | 7.5% | 20.8% | 2 | -0.2 pts |
| motion blur (15 px sideways) | 29.7% | 2.1% | 20.9% | 3 | -1.2 pts |
| JPEG quality 20 | 22.7% | -2.3% | 15.7% | 5 | -8.1 pts |
| JPEG quality 8 | 0.0% | 0.0% | 0.0% | 0 | -30.8 pts |

What fails worst:
- **Heavy compression.** At JPEG quality 8 the detector finds almost nothing (about 55 boxes a frame fall to 1 to 7, none of
  them a labelled vehicle of 64 px or more), so there is nothing to track. Quality 20 already loses a quarter of what is found.
  The frames are 960x540 and are enlarged to 1600 px for the detector, which enlarges the blocks too. A low-bit-rate camera
  stream is the most likely real case of this.
- **Low frame rate.** The detector sees the same pictures, so what is found barely moves, but the tracker loses vehicles
  between frames: 17 ID switches at 1.7 fps against none at 5 fps. The tracker expects frames close together.
- Night, rain and blur cost little IDF1 here, but blur and night halve MOTA or worse with the same share found, so they add
  wrong boxes or switches rather than losing vehicles.

How far to trust this:
- One video, 150 frames, one run. The degradations are made up and seeded, not filmed: real night has headlights, glare and
  a camera that changes exposure, and real rain has drops on the lens. Treat the rows as a ranking, not a forecast.
- Only about 20% of labelled vehicles are found even when clean, because an ordinary camera drops vehicles under 64 px. The
  conditions therefore only test large, near vehicles, the easiest ones; small far vehicles would likely suffer more.
- Low frame rate rows are scored on the kept frames only, so their ID switch counts come from fewer frames.
- People (WILDTRACK, the ground tracker) and the typed vehicle camera (UVH-26 model) were not measured.
