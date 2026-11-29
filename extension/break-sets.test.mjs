import assert from "node:assert/strict";
import test from "node:test";
import { CONTENT, applyRotation, breakSetFor, breakSetNeedsPersist, formatBreak, progressPercent, snapshotSet, unlockLabel } from "./break-sets.js";

test("every break set has a slogan and three activities", () => {
  assert.equal(CONTENT.length, 20);
  for (const set of CONTENT) {
    assert.equal(typeof set.slogan, "string");
    assert.equal(set.activities.length, 3);
    assert.ok(snapshotSet(set.id).activities.every((item) => item.svg.includes("<")));
  }
});

test("a cycle shows each set once, then the next cycle does not repeat the last", () => {
  let rotation = null;
  const seen = [];
  for (let i = 0; i < 20; i += 1) {
    rotation = applyRotation(rotation, { phase: "break", endsAt: 1_000 + i }, () => 0);
    seen.push(rotation.setId);
  }
  assert.equal(new Set(seen).size, 20);
  const again = applyRotation(rotation, { phase: "break", endsAt: 5_000 }, () => 0);
  assert.notEqual(again.setId, seen.at(-1));
  const same = applyRotation(again, { phase: "break", endsAt: again.breakId }, () => 0.8);
  assert.equal(same.setId, again.setId);
  assert.equal(same.bag.length, again.bag.length);
  const paused = applyRotation(again, { phase: "work", endsAt: 9 }, () => 0);
  assert.equal(paused.setId, null);
  assert.deepEqual(paused.bag, again.bag);
});

test("a get response keeps the break set chosen for this break", () => {
  const rotation = applyRotation(null, { phase: "break", endsAt: 50_000 }, () => 0);
  const stored = snapshotSet(rotation.setId);
  const again = breakSetFor({ phase: "break" }, rotation, null);
  assert.equal(again.id, stored.id);
  assert.equal(again.activities.length, 3);
  assert.equal(breakSetFor({ phase: "break" }, { setId: null }, stored).id, stored.id);
  assert.equal(breakSetFor({ phase: "work" }, rotation, stored), null);
  assert.equal(breakSetNeedsPersist({ phase: "break" }, rotation, null), true);
  assert.equal(breakSetNeedsPersist({ phase: "break" }, rotation, stored), false);
  assert.equal(breakSetNeedsPersist({ phase: "break" }, rotation, { ...stored, id: stored.id + 1 }), true);
});

test("countdown, progress and unlock time follow the real break end", () => {
  const now = Date.parse("2026-11-29T14:20:00");
  const ends = Date.parse("2026-11-29T14:35:00");
  assert.equal(formatBreak(ends - now), "15:00");
  assert.equal(formatBreak(90 * 60000), "90:00");
  assert.equal(Math.round(progressPercent(15, ends, now)), 0);
  assert.equal(Math.round(progressPercent(15, ends, now + 3 * 60000)), 20);
  assert.equal(progressPercent(15, ends, ends + 1000), 100);
  assert.equal(unlockLabel(ends, now), "14:35");
  const afterMidnight = Date.parse("2026-11-30T00:05:00");
  assert.match(unlockLabel(afterMidnight, now), /Nov 30 00:05/);
});
