/*
 * Real video for the map, and nothing drawn. Two research datasets, cut and blurred by the scripts in scripts/:
 * - UCF-Crime: real CCTV of real crimes. The steps at the scene play one checked video of the case's kind of crime,
 *   each step the moment its words describe (lib/clip-beats.ts), and a detained step a real arrest. Heads are blurred.
 * - MEVA: real street footage with every person and vehicle blurred, for the camera views.
 * Neither was filmed in Vidyavihar, and neither shows the sample case it is played for. Each picture says so on it.
 */

export type Clip = {
  source: "ucf" | "meva" | "own";
  /** UCF-Crime's name for the crime, or "street". */
  kind: string;
  seconds: number;
  /** Where the crime is in the cut, in seconds, as UCF-Crime annotated it. */
  crime?: [number, number];
};
export type Footage = { credits: Record<string, string>; clips: Record<string, Clip> };

import { ARREST, BEATS, CASE_CAMERAS, clipFor } from "./clip-beats.ts";
export { KINDS } from "./clip-beats.ts";

/** Which part of a case a picture is for: a step at the scene, the arrest, or a camera view (looped street footage). */
export type Part = { scene: number; of: number } | { detained: true } | { camera: string };
/** What to show: the case (or camera) it belongs to, its offence and the part. */
export type Want = { key: string; offence: string | null; part: Part };
export type Plan = { clip: string; from: number; to: number; loop: boolean };

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const pick = (footage: Footage, kinds: string[], key: string) => {
  const names = Object.keys(footage.clips).filter((n) => kinds.includes(footage.clips[n].kind)).sort();
  return names.length ? names[hash(key) % names.length] : null;
};

/** The real video for a part, or null when there is none: no drawn film stands in. The same want always gives the same plan. */
export function planFor(want: Want, footage: Footage | null): Plan | null {
  if (!footage) return null;
  const { part } = want;
  if ("camera" in part) {
    const own = CASE_CAMERAS.find((c) => c.id === part.camera)?.clip;
    if (own) return footage.clips[own] ? { clip: own, from: 0, to: footage.clips[own].seconds, loop: true } : null;
    const clip = pick(footage, ["street"], part.camera);
    return clip ? { clip, from: 0, to: footage.clips[clip].seconds, loop: true } : null;
  }
  if ("detained" in part) {
    const [[from, to]] = BEATS[ARREST].steps;
    return footage.clips[ARREST] ? { clip: ARREST, from, to, loop: false } : null;
  }
  // At the scene: the moment of the checked clip that the step's words describe (lib/clip-beats.ts).
  const clip = clipFor(want.offence, want.key);
  if (!clip || !("scene" in part)) return null;
  const beat = BEATS[clip].steps[Math.min(part.scene, BEATS[clip].steps.length - 1)];
  const name = beat[4] ?? clip;
  if (!footage.clips[name]) return null;
  return { clip: name, from: beat[0], to: Math.min(beat[1], footage.clips[name].seconds), loop: false };
}

/** The second of the clip to show. `t` is seconds into the step, or seconds since 1970 for a camera view. */
export const clipSecond = (plan: Plan, t: number) =>
  plan.loop ? ((t % plan.to) + plan.to) % plan.to : Math.min(plan.to, plan.from + Math.max(0, t));

/** Address of the frame saved closest before the start of a plan, for thumbnails. */
export const posterOf = (plan: Plan) => `/footage/${plan.clip}-${String(Math.floor(plan.from / 5) * 5).padStart(2, "0")}.jpg`;

const NOUNS: Record<string, string> = { Stealing: "a theft", Shoplifting: "shoplifting", Burglary: "a burglary", Robbery: "a robbery", Vandalism: "vandalism", Fighting: "a fight", Arrest: "an arrest" };

/** Said on the picture itself, so a screenshot keeps it. */
export function onPicture(clip: Clip): string[] {
  if (clip.source === "own") return ["Staged by our team to show how a case is followed from camera to camera.", "Not a real crime."];
  return clip.source === "meva"
    ? ["Real street footage, MEVA research dataset, USA. People and vehicles blurred.", "Not this camera or place."]
    : [`Real CCTV of ${NOUNS[clip.kind] ?? clip.kind.toLowerCase()}, UCF-Crime research dataset. Heads blurred.`, "Not this incident or place."];
}
