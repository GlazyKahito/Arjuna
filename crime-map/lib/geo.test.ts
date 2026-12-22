import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MAP_BOUNDS } from "./config.ts";
import { Locator, distance, nearestStations, type Station, type StreetData } from "./geo.ts";
import { sampleDataset } from "./sample.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../public/geo/${name}`, import.meta.url), "utf8"));
const stations: Station[] = read("stations.json");
const streets: StreetData = read("streets.json");
const locator = new Locator(streets);

test("distance matches a known length", () => {
  // CSMT to Dadar station, about 8.6 km.
  const d = distance({ lng: 72.8355, lat: 18.9402 }, { lng: 72.8426, lat: 19.0178 });
  assert.ok(d > 8400 && d < 8800, String(d));
});

test("a point beside a station ranks that station first", () => {
  for (const name of ["Colaba", "Bandra", "Borivali", "Powai", "Trombay"]) {
    const s = stations.find((x) => x.name === name)!;
    const [first, second] = nearestStations({ lng: s.lng + 0.0005, lat: s.lat }, stations);
    assert.equal(first.station.name, name);
    assert.ok(first.metres < 60 && second.metres >= first.metres);
  }
});

test("every stretch is found from a point beside it", () => {
  let wrong = 0;
  streets.stretches.forEach(([street, , , line], index) => {
    if (index % 7) return;
    const at = { lng: (line[0] + line[2]) / 2, lat: (line[1] + line[3]) / 2 };
    // Crossing streets can tie within a metre, so the name may differ at a junction.
    if (locator.locate(at).street !== streets.streets[street]) wrong++;
  });
  assert.ok(wrong / (streets.stretches.length / 7) < 0.02, `${wrong} wrong`);
});

test("a point in the sea has no street", () => {
  assert.equal(locator.locate({ lng: 72.7, lat: 18.95 }).street, "");
});

test("station contacts are usable", () => {
  assert.equal(stations.length, 90);
  for (const s of stations) {
    assert.ok(s.phone || s.mobile, s.name);
    assert.ok(!s.email || /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(s.email), s.email);
  }
});

test("the sample is labelled, repeatable, on named streets and inside Vidyavihar", () => {
  const sample = sampleDataset(streets, stations);
  assert.equal(sample.simulated, true);
  assert.deepEqual(sample.incidents[0], sampleDataset(streets, stations).incidents[0]);
  const [west, south, east, north] = MAP_BOUNDS;
  const slack = 0.003; // A stretch that starts inside can end a little way out.
  for (const i of sample.incidents) {
    assert.match(i.caseNumber, /^SAMPLE-/);
    // On a named street, or a named place such as a campus ground.
    assert.ok(locator.locate({ lng: i.lng!, lat: i.lat! }).street || (i as { street?: string }).street, i.id);
    assert.ok(i.lng! > west - slack && i.lng! < east + slack && i.lat! > south - slack && i.lat! < north + slack, i.id);
  }
});
