import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LONGEST, countFor, promptFor, readMessages, recordsText } from "./chat.ts";
import { grouped, parseChats, titleOf, type Chat } from "./chats.ts";
import { Locator } from "./geo.ts";
import { sampleDataset } from "./sample.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../public/geo/${name}`, import.meta.url), "utf8"));
const streets = read("streets.json");
const data = sampleDataset(streets, read("stations.json"));
const locator = new Locator(streets);
const incidents = data.incidents.map((r) => ({ ...r, ...locator.locate({ lat: r.lat!, lng: r.lng! }) }));
const count = (q: string) => countFor(q, incidents, data.through, data.days);

test("the model gets every record and the right total", () => {
  const text = recordsText(incidents, data.through, data.days);
  assert.equal(text.match(/^SAMPLE-/gm)?.length, incidents.length);
  assert.ok(text.includes(`Total: ${incidents.length} incidents`));
});
test("a question the rules understand is counted by code", () => {
  const night = incidents.filter((i) => i.offence === "Robbery" && (+i.time!.slice(0, 2) >= 21 || +i.time!.slice(0, 2) < 5)).length;
  assert.match(count("How many robberies at night?")!, new RegExp(`Count: ${night}\\.`));
});
test("a question with words the rules do not know is left to the model", () => {
  assert.equal(count("How many robberies involved elephants?"), null);
  assert.equal(count("thefts except on weekends"), null);
  assert.equal(count("and only at night"), null);
});
test("only well-formed chats are accepted, and long ones are cut", () => {
  const ask = { role: "user", text: "Hi" };
  assert.equal(readMessages(null), null);
  assert.equal(readMessages({ messages: [] }), null);
  assert.equal(readMessages({ messages: [{ role: "system", text: "x" }, ask] }), null);
  assert.equal(readMessages({ messages: [ask, { role: "assistant", text: "Hello" }] }), null);
  assert.equal(readMessages({ messages: [{ role: "user", text: "x".repeat(LONGEST + 1) }] }), null);
  assert.equal(readMessages({ messages: Array(50).fill(ask) })?.length, 20);
});
test("the prompt keeps the conversation and ends with the new question", () => {
  const p = promptFor([{ role: "user", text: "One" }, { role: "assistant", text: "Two" }, { role: "user", text: "Three" }], "R", null);
  assert.ok(p.includes("Operator: One\n\nYou: Two") && p.endsWith("Three"));
});
test("damaged saved chats are dropped, not shown", () => {
  assert.deepEqual(parseChats("{oops"), []);
  assert.deepEqual(parseChats(null), []);
  const good: Chat = { id: "a", title: "A", updated: 1, turns: [{ role: "user", text: "Hi" }] };
  assert.deepEqual(parseChats(JSON.stringify([good, { id: 3 }, null, { ...good, turns: [null] }])), [good]);
});
test("chats are listed by day, latest first, each once", () => {
  const now = new Date(2026, 11, 21, 12).getTime();
  const at = (id: string, hours: number): Chat => ({ id, title: id, updated: now - hours * 3_600_000, turns: [] });
  const g = grouped([at("old", 24 * 60), at("yesterday", 20), at("early", 5), at("now", 0), at("week", 24 * 4)], now);
  assert.deepEqual(g.map((x) => [x.label, x.chats.map((c) => c.id)]), [["Today", ["now", "early"]], ["Yesterday", ["yesterday"]], ["Previous 7 days", ["week"]], ["Older", ["old"]]]);
  assert.ok(titleOf("word ".repeat(40)).length <= 48);
});
