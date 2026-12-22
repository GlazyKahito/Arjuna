/**
 * What Claude makes of a set of clips, from a few stills of each: what happened, who did it, how they looked, and which
 * moment of which clip shows each part, in the order it happened.
 */

/** A still sent to Claude: which clip, the second it is from, and its file name in the folder Claude reads. */
export type Still = { clip: number; second: number; file: string };

export type Moment = { clip: number; from: number; to: number; title: string; text: string };
export type ClipStory = {
  /** A short name for what happened, such as "Robbery with a stabbing". */
  title: string;
  summary: string;
  /** How the main person looked: label and words, only what the stills show. */
  person: [label: string, value: string][];
  /** One per clip that shows something, in the order it happened. */
  moments: Moment[];
};

export const RULES = `You look at stills from CCTV or phone clips for a police dashboard and say plainly what happened.
Use only what the stills show. Never guess a name, age in years, religion, caste or ethnicity. Describe clothes, hair,
build and what people carry. If nothing that looks like a crime happens, say so plainly. Answer with JSON only.`;

/** The request: the clips, their lengths, and the stills to read, by file name. */
export function promptFor(clips: { name: string; seconds: number }[], stills: Still[]): string {
  const lines = clips.map((c, i) => {
    const own = stills.filter((s) => s.clip === i).map((s) => `${s.file} (${s.second.toFixed(1)} s)`).join(", ");
    return `Clip ${i + 1}, "${c.name}", ${c.seconds.toFixed(1)} seconds long. Stills: ${own}`;
  });
  return `Read every still with the Read tool, then answer.

${lines.join("\n")}

The clips may come from different cameras and were added in any order. Work out the order things happened in.
Answer with this JSON and nothing else:
{
  "title": "short name for what happened, such as Robbery with a stabbing, or No crime seen",
  "summary": "two sentences: what happened, and where the person went",
  "person": [["Who", "e.g. young man, slim build"], ["Hair", "..."], ["Top", "..."], ["Trousers", "..."], ["Shoes", "..."], ["Carrying", "..."]],
  "moments": [{"clip": 1, "from": 2.0, "to": 9.5, "title": "short title", "text": "one sentence of what this clip shows"}]
}
"moments" has one entry for each clip that shows something, in the order it happened; "clip" is the clip number above,
and "from" and "to" are the seconds of that clip where it happens. Leave out person rows the stills do not show.`;
}

const text = (v: unknown, most = 400) => (typeof v === "string" ? v.trim().slice(0, most) : "");

/** Claude's answer as a story, or null when it is not one. Seconds are kept inside each clip. */
export function parseStory(answer: string, seconds: number[]): ClipStory | null {
  const start = answer.indexOf("{"), end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(answer.slice(start, end + 1)); } catch { return null; }
  const title = text(raw.title, 80), summary = text(raw.summary, 600);
  if (!title || !summary) return null;
  const person = (Array.isArray(raw.person) ? raw.person : [])
    .filter((p): p is [unknown, unknown] => Array.isArray(p) && p.length >= 2)
    .map(([k, v]) => [text(k, 30), text(v, 160)] as [string, string])
    .filter(([k, v]) => k && v)
    .slice(0, 8);
  const seen = new Set<number>();
  const moments = (Array.isArray(raw.moments) ? raw.moments : []).flatMap((m): Moment[] => {
    if (!m || typeof m !== "object") return [];
    const { clip, from, to, title: t, text: words } = m as Record<string, unknown>;
    const k = Number(clip) - 1;
    if (!Number.isInteger(k) || k < 0 || k >= seconds.length || seen.has(k)) return [];
    seen.add(k);
    const length = seconds[k];
    const a = Math.min(Math.max(0, Number(from) || 0), Math.max(0, length - 0.5));
    const b = Math.min(length, Math.max(a + 0.5, Number(to) || length));
    return [{ clip: k, from: a, to: b, title: text(t, 80) || `Clip ${k + 1}`, text: text(words) }];
  });
  // A clip Claude left out still gets shown, after the rest.
  seconds.forEach((length, k) => { if (!seen.has(k)) moments.push({ clip: k, from: 0, to: length, title: `Clip ${k + 1}`, text: "" }); });
  return { title, summary, person, moments };
}

/** Seconds to take stills at: spread over the clip, away from the very ends. */
export function stillSeconds(length: number, count = 6): number[] {
  const s = Number.isFinite(length) && length > 0 ? length : 1;
  return Array.from({ length: count }, (_, i) => Math.round(((s * (i + 0.5)) / count) * 10) / 10);
}
