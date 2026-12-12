import assert from "node:assert/strict";
import test from "node:test";
import { dailyInsight, dailyRows, emptyDay, observeStatistics } from "./statistics.js";

const off = { phase: "off", endsAt: null };

test("midnight splits recorded duration while the observed completion is counted once", () => {
  const start = new Date(2026, 11, 11, 23, 59, 40).getTime();
  const work = { phase: "work", endsAt: start + 40_000 };
  const rest = { phase: "break", endsAt: start + 640_000 };
  let stats = observeStatistics(null, off, work, start);
  stats = observeStatistics(stats, work, rest, work.endsAt, { complete: true });
  stats = observeStatistics(stats, rest, rest, work.endsAt, { complete: true });
  const [yesterday, today] = dailyRows(stats, work.endsAt, 2);
  assert.equal(yesterday.focusMs, 20_000);
  assert.equal(today.focusMs, 20_000);
  assert.equal(today.focusCount, 1);
  assert.equal(yesterday.focusCount, 0);
});

test("partial work records elapsed time without a completion, and sleep creates no confirmed cycles", () => {
  const start = new Date(2026, 11, 12, 9).getTime();
  const work = { phase: "work", endsAt: start + 60_000 };
  let stats = observeStatistics(null, off, work, start);
  stats = observeStatistics(stats, work, off, start + 35_000);
  const [stopped] = dailyRows(stats, start, 1);
  assert.equal(stopped.focusMs, 35_000);
  assert.equal(stopped.focusCount, 0);
  stats = observeStatistics(stats, off, work, start + 36_000);
  const rehydrated = { phase: "break", endsAt: start + 9_300_000 };
  stats = observeStatistics(stats, work, rehydrated, start + 9_000_000, { complete: true });
  const [afterWake] = dailyRows(stats, start, 1);
  assert.deepEqual(afterWake, stopped);
});

test("browser restart and timezone changes reset the observation boundary", () => {
  const start = new Date(2026, 11, 12, 9).getTime();
  const work = { phase: "work", endsAt: start + 120_000 };
  let stats = observeStatistics(null, off, work, start, { zone: "Europe/Kyiv" });
  stats = observeStatistics(stats, work, work, start + 20_000, { continuous: false, zone: "Europe/Kyiv" });
  stats = observeStatistics(stats, work, work, start + 40_000, { zone: "America/New_York" });
  stats = observeStatistics(stats, work, off, start + 60_000, { zone: "America/New_York" });
  assert.equal(dailyRows(stats, start, 1)[0].focusMs, 20_000);
  assert.equal(dailyRows(stats, start, 1)[0].focusCount, 0);
});

test("history is bounded and insights require observed, sufficient activity", () => {
  const now = new Date(2026, 11, 12, 9).getTime();
  const days = Object.fromEntries(Array.from({ length: 80 }, (_, i) => {
    const day = new Date(2026, 11, 12 - i, 12);
    return [`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`, emptyDay];
  }));
  const stats = observeStatistics({ days }, off, off, now, { force: true });
  assert.equal(Object.keys(stats.days).length, 30);
  assert.equal(dailyRows(stats, now, 7).length, 7);
  assert.equal(dailyRows(stats, now, 30).length, 30);
  assert.equal(dailyInsight({ ...emptyDay, focusMs: 5 * 60_000, focusCount: 1 }), null);
  assert.match(dailyInsight({ focusMs: 45 * 60_000, focusCount: 1, breakMs: 13 * 60_000, breakCount: 1 }), /balanced/);
  assert.match(dailyInsight({ ...emptyDay, focusMs: 260 * 60_000, focusCount: 4 }), /gentler pace/);
});
