import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { lookAtStills } from "@/lib/claude";
import { RULES, SHEETS, parseStory, promptFor, type Still } from "@/lib/describe";
import { onThisComputer } from "@/lib/engine";

type Body = { clips: { name: string; seconds: number; stills: { second: number; to: number; jpeg: string }[] }[] };

const MAX_CLIPS = 4, MAX_BYTES = 900_000;
const refuse = (message: string, status: number) => Response.json({ error: message }, { status });

/** Contact sheets from uploaded clips in, what happened out. Claude reads the sheets from a folder of their own, then it goes. */
export async function POST(request: Request) {
  if (!onThisComputer("POST", request.headers.get("host"), request.headers.get("origin"))) return refuse("Only available on this computer.", 403);
  let body: Body;
  try { body = await request.json(); } catch { return refuse("The clips could not be read.", 400); }
  const clips = Array.isArray(body?.clips) ? body.clips.slice(0, MAX_CLIPS) : [];
  if (!clips.length) return refuse("No clips.", 400);

  const folder = await mkdtemp(path.join(tmpdir(), "crime-clips-"));
  try {
    const stills: Still[] = [];
    for (const [k, clip] of clips.entries()) {
      for (const [n, s] of (clip.stills ?? []).slice(0, SHEETS).entries()) {
        const data = typeof s.jpeg === "string" ? s.jpeg.replace(/^data:image\/jpeg;base64,/, "") : "";
        const bytes = Buffer.from(data, "base64");
        if (!bytes.length || bytes.length > MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) continue; // JPEG only
        const file = `clip${k + 1}-${n + 1}.jpg`;
        await writeFile(path.join(folder, file), bytes);
        stills.push({ clip: k, second: Number(s.second) || 0, to: Number(s.to) || 0, file });
      }
    }
    if (!stills.length) return refuse("No pictures could be taken from these clips. Try .mp4 files.", 422);
    const named = clips.map((c, i) => ({ name: String(c.name ?? "").slice(0, 40) || `Clip ${i + 1}`, seconds: Math.max(0.5, Number(c.seconds) || 1) }));
    const answer = await lookAtStills(RULES, promptFor(named, stills), folder, request.signal);
    const story = parseStory(answer, named.map((c) => c.seconds));
    return story ? Response.json(story) : refuse("Claude's answer could not be read. Try again.", 502);
  } catch (e) {
    return refuse(e instanceof Error ? e.message : "The clips could not be looked at.", 502);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
