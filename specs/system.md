# System

## Goal
A driver hits someone, gets out and runs into a crowd. The operator should see where that person is
now, and keep seeing it as they pass from camera to camera. Losing them and saying so is acceptable.
Silently following the wrong person is not.

## Data flow
```
cameras -> detect people/vehicles -> look vector + ground position
        -> shared tracker (calibrated cameras) or per-camera tracker
        -> alerts (rules) -> operator confirms or marks someone -> case
        -> mesh follows the case across cameras -> dashboard map, shortlist, audit log
```
One process runs everything. "Mesh" means the linked graph of cameras, not software running on each
camera.

Live streams use the newest frame and drop the rest. Video files are read in order with nothing
skipped, so they may play slower than real time.

## Camera config
JSON file, see `demo/cameras.json`.

| Key | Meaning |
|---|---|
| `cameras[].id`, `lat`, `lon`, `source` | Required. Source is a file next to the config, a stream URL or a device number |
| `cameras[].homography` | Optional 3x3, image pixels to ground metres |
| `cameras[].ground_points` | Optional instead: at least 4 of `[pixel x, pixel y, lat, lon]` on the ground |
| `cameras[].rules` | Optional alert rules, see [detection.md](detection.md) |
| `neighbours` | Links per camera, default 3 |
| `max_link_m` | Longest link, default 800 |
| `links` | `[a, b, metres]`, for when the road is longer than the straight line |
| `incidents` | `true` turns on experimental hit-and-run alerts, default off. Needs ground-calibrated cameras |
| `auto` | Probability needed to follow without asking, default 0.9 |

Ground calibration is what makes crowds work. Calibrate every camera that can be.

## HTTP API
| Call | Does |
|---|---|
| `GET /state` | Time, cameras, links, pending alerts (last 50), cases (open ones first kept, 30 at most), last error |
| `GET /view/{cam}` | Latest annotated frame |
| `GET /crop/{cam}/{track}` | Best picture of a track |
| `POST /mark/{cam}?x=&y=` | Follow whoever is at, or just beside, that point (0..1). `case` is null if nobody is |
| `POST /alerts/{id}?confirm=` | Confirm and follow, or dismiss |
| `POST /cases/{id}/judge?cam=&track=&same=` | Yes or no to a sighting |
| `POST /cases/{id}/close` | Stop following |

Unknown items return 404; a sighting that can no longer be accepted returns 409. Requests must be
addressed to `127.0.0.1` or `localhost`, and POSTs from another website's page are refused.

## Not built
- Login, roles, remote access, encryption of stored data, a retention policy
- Storage: cases and tracks are lost on restart. Only the audit log is on disk
- Running parts on several machines
- Hit-and-run detection, crime clips and number plates in the live engine
