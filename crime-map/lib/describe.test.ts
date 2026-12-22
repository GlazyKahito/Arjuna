import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStory, promptFor, stillSeconds } from "./describe.ts";

test("Claude's answer becomes a story, in the order it happened, inside each clip", () => {
  const answer = `Here it is: {"title": "Robbery with a stabbing", "summary": "A man stabs another and takes his bag.",
    "person": [["Top", "dark jacket"], ["Bad"], ["Trousers", "white"]],
    "moments": [{"clip": 3, "from": 2, "to": 99, "title": "The attack", "text": "He stabs him."}, {"clip": 1, "from": -4, "to": 5, "title": "Running", "text": "Runs off."}, {"clip": 9, "from": 0, "to": 1}]}`;
  const story = parseStory(answer, [8, 13, 12.9])!;
  assert.equal(story.title, "Robbery with a stabbing");
  assert.deepEqual(story.person, [["Top", "dark jacket"], ["Trousers", "white"]]);
  assert.deepEqual(story.moments.map((m) => [m.clip, m.from, m.to]), [[2, 2, 12.9], [0, 0, 5], [1, 0, 13]], "clip 2 was left out, so it comes last, whole");
});

test("an answer that is not a story is refused", () => {
  assert.equal(parseStory("I cannot see the images.", [5]), null);
  assert.equal(parseStory('{"title": ""}', [5]), null);
});

test("stills are spread over each clip and named in the request", () => {
  assert.deepEqual(stillSeconds(12), [1, 3, 5, 7, 9, 11]);
  const prompt = promptFor([{ name: "Gate", seconds: 12 }], [{ clip: 0, second: 1, file: "c1-1.jpg" }]);
  assert.match(prompt, /Clip 1, "Gate", 12\.0 seconds long\. Stills: c1-1\.jpg \(1\.0 s\)/);
});
