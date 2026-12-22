import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Camera } from "./cameras.ts";
import { MAP_BOUNDS } from "./config.ts";
import { Locator, distance, type LngLat, type Station, type StreetData } from "./geo.ts";
import { sampleDataset } from "./sample.ts";
import { StreetNetwork, liveAt, simulateTrack, trackAt, trackEnd, type Landmark } from "./track.ts";
import type { Incident } from "./types.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../public/geo/${name}`, import.meta.url), "utf8"));
const streets: StreetData = read("streets.json");
const stations: Station[] = read("stations.json");
const cameras: Camera[] = read("cameras.json");
const { roads, landmarks }: { roads: number[][]; landmarks: Landmark[] } = read("vidyavihar.json");
const locator = new Locator(streets);
const around = { network: new StreetNetwork(roads), locator, stations, cameras, landmarks };
const incidents = sampleDataset(streets, stations).incidents.map((r) => ({ ...r, ...locator.locate(r as LngLat) }) as Incident & LngLat);
const tracks = incidents.map((i) => ({ i, track: simulateTrack(i, around) }));

test("placeholder cameras are inside Vidyavihar and spread out", () => {
  const [west, south, east, north] = MAP_BOUNDS;
  const made = cameras.filter((c) => !c.osm);
  assert.ok(made.length > 40);
  made.forEach((c, n) => {
    assert.ok(c.lng >= west && c.lng <= east && c.lat >= south && c.lat <= north, c.id);
    assert.ok(made.slice(n + 1).every((o) => distance(c, o) > 200), c.id);
  });
});

test("real cameras come from OpenStreetMap and no placeholder stands beside one", () => {
  const real = cameras.filter((c) => c.osm);
  assert.ok(real.length > 100);
  for (const r of real) {
    assert.match(r.osm!, /^(node|way|relation)\/\d+$/);
    assert.equal(r.online, undefined, "nobody publishes whether a real camera is working");
    assert.ok(cameras.every((c) => c.osm || distance(c, r) > 100), r.id);
  }
  assert.equal(new Set(cameras.map((c) => c.id)).size, cameras.length);
});

test("every track starts at the crime and runs forward in time", () => {
  for (const { i, track } of tracks) {
    assert.deepEqual(track.points[0], [i.lng, i.lat, 0]);
    assert.ok(track.points.every((p, n) => !n || p[2] >= track.points[n - 1][2]), i.id);
    assert.ok(track.events.every((e, n) => !n || e.minute >= track.events[n - 1].minute), i.id);
    assert.ok(track.events.every((e) => e.street), i.id);
  }
});

test("almost every suspect gets away from the scene", () => {
  const stuck = tracks.filter(({ i, track }) => distance(i, trackAt(track, trackEnd(track)).at) < 200);
  assert.ok(stuck.length / tracks.length < 0.05, `${stuck.length} of ${tracks.length}`);
});

test("every step has an image, from the camera that saw it, with the same clothes until they change", () => {
  for (const { i, track } of tracks) {
    let changed = false;
    for (const e of track.events) {
      assert.ok(e.still, i.id);
      if (e.camera) assert.equal(e.still.source, e.camera);
      if (e.title === "Changes clothes") changed = true;
      assert.equal(e.still.changed, changed, i.id);
    }
    assert.equal(track.look!.changes, changed);
    assert.notEqual(track.look!.shirt, track.look!.changed);
  }
});

test("only a suspect still at large has a live position", () => {
  for (const { i, track } of tracks) {
    assert.equal(liveAt(track, 30) === null, i.detected, i.id);
    if (!track.events.at(-1)!.title.startsWith("Camera ")) assert.equal(track.events.at(-1)!.title, i.detected ? "Suspect detained" : "Last confirmed sighting");
  }
});

test("a camera sighting happens only on a camera that is outdoors and not offline", () => {
  let sightings = 0;
  for (const { track } of tracks) for (const [n, e] of track.events.entries()) {
    // The staged case is seen by its own campus cameras from the start, the attack included.
    if (!e.camera || e.camera.startsWith("SVU-")) continue;
    assert.ok(track.events.slice(0, n).some((x) => x.title.startsWith("Leaves by") || x.title === "Leaves on foot"), "seen before leaving");
    sightings++;
    const camera = cameras.find((c) => c.id === e.camera)!;
    assert.ok(camera.online !== false && !camera.indoor);
  }
  assert.ok(sightings > tracks.length, String(sightings));
});

test("the trail grows from the scene to the end", () => {
  const { track } = tracks[0];
  const start = trackAt(track, 0), end = trackAt(track, trackEnd(track));
  assert.ok(start.done.length < end.done.length);
  assert.deepEqual([end.at.lng, end.at.lat], track.points.at(-1)!.slice(0, 2));
});
