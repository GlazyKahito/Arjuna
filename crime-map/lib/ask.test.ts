import assert from "node:assert/strict";
import test from "node:test";
import { answer, busiestHours, crimeText, scopeText } from "./answer.ts";
import { readQuestion, type Vocabulary } from "./ask.ts";
import { FIRST, START, inHours, isFiltered, newest, passes } from "./filters.ts";
import type { Incident } from "./types.ts";

const words: Vocabulary = {
  offences: ["Theft", "Motor vehicle theft", "House-breaking", "Robbery", "Chain snatching", "Snatching", "Murder", "Attempt to murder", "Dacoity", "Extortion", "Rioting"],
  cases: ["SAMPLE-0283"],
  places: [
    { kind: "Landmark", name: "Rajawadi Hospital" }, { kind: "Landmark", name: "Somaiya Vidyavihar University" }, { kind: "Landmark", name: "Ghatkopar" }, { kind: "Landmark", name: "Vidyavihar" },
    { kind: "Police station", name: "Ghatkopar" }, { kind: "Police station", name: "Tilak Nagar" },
    { kind: "Neighbourhood", name: "Tilak Nagar" }, { kind: "Neighbourhood", name: "Ghatkopar West" },
    { kind: "Street", name: "Mahatma Gandhi Road, Kapol Wadi" }, { kind: "Street", name: "Mahatma Gandhi Road, Neelkanth Colony" }, { kind: "Street", name: "Road No. 4, Pestom Sagar Colony" },
  ],
};
const read = (q: string) => readQuestion(q, words);

test("a full question becomes filters and the kind of answer", () => {
  const r = read("Where did robberies happen at night in the last 30 days?");
  assert.deepEqual([r.show, r.by, r.view], ["where", "street", "streets"]);
  assert.deepEqual(r.part, { days: 30, offence: "Robbery", hours: [21, 5] });
  assert.deepEqual(r.unused, []);
});

test("offences are told apart", () => {
  const cases: [string, string][] = [["attempted murders", "Attempt to murder"], ["murders", "Murder"], ["bike thefts", "Motor vehicle theft"], ["motor vehicle theft", "Motor vehicle theft"], ["thefts", "Theft"], ["burglaries", "House-breaking"], ["house-breaking", "House-breaking"], ["chain snatching", "Chain snatching"], ["snatchings", "Snatching"]];
  for (const [q, offence] of cases) { const r = read(q); assert.equal(r.part.offence, offence, q); assert.deepEqual(r.unused, [], q); }
});

test("a crime with one wrong letter is still that crime", () => {
  for (const [q, offence] of [["robery in Tilak Nagar", "Robbery"], ["tehfts", "Theft"], ["murdr", "Murder"], ["burgalries", "House-breaking"]]) assert.equal(read(q).part.offence, offence, q);
  assert.equal(read("robberies there").part.offence, "Robbery");
  assert.equal(read("write me a letter").part.offence, undefined);
});

test("places are found by name, short name or part of a name", () => {
  assert.deepEqual(read("thefts near Rajawadi Hospital").place, { kind: "Landmark", name: "Rajawadi Hospital" });
  assert.deepEqual(read("thefts on MG road").place, { kind: "Street", name: "Mahatma Gandhi Road" });
  assert.equal(read("thefts on Mahatma Gandhi Road, Kapol Wadi").place?.name, "Mahatma Gandhi Road, Kapol Wadi");
  assert.equal(read("crimes around somaiya").place?.name, "Somaiya Vidyavihar University");
  assert.deepEqual(read("incidents in Tilak Nagar").place, { kind: "Neighbourhood", name: "Tilak Nagar" });
  assert.deepEqual(read("incidents at Tilak Nagar police station").place, { kind: "Police station", name: "Tilak Nagar" });
  assert.equal(read("Ghatkopar West").place?.name, "Ghatkopar West");
  assert.equal(read("Road No 4").place?.name, "Road No. 4");
  assert.equal(read("how many crimes in Vidyavihar").place, null);
  assert.equal(read("thefts near Vidyavihar station").place?.name, "Vidyavihar");
});

test("what it cannot use is reported, not guessed at", () => {
  assert.deepEqual(read("robberies by teenagers").unused, ["teenagers"]);
  const vague = read("thefts near a hospital");
  assert.equal(vague.place, null);
  assert.deepEqual(vague.unused, ["hospital"]);
  assert.deepEqual(read("robberies and thefts").unused, ["thefts"]);
  assert.deepEqual(read("crimes that are not theft").unused, ["not"]);
  assert.ok(read("crimes that are not theft").negated && read("all except robbery").negated && !read("thefts not solved").negated);
  assert.deepEqual(read("compare theft and robbery").others, ["theft"]);
  assert.equal(read("hello").understood, false);
  assert.equal(read("write me a poem").understood, false);
});

test("times, days and status", () => {
  assert.deepEqual(read("thefts between 8 and 11 pm").part.hours, [20, 23]);
  assert.deepEqual(read("thefts from 20:00 to 02:00").part.hours, [20, 2]);
  assert.deepEqual(read("thefts after 9pm").part.hours, [21, 5]);
  assert.deepEqual(read("thefts before 5 am").part.hours, [0, 5]);
  assert.deepEqual(read("thefts after 3 am").part.hours, [3, 24]);
  assert.deepEqual(read("where should I be tonight").part.hours, [21, 5]);
  assert.equal(read("thefts last 9 days").part.hours, undefined);
  assert.deepEqual(read("thefts on weekends").part.weekdays, [5, 6]);
  assert.equal(read("unsolved robberies").part.detected, "no");
  assert.equal(read("solved robberies").part.detected, "yes");
  const rate = read("How many thefts are solved?");
  assert.deepEqual([rate.show, rate.part.detected], ["status", undefined]);
  assert.equal(read("Who is still at large?").show, "suspects");
  assert.equal(read("How does this week compare?").show, "trend");
});

test("follow-ups narrow, new questions start again, a case number opens the case", () => {
  assert.ok(read("only at night").refine && read("what about robberies").refine);
  assert.ok(!read("robberies at night").refine);
  assert.equal(read("open sample-0283").caseNumber, "SAMPLE-0283");
});

const incident = (over: Partial<Incident>): Incident => ({ id: "1", caseNumber: "1", offence: "Theft", detail: "", group: "property", date: "2026-12-19", time: "22:10", lat: 1, lng: 1, address: "", place: "", station: "", detected: false, street: "Hill Road, Bandra", stretch: 0, area: "Bandra", ward: "", ...over });

test("filters over midnight, by weekday and by the whole of a street", () => {
  assert.ok(inHours(23, [21, 5]) && inHours(4, [21, 5]) && !inHours(5, [21, 5]) && !inHours(12, [21, 5]));
  assert.ok(passes(incident({}), { ...START, hours: [21, 5], weekdays: [5], street: "Hill Road" }));
  assert.ok(!passes(incident({ time: null }), { ...START, hours: [21, 5] }));
  assert.ok(!passes(incident({}), { ...START, street: "Hill" }));
  assert.ok(!isFiltered({ ...START, days: 7 }) && isFiltered({ ...START, hours: [21, 5] }));
});

test("answers say what was counted", () => {
  assert.equal(crimeText({ ...START, groups: ["people"], detected: "no" }, 2), "undetected incidents against people");
  assert.equal(scopeText({ ...START, hours: [21, 5], weekdays: [5, 6] }, "in Bandra", 30), "in Bandra between 21:00 and 05:00 on weekends in the last 30 days");
  const counted = [incident({}), incident({ id: "2", time: "23:00" }), incident({ id: "3", street: "Link Road, Bandra", time: "09:00" })];
  assert.deepEqual(busiestHours(counted), { from: 20, count: 2, known: 3 });
  const facts = { counted, filters: START, where: "in Bandra", days: 30, change: { days: 7, now: 1, before: 2 }, followed: 0 };
  assert.equal(answer("where", "street", facts).lead, "Hill Road in Bandra has the most, with 2.");
  assert.match(answer("where", "street", facts).rest, /Too few to show a pattern/);
  assert.equal(answer("trend", "street", facts).lead, "The last 7 days had 1, 1 fewer than the 7 days before.");
  assert.equal(answer("status", "street", facts).lead, "0% are detected: 0 of 3.");
  assert.match(answer("count", "street", { ...facts, counted: [] }).lead, /^No incidents in Bandra/);
});

test("the map can show only the newest few", () => {
  const at = (date: string, time: string | null) => ({ date, time });
  const list = [at("2026-12-01", "09:00"), at("2026-12-03", null), at("2026-12-03", "22:10"), at("2026-11-30", "23:59")];
  assert.deepEqual(newest(list, 2), [at("2026-12-03", "22:10"), at("2026-12-03", null)]);
  assert.equal(newest(list, 9).length, 4);
  assert.ok(!isFiltered(FIRST));
});
