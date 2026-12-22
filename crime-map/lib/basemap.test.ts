import assert from "node:assert/strict";
import test from "node:test";
import { greyOf } from "./basemap.ts";

test("every way of writing a colour becomes a grey, and other text is left alone", () => {
  assert.equal(greyOf("#ff0000"), "rgb(54,54,54)");
  assert.equal(greyOf("#fff"), "rgb(255,255,255)");
  assert.equal(greyOf("rgba(0, 255, 0, 0.5)"), "rgba(182,182,182,0.5)");
  assert.equal(greyOf("hsl(47, 13%, 86%)"), "hsl(47, 0%, 86%)");
  assert.equal(greyOf("hsla(196, 71%, 53%, 0.4)"), "hsla(196, 0%, 53%, 0.4)");
  assert.equal(greyOf("interpolate"), "interpolate");
});
