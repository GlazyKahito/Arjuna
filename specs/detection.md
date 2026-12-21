# Detection: what raises an alert

An alert names a camera, a track and a reason. It does nothing until the operator confirms it.
Confirming opens a case, even if the track has since gone.

## Working in the engine: road rules
Code: `guardrails/rules.py`. Set per camera under `rules`. Coordinates are 0..1 of the image.

| `type` | Fires when | Settings |
|---|---|---|
| `restricted_zone` | A track's feet or wheels are in the zone | `zone` |
| `wrong_way` | It moves against the allowed direction | `allowed` [dx, dy], `min_move` (0.15), `zone` |
| `stopped` | It stays in one place | `seconds` (10), `zone` |

All accept `kinds` and `name`. A rule fires once per track.

## In progress, not wired in
These files exist but have not been reviewed or connected. Do not describe them as working features.

- **Hit-and-run** (`guardrails/incidents.py`). From tracks on the ground: a vehicle closes on a person
  and touches them, then the person falls or stops, or the vehicle brakes hard or leaves. Should name
  the vehicle, the victim and anyone who got out, so that the driver can be followed on foot.
- **Number plates** (`guardrails/plates.py`). Finds and reads a plate, combines reads over a track,
  and compares plates between cameras as evidence. An unreadable plate must give no answer, not a guess.
- **Crime clips** (`train/`). A classifier for fights and similar, trained on public datasets. Must be
  scored on videos from sources it was not trained on before it is allowed to raise alerts.

## To connect one of these
1. Its tests pass and its false-alert rate on ordinary footage is measured and written in
   [evaluation.md](evaluation.md).
2. The engine calls it from `step` and adds to `alerts` with the track to follow.
3. The operator sees the reason and a picture, and still has to confirm.
