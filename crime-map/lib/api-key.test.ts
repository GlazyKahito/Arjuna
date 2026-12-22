import assert from "node:assert/strict";
import test from "node:test";
import { looksLikeKey, maskKey } from "./api-key.ts";

test("only Anthropic-shaped keys are taken, and a key is shown only by its ends", () => {
  const key = `sk-ant-api03-${"a1B2_-".repeat(15)}`;
  assert.ok(looksLikeKey(key));
  for (const bad of ["", "sk-ant-short", "sk-proj-0123456789012345678901234", `sk-ant-${"x".repeat(30)} `, `sk-ant-${"x".repeat(30)}\nX-Other: 1`, `sk-ant-${"é".repeat(30)}`]) {
    assert.equal(looksLikeKey(bad), false, JSON.stringify(bad));
  }
  assert.equal(maskKey(key), `sk-ant-…${key.slice(-4)}`);
  assert.ok(!maskKey(key).includes(key.slice(7, -4)));
});
