import { test } from "node:test";
import assert from "node:assert/strict";
import { frameSeconds, parseStory, promptFor } from "./describe.ts";

test("Claude's answer becomes a story, in the order it happened, inside each clip", () => {
  const answer = `Here it is: {"title": "Bag snatched", "summary": "A man takes another man's bag.", "place": "A dirt ground",
    "person": [["Top", "dark jacket"], ["Bad"], ["Trousers", "white"]],
    "clips": [{"clip": 1, "seen": true, "note": "running"}, {"clip": 2, "seen": false, "note": "someone else on a road"}, {"clip": 3, "seen": false}],
    "moments": [{"clip": 3, "from": 2, "to": 4, "title": "Comes up behind", "text": "He walks up."}, {"clip": 3, "from": 4, "to": 99, "title": "Takes the bag"},
      {"clip": 1, "from": -4, "to": 5, "title": "Running", "text": "Runs off."}, {"clip": 9, "from": 0, "to": 1}]}`;
  const story = parseStory(answer, [8, 13, 12.9])!;
  assert.equal(story.title, "Bag snatched");
  assert.equal(story.place, "A dirt ground");
  assert.deepEqual(story.person, [["Top", "dark jacket"], ["Trousers", "white"]]);
  assert.deepEqual(story.moments.map((m) => [m.clip, m.from, m.to]), [[2, 2, 4], [2, 4, 12.9], [0, 0, 5]], "a clip may have more than one step");
  assert.deepEqual(story.clips.map((c) => c.seen), [true, false, true], "a clip with a step shows the person; clip 2 does not");
  assert.equal(story.clips[1].note, "Someone else on a road");
});

test("steps follow before, during and after, whatever order Claude listed them in", () => {
  const answer = `{"title": "Bag snatched", "summary": "He takes it and goes.",
    "crime": false, "clips": [{"clip": 1, "seen": true, "when": "after the main event"}, {"clip": 2, "seen": true, "when": "During"}, {"clip": 3, "seen": true, "when": "before"}],
    "moments": [{"clip": 1, "from": 0, "to": 3, "title": "Walks off"}, {"clip": 2, "from": 1, "to": 2, "title": "Grabs"}, {"clip": 2, "from": 2, "to": 3, "title": "Runs"}, {"clip": 3, "from": 0, "to": 2, "title": "Walks up"}]}`;
  const story = parseStory(answer, [5, 5, 5])!;
  assert.deepEqual(story.moments.map((m) => m.title), ["Walks up", "Grabs", "Runs", "Walks off"]);
  assert.deepEqual(story.clips.map((c) => c.when), ["after", "during", "before"]);
  assert.equal(story.crime, false);
});

test("an answer that is not a story is refused", () => {
  assert.equal(parseStory("I cannot see the images.", [5]), null);
  assert.equal(parseStory('{"title": ""}', [5]), null);
});

test("frames are half a second apart, and fit on the sheets for a long clip", () => {
  assert.deepEqual(frameSeconds(2), [0.25, 0.75, 1.25, 1.75]);
  assert.equal(frameSeconds(12.8).length, 26);
  assert.equal(frameSeconds(600).length, 36);
  const prompt = promptFor([{ name: "Gate", seconds: 12 }], [{ clip: 0, second: 0.25, to: 4.25, file: "clip1-1.jpg" }]);
  assert.match(prompt, /Clip 1, "Gate", 12\.0 seconds long\. Sheets: clip1-1\.jpg \(0\.3 to 4\.3 s\)/);
});
