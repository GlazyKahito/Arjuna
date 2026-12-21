import assert from "node:assert/strict";
import { test } from "node:test";
import { densityIntensity } from "./density.ts";

const spot = (count: number) => Array.from({ length: count }, () => ({ lng: 72.85, lat: 19.05 }));

test("ten times the incidents at the densest spot gives a tenth of the intensity", () => {
  const ratio = densityIntensity(spot(10), 12, 22) / densityIntensity(spot(100), 12, 22);
  assert.ok(Math.abs(ratio - 10) < 1e-9);
});

test("a lone incident, or none, does not reach the darkest colour", () => {
  assert.equal(densityIntensity(spot(1), 12, 22), densityIntensity(spot(4), 12, 22));
  assert.ok(Number.isFinite(densityIntensity([], 12, 22)));
});

test("neighbouring incidents merge when zoomed out and separate when zoomed in", () => {
  const pair = [...spot(20), ...spot(20).map((p) => ({ ...p, lng: p.lng + 0.004 }))];
  assert.ok(densityIntensity(pair, 9, 7) < densityIntensity(pair, 16, 80));
});
