import { readFile } from "node:fs/promises";
import path from "node:path";
import { RULES, countFor, promptFor, readMessages, recordsText } from "@/lib/chat";
import { askClaude } from "@/lib/claude";
import { KEY_HEADER, looksLikeKey } from "@/lib/api-key";
import { fromOwnPage, onThisComputer } from "@/lib/engine";
import { Locator, type LngLat } from "@/lib/geo";
import { loadDataset } from "@/lib/source";
import { namesIn, sightingsOf, timelineOf, withTimelines } from "@/lib/timeline";
import { StreetNetwork, simulateTrack, type Track } from "@/lib/track";
import type { Incident } from "@/lib/types";

async function load() {
  const read = async (name: string) => JSON.parse(await readFile(path.join(process.cwd(), "public", "geo", name), "utf8"));
  const [data, streets, stations, cameras, { roads, landmarks }] = await Promise.all([loadDataset(), read("streets.json"), read("stations.json"), read("cameras.json"), read("vidyavihar.json")]);
  const locator = new Locator(streets);
  const incidents = data.incidents.map((r): Incident => ({ ...r, ...(r.lat !== null && r.lng !== null ? locator.locate({ lat: r.lat, lng: r.lng }) : { street: "", stretch: null, area: "", ward: "" }) }));
  // The same movements the map draws.
  const around = { network: new StreetNetwork(roads), locator, stations, cameras, landmarks };
  const tracks = new Map<string, Track | null>();
  const located = incidents.filter((i): i is Incident & LngLat => i.lat !== null && i.lng !== null);
  const trackOf = (i: Incident & LngLat) => { let t = tracks.get(i.id); if (t === undefined) { t = i.track ?? simulateTrack(i, around); tracks.set(i.id, t); } return t; };
  const ids = new Set((cameras as { id: string }[]).map((c) => c.id));
  const about = (name: string): string | null => {
    if (ids.has(name)) return sightingsOf(name, located.flatMap((incident) => { const track = trackOf(incident); return track ? [{ incident, track }] : []; }));
    const incident = located.find((i) => i.caseNumber.toUpperCase() === name);
    const track = incident && trackOf(incident);
    return track ? timelineOf(incident, track) : null;
  };
  return { ...data, incidents, about, text: recordsText(incidents, data.through, data.days) };
}
let loaded: ReturnType<typeof load> | undefined;

/** One JSON object a line: {text} as the answer arrives, or {error}. */
export async function POST(request: Request) {
  const refuse = (error: string, status: number) => Response.json({ error }, { status });
  // Without a key it runs a program on this computer and uses its owner's Claude plan, so only this computer may ask.
  // With the visitor's own key it uses their account, so the shared site may ask too.
  const key = request.headers.get(KEY_HEADER)?.trim() ?? "";
  if (key && !looksLikeKey(key)) return refuse("That does not look like an Anthropic API key. Keys start with sk-ant-.", 400);
  const host = request.headers.get("host"), origin = request.headers.get("origin");
  if (!onThisComputer("POST", host, origin) && !(key && fromOwnPage("POST", host, origin))) {
    return refuse(key ? "Only available on this site." : "To use chat here, add your own Anthropic API key under API key in the side panel.", 403);
  }
  const body = await request.text();
  if (body.length > 1_000_000) return refuse("This chat is too long. Start a new one.", 413);
  let messages;
  try { messages = readMessages(JSON.parse(body)); } catch { messages = null; }
  if (!messages) return refuse("That message could not be read.", 400);

  let data;
  try { data = await (loaded ??= load()); } catch (e) { loaded = undefined; console.error("Chat could not load the records:", e); return refuse("The records could not be loaded.", 502); }
  // The records are sent to Anthropic. That is fine for made-up ones, and a decision for the department for real ones.
  if (!data.simulated) return refuse("Chat is off for real records, because it would send them to Anthropic.", 403);

  const stop = new AbortController();
  request.signal.addEventListener("abort", () => stop.abort());
  const { text: records, about } = data;
  const last = messages.at(-1)!;
  const exact = countFor(last.text, data.incidents, data.through, data.days);
  // Those named last matter most.
  const given = [...new Set([...namesIn(last.text), ...(last.open ? [last.open.toUpperCase()] : []), ...messages.slice(0, -1).reverse().flatMap((m) => namesIn(m.text)).slice(0, 6)])];
  const ask = (timelines: string) => askClaude(RULES, promptFor(messages, records, exact, timelines), stop.signal, key || undefined);
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    async start(controller) {
      const send = (part: object) => { if (!stop.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(part)}\n`)); };
      try {
        for await (const text of withTimelines(ask, given, about)) send({ text });
      } catch (e) {
        if (!stop.signal.aborted) { console.error("Chat:", e); send({ error: e instanceof Error && e.name !== "AbortError" ? e.message : "Claude took too long to answer." }); }
      }
      if (!stop.signal.aborted) controller.close();
    },
    cancel() { stop.abort(); },
  }), { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}
