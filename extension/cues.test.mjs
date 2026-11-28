import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MESSAGES, parseRest, pickRest } from "./cues.js";

test("the break catalog is the 60 new messages, and the old quotes are gone", () => {
  assert.equal(MESSAGES.length, 60);
  const ids = new Set(MESSAGES.map((item) => item.id));
  assert.equal(ids.size, 60);
  for (const item of MESSAGES) {
    assert.equal(typeof item.id, "string");
    assert.equal(typeof item.category, "string");
    assert.equal(typeof item.headline, "string");
    assert.ok(item.headline.endsWith("."));
    assert.equal(typeof item.description, "string");
    assert.ok(item.description.length > 0);
  }
  for (const category of [
    "Eye Health",
    "Productivity & Focus",
    "Physical Activity",
    "Mental Recovery",
    "Digital Detox",
    "Healthy Habits",
  ]) {
    assert.equal(MESSAGES.filter((item) => item.category === category).length, 10);
  }
  const source = readFileSync(new URL("./cues.js", import.meta.url), "utf8");
  assert.equal(source.includes("Cal Newport"), false);
  assert.equal(source.includes("DeskTime"), false);
});

test("a break keeps one message, and the next break does not repeat it", () => {
  const first = pickRest("", 0);
  const shown = parseRest(first);
  assert.equal(shown?.id, MESSAGES[0].id);
  assert.equal(shown?.headline, "Give your eyes a break.");
  assert.equal(shown?.description, "Regular pauses help reduce eye strain.");
  assert.equal(parseRest(first)?.id, shown?.id);

  const second = pickRest(first, 0);
  assert.notEqual(parseRest(second)?.id, shown?.id);
  assert.equal(parseRest(second)?.id, MESSAGES[1].id);
  assert.equal(parseRest("When you work, work hard."), null);
});
