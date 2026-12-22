/**
 * What each real clip shows, moment by moment, written by watching it. A case that plays a clip takes its steps at the
 * scene from here, so the words under the video describe the video. Only clips checked frame by frame are listed:
 * no "subscribe" cards, site watermarks or cuts between cameras. Seconds are into the cut in public/footage/.
 */
/** A moment of a clip: from, to, what happens, more detail, and the clip when a step moves to another camera. */
export type Beat = [from: number, to: number, title: string, detail: string, clip?: string];
/** Where each camera of a multi-camera case stands: longitude, latitude, and the place in words. */
export type Spot = [lng: number, lat: number, place: string];
export type Beats = { kind: string; steps: Beat[]; spots?: Spot[] };

export const BEATS: Record<string, Beats> = {
  // The team's own staged clips, filmed on three cameras in a row: one case followed from camera to camera.
  "own-case": { kind: "Robbery", steps: [
    [2, 13, "Camera 1: man stabbed in the back, bag taken", "The attacker, in a dark jacket and white trousers, comes up behind him, stabs him in the back and runs off with his bag.", "own-cam1"],
    [3.5, 8.1, "Camera 2: attacker seen running with the bag", "Crosses the car park towards the road, bag in hand.", "own-cam2"],
    [1.5, 9.5, "Camera 3: attacker seen walking away", "Slows to a walk along the road, on his phone, the bag on his back.", "own-cam3"],
  ], spots: [
    // Three places on the Somaiya Vidyavihar University campus, east to west, in the order he passes them.
    [72.90119, 19.07319, "Somaiya Ground, Somaiya Vidyavihar University"],
    [72.89835, 19.07395, "Car park by Somaiya Football Ground, Somaiya Vidyavihar University"],
    [72.89734, 19.07334, "Road by Somaiya Tennis Court, Somaiya Vidyavihar University"],
  ] },
  "ucf-stealing036": { kind: "Stealing", steps: [
    [0, 6, "Two men arrive on a motorcycle", "They stop beside a row of parked scooters."],
    [6, 13, "One crouches at a parked scooter", "The other waits on the motorcycle."],
    [13, 20, "Both ride off", "They pass right under the camera."],
  ] },
  "ucf-stealing062": { kind: "Stealing", steps: [
    [0, 8, "Two people walk up to a parked van", "Its back doors are open."],
    [8, 24, "One reaches into the back of the van", "Nobody at the front of the van turns round."],
    [24, 34, "Walks away from the van", "Heads along the road."],
  ] },
  "ucf-shoplifting016": { kind: "Shoplifting", steps: [
    [0, 6, "A woman takes boxes off a shelf", "The counter beside her is empty."],
    [6, 13, "Goes back to the shelf for more", "Nobody comes to the counter."],
    [13, 21, "Walks out of the shop", "The shop is left empty."],
  ] },
  "ucf-shoplifting017": { kind: "Shoplifting", steps: [
    [0, 2.5, "A man waits at the counter", "The shopkeeper serves him from the other side."],
    [2.5, 4.5, "Takes a bag off the counter", "The shopkeeper is turned away."],
    [4.5, 6.2, "Walks away with it", "Towards the door."],
  ] },
  "ucf-shoplifting033": { kind: "Shoplifting", steps: [
    [0, 4, "A man looks over a table of clothes", "Nobody else is near the table."],
    [4, 8, "Picks something up from the table", "Keeps his hand low."],
    [8, 12, "Moves off along the shelves", "Then comes back past the table."],
  ] },
  "ucf-burglary018": { kind: "Burglary", steps: [
    [0, 5, "A man comes to a front door at night", "A car is parked in the drive."],
    [5, 12, "Works at the door handle", "For several seconds, bent over the lock."],
    [12, 16.5, "Leaves the doorway", "Out past the car."],
  ] },
  "ucf-burglary021": { kind: "Burglary", steps: [
    [0, 10, "A pickup backs up to a garage at night", "It stops against the door."],
    [28, 40, "A motorbike is lifted onto the pickup", "From inside the garage."],
    [40, 51, "The pickup drives off", "The garage door is left open."],
  ] },
  "ucf-burglary033": { kind: "Burglary", steps: [
    [0, 5, "A man at a front door at night", "Pushes against it with both hands."],
    [5, 11, "Tries to force the door", "Leans his weight on it."],
    [11, 20, "Leaves", "The porch is empty again."],
  ] },
  "ucf-burglary035": { kind: "Burglary", steps: [
    [0, 20, "Someone crouches at a side door at night", "Just outside the porch light."],
    [20, 45, "Works at the door", "For over a minute."],
    [55, 75, "The door is open", "Someone is right at the camera."],
  ] },
  "ucf-burglary037": { kind: "Burglary", steps: [
    [0, 10, "Two men behind a bar counter at night", "The bar is closed and dark."],
    [10, 35, "They go through the till", "One holds a torch."],
    [35, 55, "One searches under the counter", "Then reaches across it."],
  ] },
  "ucf-arrest001": { kind: "Arrest", steps: [
    [3, 13, "Suspect detained", "Officers take him to the ground and hold him."],
  ] },
  "ucf-fighting042": { kind: "Fighting", steps: [
    [0, 10, "Two men come in through a glass door", "One follows the other."],
    [10, 33, "They fight in the doorway", "A bin is knocked over."],
    [33, 58, "One stays by the door", "The other has gone."],
  ] },
};

/**
 * The campus CCTV cameras of the staged case, one at each place he is seen: about 20 m north of the spot, facing it.
 * Clicking one on the map plays its own clip, with the tracking boxes.
 */
export const CASE_CAMERAS = (BEATS["own-case"].spots ?? []).map(([lng, lat], k) => ({
  id: `SVU-CAM-${k + 1}`, lng, lat: lat + 0.00018, bearing: 180, type: "campus", clip: BEATS["own-case"].steps[k][4]!,
}));

/** UCF-Crime's kinds that show each offence. None for killings: those videos are left out. */
export const KINDS: Record<string, string[]> = {
  Theft: ["Stealing", "Shoplifting"],
  "Motor vehicle theft": ["Stealing"],
  "House-breaking": ["Burglary"],
  Robbery: ["Robbery"],
  Dacoity: ["Robbery"],
  Snatching: ["Robbery"],
  "Chain snatching": ["Robbery"],
  Rioting: ["Vandalism", "Fighting"],
  "Attempt to murder": ["Fighting"],
};

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The checked clip a case plays. Cases numbered one after another get different clips. */
export function clipFor(offence: string | null, key: string): string | null {
  const kinds = KINDS[offence ?? ""] ?? [];
  const names = Object.keys(BEATS).filter((n) => kinds.includes(BEATS[n].kind)).sort();
  if (!names.length) return null;
  const number = /(\d+)$/.exec(key);
  return names[(number ? Number(number[1]) : hash(key)) % names.length];
}

/** The arrest clip for a detained step. */
export const ARREST = "ucf-arrest001";
