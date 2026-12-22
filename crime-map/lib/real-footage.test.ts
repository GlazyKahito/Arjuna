import { test } from "node:test";
import assert from "node:assert/strict";
import { clipSecond, onPicture, planFor, posterOf, type Footage, type Want } from "./real-footage.ts";
import { BEATS, clipFor } from "./clip-beats.ts";

const footage: Footage = {
  credits: {},
  clips: {
    G436: { source: "meva", kind: "street", seconds: 85 },
    "ucf-burglary018": { source: "ucf", kind: "Burglary", seconds: 16.5, crime: [3, 14] },
    "ucf-stealing062": { source: "ucf", kind: "Stealing", seconds: 43, crime: [3, 26] },
    "ucf-shoplifting017": { source: "ucf", kind: "Shoplifting", seconds: 6.23, crime: [3, 5] },
    "ucf-arrest001": { source: "ucf", kind: "Arrest", seconds: 38, crime: [3, 13] },
  },
};
const want = (offence: string | null, part: Want["part"], key = "SAMPLE-0283"): Want => ({ key, offence, part });

test("a case plays a checked real video of its kind of crime, or none", () => {
  assert.equal(planFor(want("Theft", { scene: 0, of: 3 }), null), null, "no videos made here: no footage, nothing drawn");
  const clip = clipFor("Theft", "SAMPLE-0282");
  assert.ok(clip && ["Stealing", "Shoplifting"].includes(BEATS[clip].kind));
  assert.equal(planFor(want("Murder", { scene: 0, of: 3 }), footage), null, "killings are never shown");
  assert.equal(planFor(want("Extortion", { scene: 0, of: 2 }), footage), null);
  assert.equal(planFor(want("Robbery", { scene: 0, of: 3 }), footage), null, "no checked robbery clip yet");
  assert.equal(planFor(want("House-breaking", { detained: true }), footage)?.clip, "ucf-arrest001");
  for (const bad of ["ucf-fighting018", "ucf-shoplifting028", "ucf-stealing019", "ucf-shoplifting031"]) assert.equal(BEATS[bad], undefined);
});

test("cases numbered one after another play different clips", () => {
  const ids = ["SAMPLE-0278", "SAMPLE-0279", "SAMPLE-0281", "SAMPLE-0282"];
  assert.equal(new Set(ids.map((id) => clipFor("Theft", id))).size, ids.length);
  assert.notEqual(clipFor("House-breaking", "SAMPLE-0280"), clipFor("House-breaking", "SAMPLE-0283"));
});

test("each step at the scene plays the moment its words describe", () => {
  const key = Object.keys(footage.clips).map((c) => [c, ["SAMPLE-0278", "SAMPLE-0279", "SAMPLE-0281", "SAMPLE-0282"].find((id) => clipFor("Theft", id) === c)]).find(([, id]) => id);
  assert.ok(key, "one of the sample thefts plays a clip in this footage");
  const [clip, id] = key as [string, string];
  const steps = BEATS[clip].steps.map((_, scene) => planFor(want("Theft", { scene, of: 3 }, id), footage)!);
  assert.deepEqual(steps.map((p) => [p.clip, p.from]), BEATS[clip].steps.map(([from]) => [clip, from]));
  assert.ok(steps.every((p) => p.to > p.from && p.to <= footage.clips[clip].seconds));
  assert.equal(clipSecond(steps[1], 1), steps[1].from + 1);
  assert.equal(clipSecond(steps[1], 99), steps[1].to, "never past its moment");
  assert.match(posterOf(steps[0]), new RegExp(`^/footage/${clip}-00\\.jpg$`));
});

test("a camera loops real street footage, whatever the time", () => {
  const camera = planFor(want(null, { camera: "OSM-022" }, "camera:OSM-022"), footage)!;
  assert.equal(camera.clip, "G436");
  assert.ok(camera.loop);
  assert.equal(clipSecond(camera, 85 * 3 + 7), 7);
});

test("each picture says where it really comes from", () => {
  assert.match(onPicture(footage.clips["ucf-burglary018"]).join(" "), /Real CCTV of a burglary, UCF-Crime.*Not this incident/);
  assert.match(onPicture(footage.clips.G436).join(" "), /MEVA.*blurred.*Not this camera/);
});
