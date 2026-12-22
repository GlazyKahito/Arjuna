/**
 * What Claude makes of a set of clips, from contact sheets of each: what happened, who did it, how they looked, which
 * clips show them, and which moment of which clip shows each step, in the order it happened.
 */

/** A contact sheet sent to Claude: which clip, the seconds it covers, and its file name in the folder Claude reads. */
export type Still = { clip: number; second: number; to: number; file: string };

export type Moment = { clip: number; from: number; to: number; title: string; text: string };
/** Whether the main person is in a clip, what the clip shows, and whether it is before, during or after the main event. */
export type Sighting = { clip: number; seen: boolean; note: string; when: When | null };
export type When = "before" | "during" | "after";
const WHEN: When[] = ["before", "during", "after"];
export type ClipStory = {
  /** A few words for what happened, such as "Bag snatched", or "No crime seen". */
  title: string;
  /** Whether what happened looks like a crime. */
  crime: boolean;
  summary: string;
  /** What kind of place it is, from the pictures. */
  place: string;
  /** How the main person looked: label and words, only what the pictures show. */
  person: [label: string, value: string][];
  /** One per clip, in clip order. */
  clips: Sighting[];
  /** The steps of what happened, in the order they happened. */
  moments: Moment[];
};

export const RULES = `You look at frames from CCTV or phone clips for a police dashboard and say plainly what happened.
Use only what the frames show. Never guess a name, age in years, religion, caste or ethnicity. Describe clothes, hair,
build and what people carry. If nothing that looks like a crime happens, say so plainly. Answer with JSON only.`;

/** Frames on one contact sheet: 3 across, 3 down. */
export const SHEET_FRAMES = 9;
/** Most sheets for one clip. */
export const SHEETS = 4;

/** Seconds to take frames at: half a second apart, or further for a long clip, so it fits on the sheets. */
export function frameSeconds(length: number): number[] {
  const s = Number.isFinite(length) && length > 0 ? length : 1;
  const step = Math.max(0.5, s / (SHEET_FRAMES * SHEETS));
  const out: number[] = [];
  for (let t = Math.min(0.25, s / 2); t < s && out.length < SHEET_FRAMES * SHEETS; t += step) out.push(Math.round(t * 100) / 100);
  return out;
}

/** The request: the clips, their lengths, and the sheets to read, by file name. */
export function promptFor(clips: { name: string; seconds: number }[], stills: Still[]): string {
  const lines = clips.map((c, i) => {
    const own = stills.filter((s) => s.clip === i).map((s) => `${s.file} (${s.second.toFixed(1)} to ${s.to.toFixed(1)} s)`).join(", ");
    return `Clip ${i + 1}, "${c.name}", ${c.seconds.toFixed(1)} seconds long. Sheets: ${own || "none"}`;
  });
  return `Each picture is a contact sheet of frames from one clip, in time order: left to right, then top to bottom.
The second each frame is from is printed in its top-left corner.

${lines.join("\n")}

Read every sheet with the Read tool before answering. Then:
1. In each clip, follow every person and everything they hold from frame to frame: who comes near whom, who touches
   whom, and who holds each thing before and after. Decide what happened from those changes, not from any one frame.
2. Pick the main person: whoever committed a crime, or if there was none, the person the clips follow most.
3. For each clip, say whether that same person is in it, judged by clothes, build, hair and what they carry.
   A clip where they do not appear is "seen": false, however much else happens in it.
4. Work out the order: the clips may come from different cameras and were added in any order. Find the clip with the
   main event. For every other clip where the main person is seen, write what they hold in it, then compare: if they
   already have what they got in the main event, the clip is "after"; if they do not have it yet, it is "before".
   Among the clips after, the one where they are still running, or nearest the scene, comes first.

Answer with this JSON and nothing else:
{
  "title": "a few words for what happened, or No crime seen",
  "crime": true or false, whether what happened looks like a crime,
  "summary": "two or three plain sentences: what happened, to whom, and where the main person went",
  "place": "what kind of place it is, from the frames only, such as an open dirt ground beside college buildings",
  "person": [["Who", "e.g. young man, slim build"], ["Hair", "..."], ["Top", "..."], ["Trousers", "..."], ["Shoes", "..."], ["Carrying", "..."]],
  "clips": [{"clip": 1, "seen": true, "holding": "what the main person holds here", "when": "one word: before, during or after", "note": "a few words on what this clip shows"}],
  "moments": [{"clip": 1, "from": 4.0, "to": 6.5, "title": "short title", "text": "one sentence of what happens"}]
}
"clips" has one entry for every clip ("when" is null where the main person is not seen). "moments" are the steps of what happened, in order: one to three for each clip
where the main person is seen, none for the others. "clip" is the clip number above; "from" and "to" are seconds in
that clip, read from the frame labels. Leave out person rows the frames do not show.`;
}

const text = (v: unknown, most = 400) => (typeof v === "string" ? v.trim().slice(0, most) : "");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Claude's answer as a story, or null when it is not one. Clips are numbered from 0, and seconds kept inside each clip. */
export function parseStory(answer: string, seconds: number[]): ClipStory | null {
  const start = answer.indexOf("{"), end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(answer.slice(start, end + 1)); } catch { return null; }
  const title = text(raw.title, 80), summary = text(raw.summary, 700);
  if (!title || !summary) return null;
  const clipOf = (v: unknown) => { const k = Number(v) - 1; return Number.isInteger(k) && k >= 0 && k < seconds.length ? k : null; };
  const person = (Array.isArray(raw.person) ? raw.person : [])
    .filter((p): p is [unknown, unknown] => Array.isArray(p) && p.length >= 2)
    .map(([k, v]) => [text(k, 30), text(v, 160)] as [string, string])
    .filter(([k, v]) => k && v)
    .slice(0, 8);
  const moments = (Array.isArray(raw.moments) ? raw.moments : []).flatMap((m): Moment[] => {
    if (!m || typeof m !== "object") return [];
    const { clip, from, to, title: t, text: words } = m as Record<string, unknown>;
    const k = clipOf(clip);
    if (k === null) return [];
    const length = seconds[k];
    const a = Math.min(Math.max(0, Number(from) || 0), Math.max(0, length - 0.5));
    const b = Math.min(length, Math.max(a + 0.5, Number(to) || length));
    return [{ clip: k, from: a, to: b, title: text(t, 80) || `Clip ${k + 1}`, text: text(words) }];
  }).slice(0, 10);
  const said = new Map<number, Record<string, unknown>>();
  for (const c of Array.isArray(raw.clips) ? raw.clips : []) {
    const k = c && typeof c === "object" ? clipOf((c as Record<string, unknown>).clip) : null;
    if (k !== null && !said.has(k)) said.set(k, c as Record<string, unknown>);
  }
  // A clip with a moment shows the person, whatever else was said about it.
  const clips = seconds.map((_, k): Sighting => {
    const c = said.get(k);
    const when = (text(c?.when, 60).toLowerCase().match(/before|during|after/)?.[0] as When | undefined) ?? null;
    return { clip: k, seen: moments.some((m) => m.clip === k) || c?.seen === true, note: capital(text(c?.note, 200)), when };
  });
  // Steps follow the before, during and after each clip was given, so the order agrees with what the person holds;
  // within each, Claude's own order.
  const rank = (k: number) => { const w = clips[k].when; return w ? WHEN.indexOf(w) : 1; };
  const ordered = moments.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m.clip) - rank(b.m.clip) || a.i - b.i).map((x) => x.m);
  return { title, crime: raw.crime === true || (raw.crime !== false && !/^no crime/i.test(title)), summary, place: capital(text(raw.place, 200)), person, clips, moments: ordered };
}
