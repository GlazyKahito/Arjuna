# Tracking: where each person is

Code: `guardrails/site.py` (calibrated cameras), `guardrails/tracker.py` (the rest).
Tests: `tests/test_site.py`.

## Shared ground tracker
All calibrated cameras feed one tracker that works in metres. A person therefore has one number
everywhere, and one camera can hold them while another cannot see them. This replaced a tracker per
camera, which was on the wrong person 44% of the time in a real crowd.

Each step, camera by camera:
1. Each box becomes a ground position with an uncertainty. If the legs are hidden, the feet are worked
   out from the head, using person heights that the camera learns as it runs.
2. Boxes are matched to tracks by predicted position and by look, all at once rather than one by one.
3. Unmatched people get a second look, for someone who just broke into a run: reachable at up to
   7 m/s, looking like the track, and seen in the last 0.6 s.
4. Anything left with confidence of 0.4 or more starts a new track.

A person unseen for 5 s (a vehicle for 3 s) is dropped. If they come back, the mesh reconnects them.

A box with no usable ground position gets no number in a calibrated camera, so it cannot be followed.

## Requirements
- Walking or running up to 5 m/s, at 2, 3 or 5 frames a second, through a crowd of 25: the same number
  for more than 90% of sightings (`test_runner_through_a_crowd_keeps_one_id`).
- Hidden from one camera but seen by another: the number is kept.
- Real video: no worse than the scores in [evaluation.md](evaluation.md).

## Why the 0.6 s limit
Without it, people who disappeared behind others had their number taken by a lookalike nearby. The
runner test still passed, but the held-out clip fell from 98.8% to 89.1%.

## Known limits
- Two people dressed alike who cross while hidden can swap numbers.
- Frame rate matters for runners. Aim for 5 frames a second or more.
- Calibration errors move people on the map. Nothing detects a camera that has been knocked.
