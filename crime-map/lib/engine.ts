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
/** people, vehicles: how many it sees right now. */
export type EngineCamera = { id: string; lat: number; lon: number; offline: boolean; failing: boolean; fps: number | null; people?: number; vehicles?: number };
export type EngineState = {
  t: number; session: string;
  /** null until clips are uploaded. names: what the uploader called each camera. offences: case -> what the operator says they did. */
  film: { playing: boolean; done: boolean; length: number; names: Record<string, string>; offences: Record<string, string> } | null;
  cameras: EngineCamera[]; cases: Case[]; alerts: EngineAlert[];
  faults: { part: string; error: string; count: number }[];
  /** The look through the uploaded clips for the person described. null before any. */
  analysis?: Analysis | null;
};

/** One camera that saw the suspect. from, to: seconds into that clip. sure: the re-identification model's estimate that it
 * is the same person; by: whether this sighting was picked by the description or matched to it by appearance. */
export type ReportSighting = { camera: string; cam: string; track: number; from: number; to: number; sure: number; by: "description" | "scene" | "appearance"; way: string; photo: string | null; still: string | null; /** The clip, to play in the page. */ video?: string | null };
export type Report = {
  offence: string; description: string; people: number; cameras: string[];
  /** scores: per camera name, 0 to 1, from the UCF-Crime model. flagged: the clip it rates highest, if any is 0.1 or more. */
  crime: { available: boolean; scores: Record<string, number | null>; flagged: string | null };
  /** picked: by the description, or as the person on the clip the crime model flagged ("scene"). fit: SigLIP's estimate that
   * the words describe them, null without a description. wears: colours read from the pictures. bag: one seen on or beside them. */
  suspect: { picked: "description" | "scene"; fit: number | null; wears: { top?: string; bottoms?: string }; bag: boolean; sightings: ReportSighting[]; not_seen: string[]; on_flagged: boolean | null } | null;
  others: { camera: string; fit: number | null; photo: string }[];
};
export type Analysis = { status: "running" | "done" | "failed"; step: string; share: number; report: Report | null; error: string | null };
export const DESCRIPTION_MAX = 300;

const ID = "[\\w-]+";
const ALLOWED: Record<string, RegExp> = {
  GET: new RegExp(`^(state|view/${ID}|crop/${ID}/\\d+|analysis/(photo|still)/${ID}/\\d+)$`),
  POST: new RegExp(`^(mark/${ID}|cases/\\d+/(judge|close|offence)|alerts/\\d+|errors/acknowledge|film/(play|pause|restart|use)|clips/[1-4])$`),
};

/** Only what the demo page needs is passed on. */
export const allowed = (method: string, path: string[]) => Boolean(ALLOWED[method]?.test(path.join("/")));

/** A whole video file goes to this address as the request body, not to the engine's 10 000 character limit. */
export const isUpload = (path: string[]) => /^clips\/[1-4]$/.test(path.join("/"));

/** Video files the engine takes, and how many cameras at most. */
export const CLIP_KINDS = ["mp4", "mov", "m4v", "avi", "mkv", "webm"];
export const MAX_CLIPS = 4;
export const kindOf = (fileName: string) => fileName.split(".").pop()?.toLowerCase() ?? "";

/** Quick choices for what somebody did, for a staged demo. Anything else can be typed. */
export const OFFENCES = ["Phone snatching", "Chain snatching", "Bag theft", "Pickpocketing", "Assault", "Vandalism"];

/** Seconds between one clip and the next, when they were filmed one after another: just enough to see the change. */
export const CLIP_GAP_S = 3;

/**
 * When each clip starts, for clips filmed one after another with one phone: each begins once the one before it has
 * ended. Left all at 0, the tracker would see somebody turn up at the next camera before they had left the first, and
 * never link the two. How long the walk really took does not matter: the engine does not expect any particular time.
 */
export const backToBack = (seconds: number[], gap = CLIP_GAP_S) =>
  seconds.map((_, i) => seconds.slice(0, i).reduce((sum, s) => sum + s + gap, 0));

/** "2:05", or "" when not known yet. */
export const clipLength = (seconds: number | null) => (seconds === null || !Number.isFinite(seconds) ? "" : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`);

/**
 * The engine has no login, so it must only answer to someone at this computer, on this site's own page.
 * Other pages open in the same browser must not be able to press its buttons.
 */
export function fromOwnPage(method: string, host: string | null, origin: string | null): boolean {
  if (onThisComputer(method, host, origin)) return true;
  // Shared online: PUBLIC_HOSTS lists the site's own addresses, or endings such as ".trycloudflare.com".
  // The site then asks for SITE_PASSWORD (proxy.ts) before anything reaches here.
  if (!host || !process.env.SITE_PASSWORD || !publicHost(host)) return false;
  return method === "GET" || origin === `https://${host}`;
}

/** Only someone at this computer: the chat runs on the owner's own Claude login. */
export function onThisComputer(method: string, host: string | null, origin: string | null): boolean {
  if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false;
  return method === "GET" || origin === `http://${host}`;
}

function publicHost(host: string): boolean {
  const name = host.toLowerCase();
  return (process.env.PUBLIC_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean)
    .some((h) => (h.startsWith(".") ? name.endsWith(h) && name.length > h.length : name === h));
}

/** Words, not a percentage: the engine's own estimates have been too confident on film. */
export const sureness = (p: number) => (p >= 0.9 ? "Strong match" : p >= 0.5 ? "Likely" : "Possible");

export const filmClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
