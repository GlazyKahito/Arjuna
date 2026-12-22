import assert from "node:assert/strict";
import test from "node:test";
import { allowed, backToBack, CLIP_GAP_S, CLIP_KINDS, clipLength, filmClock, fromOwnPage, isUpload, kindOf, sureness } from "./engine.ts";

test("only the addresses the demo page needs are passed on", () => {
  for (const p of ["state", "view/G436", "crop/G341/73"]) assert.ok(allowed("GET", p.split("/")), p);
  for (const p of ["mark/G436", "cases/1/judge", "cases/1/close", "cases/2/offence", "alerts/3", "film/restart", "errors/acknowledge"]) assert.ok(allowed("POST", p.split("/")), p);
  for (const p of ["", "docs", "openapi.json", "static/x", "mark/G436", "view/..", "view/a/../../state"]) assert.ok(!allowed("GET", p.split("/")), p);
  assert.ok(!allowed("DELETE", ["state"]));
  assert.ok(!allowed("POST", ["view", "x/../../mark/G436"]));
});

test("clips of your own: up to four, each sent whole", () => {
  for (const p of ["clips/1", "clips/4", "film/use"]) assert.ok(allowed("POST", p.split("/")) && !allowed("GET", p.split("/")), p);
  for (const p of ["clips/0", "clips/5", "clips/1/x", "clips", "clips/..", "film/sample"]) assert.ok(!allowed("POST", p.split("/")), p);
  assert.ok(isUpload(["clips", "2"]) && !isUpload(["film", "use"]) && !isUpload(["clips", "9"]));
  assert.equal(kindOf("IMG_0042.MOV"), "mov");
  assert.ok(!CLIP_KINDS.includes(kindOf("notes.txt")));
});

test("clips filmed one after another follow each other, a moment apart", () => {
  assert.deepEqual(backToBack([5, 30, 12], 10), [0, 15, 55]);
  assert.deepEqual(backToBack([8]), [0]);
  assert.deepEqual(backToBack([5, 30]), [0, 5 + CLIP_GAP_S]);
  assert.equal(clipLength(125.2), "2:05");
  assert.equal(clipLength(null), "");
});

test("only this computer and this site's own page may use the engine", () => {
  assert.ok(fromOwnPage("GET", "localhost:3000", null));
  assert.ok(fromOwnPage("POST", "localhost:3000", "http://localhost:3000"));
  assert.ok(!fromOwnPage("GET", "192.168.1.5:3000", null));
  assert.ok(!fromOwnPage("GET", "localhost.evil.example", null));
  assert.ok(!fromOwnPage("GET", null, null));
  assert.ok(!fromOwnPage("POST", "localhost:3000", "http://evil.example"));
  assert.ok(!fromOwnPage("POST", "localhost:3000", null));
});

test("Next camera is gone: its engine routes are refused", () => {
  for (const [m, p] of [["GET", "next"], ["POST", "next/learn"], ["POST", "witness"]] as const) assert.ok(!allowed(m, p.split("/")), p);
});

test("words and clock", () => {
  assert.deepEqual([0.95, 0.6, 0.4].map(sureness), ["Strong match", "Likely", "Possible"]);
  assert.equal(filmClock(65.4), "1:05");
});
