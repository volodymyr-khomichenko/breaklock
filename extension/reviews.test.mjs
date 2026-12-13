import assert from "node:assert/strict";
import test from "node:test";
import { reviewMessage, rotateReview } from "./reviews.js";

test("review copy advances once per break, stays hidden outside breaks, and wraps after 20 messages", () => {
  let rotation = null;
  const messages = [];
  for (let index = 0; index < 20; index += 1) {
    const state = { phase: "break", endsAt: 1_000 + index };
    rotation = rotateReview(rotation, state);
    assert.deepEqual(rotation, { index, breakId: state.endsAt });
    assert.deepEqual(rotateReview(JSON.parse(JSON.stringify(rotation)), state), rotation);
    const message = reviewMessage(rotation);
    assert.equal(typeof message, "string");
    assert.notEqual(message, "");
    messages.push(message);
    rotation = rotateReview(rotation, { phase: "work" });
    assert.equal(reviewMessage(rotation), null);
  }
  assert.equal(new Set(messages).size, 20);
  assert.equal(messages[0], "Plot twist: Breaklock doesn’t block its own Chrome Web Store page.");
  assert.equal(messages[19], "Help make Breaklock better, one honest review at a time.");
  assert.equal(reviewMessage(rotateReview(rotation, { phase: "break", endsAt: 2_000 })), messages[0]);
});
