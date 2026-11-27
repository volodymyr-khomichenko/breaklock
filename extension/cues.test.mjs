import assert from "node:assert/strict";
import test from "node:test";
import { CUES, RESTS, pickCue, pickRest } from "./cues.js";

test("pickCue stays inside the list", () => {
  for (let i = 0; i < 20; i++) assert.ok(CUES.includes(pickCue("")));
});

test("pickCue skips the line just shown", () => {
  assert.equal(pickCue(CUES[0], 0), CUES[1]);
  assert.equal(pickCue("not a cue", 0), CUES[0]);
});

test("pickRest stays on the rest list", () => {
  assert.equal(pickRest(RESTS[0], 0), RESTS[1]);
  assert.ok(RESTS.includes(pickRest("")));
});
