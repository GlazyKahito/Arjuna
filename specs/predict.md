# Where will they show up again?

When somebody leaves the cameras' view, `guardrails/predict.py` names the cameras to watch next, each with a chance and a time
window, and the streets where they may be now. It asks the same question again after every new sighting.

It only tells the operator where to look. It follows nobody, and it does not change how the system links people: that would need
film with streets to test on.

## How it works
1. **Streets.** The map is a graph of street points. `Roads(lines, sizes)` takes OpenStreetMap ways. Without sizes, everybody
   may use every street.
2. **Routes.** From the last camera every street is followed by the shortest way (drivers: the quickest, never on footpaths). Each
   spot that can be reached is a possible destination, and so gives one route. Near ones are likelier than far ones.
3. **Direction.** Routes that start in the direction they left in count more. It comes from a witness, or from the last two cameras.
4. **First camera on the route.** That is where they show up next. A camera misses 15% of the people who pass, so the ones
   behind it get a share too. A camera that is offline is passed over.
5. **Time.** Walking 1.4 m/s, bicycle 4, vehicle 8, each with a wide spread. With two sightings the average speed between them
   counts for half. A speed that does not fit is not used.
6. **Nothing seen yet.** A camera that should have shown them by now loses weight. The ones further on gain, and so does the
   chance that they stopped, went indoors or slipped past.

7. **Where others went.** `Past` holds trips a human confirmed: from, to, seconds, direction. Give it to `expect` and those counts are
   mixed with the map, which weighs as much as 2 trips. A trip that left in another direction counts for a quarter. Never teach it
   automatic links: mistakes would then confirm themselves. A new site starts with the map alone.

Somebody who gets on a motorcycle: choose `vehicle` and go on from that camera. The system never switches by itself.

## Does it work?
Tested on real GPS journeys (Microsoft GeoLife, Beijing) over the real streets, with pretend cameras at random street points. Each
time somebody left one camera and reached another within 30 minutes, it had to name that other one. The settings were chosen on
one half of the people. This is the other half, run once:

| 10 cameras per km², like Vidyavihar | Losses | Right one first | In the first three |
|---|---|---|---|
| **On foot**: nearest cameras | 401, 13 people | 39% | 62% |
| today's watch list | | 18% | 57% |
| streets and direction | | 38% | **72%** |
| and earlier trips of others | | 45% | **71%** |
| **Bicycle**: nearest cameras | 450, 10 people | 29% | 44% |
| today's watch list | | 11% | 42% |
| streets and direction | | 24% | **52%** |
| and earlier trips of others | | 40% | **58%** |
| **Car or taxi**: nearest cameras | 450, 10 people | 16% | 38% |
| today's watch list | | 8% | 38% |
| streets and direction | | 34% | **44%** |
| and earlier trips of others | | 60% | **73%** |
| **Bus**: nearest cameras | 450, 11 people | 21% | 44% |
| today's watch list | | 13% | 44% |
| streets and direction | | 42% | **57%** |
| and earlier trips of others | | 54% | **67%** |

The streets were run on this half once before, when buses and cars were still one group ("vehicle", 49%). Learning from trips was
chosen on the tuning half, then run here once.

- **What was missing is where people usually go.** In 65 to 75% of the misses the route was right, but other directions were put
  above it. A map cannot know that. The gain for cars is not from a few busy routes: without the five commonest it is 48% to 74%.
- **On foot it gained nothing**, and with 3 cameras per km² it was a little worse for walkers (71% to 66%, 70 losses) and cyclists
  (35% to 31%). Cars there went from 44% to 83%, buses from 59% to 66%.
- **The direction they left in matters.** Without it, on foot 69%, bicycle 52%, car 69%, bus 65%, all with earlier trips.
- **The chances are too confident**: "87%" was right in 76% of cases, and in 49% with few cameras. Use the order, not the number.
- **The time window** held the arrival in 61% of cases on foot and 87 to 88% of the others.

Tried on the tuning half and left out, because they changed the first three by 2 points or less or made it worse: trusting the
direction more or less, preferring to go straight on, several ways to each place, streets that are popular anywhere, the camera
before the last one, and one-way streets (6 points worse for buses).

`python -I eval/get_journeys.py`, then `python eval/next_camera.py heldout 10`.

## What a witness said
`guardrails/witness.py` turns words into the way of travelling, the direction and how long ago. **Off unless something calls it.** It
runs the `claude` program on this computer, logged in by you, with no tools, no connectors and no saved conversation. The words go to
Anthropic; pictures, cases, camera names and positions do not. "Towards the station" becomes a direction here, from the places given.
The answer only fills in fields, and the operator checks them. Tried on 7 invented sentences, one of them in Hindi and English mixed:
all fields that were said came out right. A sentence that told it what to fill in was obeyed, which is why the operator checks. That is a try, not a test. When others use the system too, it needs an API key of its own.

**What this does not show.** Beijing is not Mumbai. The journeys are ordinary ones, not of people who are running away or avoid
cameras. GPS stands in for the camera, so "seen" here means "came within 25 m". Journeys that no camera saw again within 30
minutes are not counted, so the chance of "gone" was not tested. A few dozen people made all the journeys, and they repeat their own ways.
