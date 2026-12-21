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

## Experimental, off by default: hit-and-run
Code: `guardrails/incidents.py`, called from `Engine._hit_and_run`. Turn on with `"incidents": true` in the
camera config. Uses shared ground positions, so only ground-calibrated cameras count.

| Alert | Fires when | Confirming follows |
|---|---|---|
| `collision` | A moving vehicle reaches a person who then falls, or stops in the vehicle's path while it brakes hard or leaves; or two vehicles meet and stop dead | The vehicle |
| `left_vehicle` | Someone appears beside a vehicle that hit someone or braked hard. Could be driver or passenger | That person |
| `fled` | That person runs off, or the vehicle leaves the scene | That person, else the vehicle |

**Measured on simulated tracks only** (200 scenes per crash type: 90% of hit-and-runs and 93.5% of car crashes flagged, driver named in 87%; 60 scenes per innocent type: 1.7% false in dense crowds, 0% in the other six). There is no real footage with vehicles here yet, so the real
false-alert rate is unknown. Measure it on real footage before turning this on by default.

## In progress, not wired in
These exist but have not been reviewed or connected. Do not describe them as working features.

- **Number plates** (`guardrails/plates.py`). Finds and reads a plate, combines reads over a track,
  and compares plates between cameras as evidence. An unreadable plate must give no answer, not a guess.
- **Crime clips** (`train/`). A classifier for fights and similar, trained on public datasets. Must be
  scored on videos from sources it was not trained on before it is allowed to raise alerts.

## To connect one of these
1. Its tests pass and its false-alert rate on ordinary footage is measured and written in
   [evaluation.md](evaluation.md).
2. The engine calls it from `step` and adds to `alerts` with the track to follow.
3. The operator sees the reason and a picture, and still has to confirm.
