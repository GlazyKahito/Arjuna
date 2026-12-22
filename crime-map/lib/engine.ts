/** What the Guardrails engine reports, and which of its addresses the dashboard may use. */

export type Sighting = { cam: string; track: number; first: number; last: number; p: number; type: string | null; model: string | null };
export type Case = {
  id: number; kind: "person" | "vehicle"; reason: string; status: string;
  where: { t: number; lat: number; lon: number; sd: number } | null;
  /** Cameras where they are expected next. */
  watch: Record<string, number[]>;
  trail: Sighting[];
  maybe: Sighting[];
};
export type EngineAlert = { id: number; rule: string; cam: string; track: number; t: number; reason: string };
export type EngineCamera = { id: string; lat: number; lon: number; offline: boolean; failing: boolean; fps: number | null };
export type EngineState = {
  t: number; session: string;
  film?: { playing: boolean; done: boolean; length: number };
  cameras: EngineCamera[]; cases: Case[]; alerts: EngineAlert[];
  faults: { part: string; error: string; count: number }[];
};

const ID = "[\\w-]+";
const ALLOWED: Record<string, RegExp> = {
  GET: new RegExp(`^(state|next|view/${ID}|crop/${ID}/\\d+)$`),
  POST: new RegExp(`^(mark/${ID}|cases/\\d+/(judge|close)|alerts/\\d+|errors/acknowledge|film/(play|pause|restart)|next/learn|witness)$`),
};

/** Only what the demo page needs is passed on. */
export const allowed = (method: string, path: string[]) => Boolean(ALLOWED[method]?.test(path.join("/")));

/**
 * The engine has no login, so it must only answer to someone at this computer, on this site's own page.
 * Other pages open in the same browser must not be able to press its buttons.
 */
export function fromOwnPage(method: string, host: string | null, origin: string | null): boolean {
  if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false;
  return method === "GET" || origin === `http://${host}`;
}

/** How somebody gets about, as the engine's predictor calls it. */
export const MODES = [["walk", "On foot"], ["bicycle", "Bicycle"], ["vehicle", "Motorcycle or car"]] as const;
export type Mode = (typeof MODES)[number][0];
export type NextCamera = { id: string; p: number; metres: number; from: number; to: number };
export type Prediction = {
  cameras: NextCamera[]; gone: number;
  /** Streets where they may be now: longitude, latitude, weight. */
  area: [number, number, number][];
  trail: [number, number][][];
  /** Metres a second between the last two sightings, whether that is a speed this mode can have, and what is used. */
  measured: number | null; believed: boolean; speed: number; heading: number | null;
  /** Confirmed trips from this camera that were counted. Those in another direction count for less. */
  learned: number;
  /** Watch this many, from the top: they held the right camera about 9 times in 10 when tested. */
  watch: number;
};
/** left: compass degrees somebody saw them leave in. */
export type Seen = { cam: string; at: number; left?: number | null };
/** What the engine made of a witness's words. null: not said. */
export type Said = { mode: Mode | null; heading: number | null; towards: string | null; place: string | null; ago: number | null };

/** The trip as the engine learns it: from, to, seconds, direction. */
export const legsOf = (seen: Seen[]): [string, string, number, number | null][] =>
  seen.slice(1).map((s, i) => [seen[i].cam, s.cam, s.at - seen[i].at, seen[i].left ?? null]);

export const nextUrl = (seen: Seen[], waited: number, mode: Mode, heading: number | null) =>
  `next?${new URLSearchParams({ seen: seen.map((s) => `${s.cam}@${s.at}`).join(","), waited: String(waited), mode, ...(heading === null ? {} : { heading: String(heading) }) })}`;

/** When to look, counted from now. Both ends in seconds after the last sighting. */
export function lookFor(c: Pick<NextCamera, "from" | "to">, waited: number): string {
  const minutes = (s: number) => Math.max(0, Math.round((s - waited) / 60));
  const [a, b] = [minutes(c.from), minutes(c.to)];
  if (c.to <= waited) return "Should have passed already";
  return b === 0 ? "Any moment now" : a === 0 ? `Now, up to ${b} min` : a === b ? `In about ${a} min` : `In ${a} to ${b} min`;
}

/** Words, not a percentage: the engine's own estimates have been too confident on film. */
export const sureness = (p: number) => (p >= 0.9 ? "Strong match" : p >= 0.5 ? "Likely" : "Possible");

export const filmClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
