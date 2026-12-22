import assert from "node:assert/strict";
import { test } from "node:test";
import { namesIn, sightingsOf, timelineOf, withTimelines } from "./timeline.ts";
import { CLIP, minuteAfter, secondOf, trackEnd, type Track } from "./track.ts";
import type { Incident } from "./types.ts";

const at = { lng: 72.9, lat: 19.08 };
const event = (minute: number, title: string, camera?: string) => ({ minute, title, detail: `${title} it was.`, street: "Station Road", at, camera });
const track = { points: [[72.9, 19.08, 0], [72.9, 19.08, 20]], live: [], events: [event(0, "Bag taken"), event(4, "Seen on foot", "CAM-007"), event(20, "Lost")], look: undefined } as unknown as Track;
const incident = { ...at, id: "1", caseNumber: "SAMPLE-0001", offence: "Theft", date: "2026-07-01", time: "23:50", street: "Station Road", area: "Vidyavihar", detected: false } as unknown as Incident & typeof at;

async function* words(...parts: string[]) { yield* parts; }
const all = async (from: AsyncIterable<string>) => { let s = ""; for await (const t of from) s += t; return s; };

test("a timeline tells each step with its own clock time and camera", () => {
  const text = timelineOf(incident, track);
  assert.match(text, /23:50 Bag taken/);
  assert.match(text, /23:54 Seen on foot.*CAM-007/);
  assert.match(text, /00:10.* Lost/);
  assert.match(sightingsOf("CAM-007", [{ incident, track }]), /1 sightings[^]*SAMPLE-0001/);
});

test("names are found once, whatever their case", () => {
  assert.deepEqual(namesIn("sample-0001 and SAMPLE-0001 by osm-014"), ["SAMPLE-0001", "OSM-014"]);
});

test("a request for timelines is answered with them and never shown", async () => {
  const asked: string[] = [];
  const ask = (t: string) => { asked.push(t); return t ? words("It began", " at 23:50.") : words("TIME", "LINE: SAMPLE-0001"); };
  assert.equal(await all(withTimelines(ask, [], (name) => `about ${name}`)), "It began at 23:50.");
  assert.deepEqual(asked, ["", "about SAMPLE-0001"]);
});

test("an ordinary answer passes straight through, and a second request is refused", async () => {
  assert.equal(await all(withTimelines(() => words("T", "here are 3."), [], () => null)), "There are 3.");
  assert.equal(await all(withTimelines(() => words("T"), [], () => null)), "T");
  await assert.rejects(all(withTimelines(() => words("TIMELINE: SAMPLE-0001"), [], () => null)), /Ask about fewer/);
});

test("each step of a replay lasts one clip, however long it took", () => {
  assert.equal(minuteAfter(track, 0, CLIP / 2), 2);
  assert.equal(minuteAfter(track, 0, CLIP), 4);
  assert.equal(secondOf(track, 12), CLIP / 2);
  assert.equal(minuteAfter(track, 4, CLIP / 2), 12);
  assert.equal(minuteAfter(track, 0, 1000), trackEnd(track));
});
