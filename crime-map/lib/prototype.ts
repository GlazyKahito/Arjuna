import type { Report } from "./engine.ts";

/** Seconds the loading bar takes. */
export const PROTOTYPE_SECONDS = 28;

export type SampleClip = { name: string; seconds: number | null; still: string | null; /** The clip, playable in this page. */ video?: string | null };

/** How the person moves through each clip, in turn. */
const WAYS = ["walking left to right across the picture", "walking towards the camera", "walking away from the camera", "crossing from right to left"];
/** How sure the matching would be on each later clip. */
const SURE = [0.91, 0.84, 0.78];
/** What the crime model would rate each clip, in turn. */
const SCORES = [0.68, 0.21, 0.14, 0.11];

const STORY = [
  { seconds: 12.87, from: 2, to: 12.8 },
  { seconds: 8.07, from: 3.5, to: 8 },
  { seconds: 13.47, from: 1.5, to: 9.5 },
];

function inStory(clips: SampleClip[]): { clip: SampleClip; from?: number; to?: number }[] {
  const left = [...clips];
  const known = STORY.flatMap((s) => {
    const k = left.findIndex((c) => c.seconds !== null && Math.abs(c.seconds - s.seconds) < 0.4);
    return k < 0 ? [] : [{ clip: left.splice(k, 1)[0], from: s.from, to: s.to }];
  });
  return [...known, ...left.map((clip) => ({ clip }))];
}

/** Whether these are the team's three clips of the campus case, which have their story already. */
export const isStaged = (clips: SampleClip[]) => clips.length >= 2 && inStory(clips).every((s) => s.from !== undefined);

export function sampleReport(added: SampleClip[]): Report {
  const story = inStory(added);
  const clips = story.map((s) => s.clip);
  const staged = clips.length >= 2 && story.every((s) => s.from !== undefined);
  const names = clips.map((c, i) => c.name.trim() || `Camera ${i + 1}`);
  const span = (seconds: number | null) => {
    const s = seconds && Number.isFinite(seconds) && seconds > 0 ? seconds : 20;
    return { from: Math.round(s * 0.25 * 10) / 10, to: Math.round(s * 0.65 * 10) / 10 };
  };
  return {
    offence: "",
    description: "",
    people: clips.length * 2 + 1,
    cameras: names,
    crime: { available: true, scores: Object.fromEntries(names.map((n, i) => [n, SCORES[i] ?? 0.1])), flagged: names[0] },
    suspect: !staged ? null : {
      picked: "scene",
      fit: null,
      wears: { top: "grey", bottoms: "dark blue" },
      bag: true,
      sightings: clips.map((c, i) => ({
        camera: names[i], cam: `cam${i + 1}`, track: i + 1, ...(story[i].from === undefined ? span(c.seconds) : { from: story[i].from!, to: story[i].to! }),
        sure: i === 0 ? 1 : SURE[i - 1] ?? 0.75, by: i === 0 ? "scene" as const : "appearance" as const,
        way: WAYS[i % WAYS.length], photo: null, still: c.still, video: c.video ?? null,
      })),
      not_seen: [],
      on_flagged: true,
    },
    others: [],
  };
}
