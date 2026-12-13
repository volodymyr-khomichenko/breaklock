import assert from "node:assert/strict";
import test from "node:test";
import { catchUp, disable, enable, extendFocus, formatRemaining, hostAllowed, normalize, normalizeHost, setHosts, setMinutes } from "./cycle.js";

test("defaults are 30 work and 15 break", () => {
  const state = normalize(undefined);
  assert.equal(state.workMinutes, 30);
  assert.equal(state.breakMinutes, 15);
  assert.equal(state.phase, "off");
  assert.equal(state.enabled, false);
});

test("work rolls into a locked break, then back to work", () => {
  const t0 = 1_000_000_000_000;
  let state = enable(normalize({}), t0);
  assert.equal(state.phase, "work");
  assert.equal(state.endsAt, t0 + 30 * 60000);

  state = catchUp(state, t0 + 30 * 60000);
  assert.equal(state.phase, "break");
  assert.equal(state.endsAt, t0 + 45 * 60000);
  assert.equal(disable(state).phase, "break");

  state = catchUp(state, t0 + 45 * 60000);
  assert.equal(state.phase, "work");
  assert.equal(state.endsAt, t0 + 75 * 60000);
});

test("sleeping partway through a break does not skip it", () => {
  const state = enable(normalize({}), 0);
  const midBreak = catchUp(state, 35 * 60000);
  assert.equal(midBreak.phase, "break");
  assert.equal(midBreak.endsAt, 45 * 60000);
});

test("minutes cannot change during a break", () => {
  const state = {
    enabled: true,
    workMinutes: 30,
    breakMinutes: 15,
    phase: "break",
    endsAt: 10,
  };
  assert.equal(setMinutes(state, "break", 1).breakMinutes, 15);
});

test("minutes change while off and clamp", () => {
  assert.equal(setMinutes(normalize({}), "break", 20).breakMinutes, 20);
  assert.equal(setMinutes(normalize({}), "work", 999).workMinutes, 180);
  assert.equal(setMinutes(normalize({}), "break", 0).breakMinutes, 1);
});

test("enabling twice does not reset the clock", () => {
  const started = enable(normalize({}), 0);
  const again = enable(started, 50_000);
  assert.equal(again.endsAt, started.endsAt);
});

test("one extension keeps configured durations and survives storage until the next phase", () => {
  const idle = normalize({ workMinutes: 20, breakMinutes: 7 });
  const work = enable(idle, 0);
  const oldEnd = work.endsAt;
  assert.equal(extendFocus(idle, 0, oldEnd), idle);
  assert.equal(extendFocus(work, oldEnd, oldEnd), work);
  const extended = extendFocus(work, oldEnd - 1, oldEnd);
  assert.equal(extended.endsAt, oldEnd + 300_000);
  assert.equal(extended.workMinutes, 20);
  assert.equal(extended.breakMinutes, 7);
  const restored = normalize(JSON.parse(JSON.stringify(extended)));
  assert.equal(restored.focusExtended, true);
  assert.equal(extendFocus(restored, oldEnd, restored.endsAt), restored);
  assert.equal(catchUp(restored, oldEnd), restored);
  const rest = catchUp(restored, extended.endsAt);
  assert.equal(rest.phase, "break");
  assert.equal(rest.focusExtended, false);
  assert.equal(extendFocus(rest, extended.endsAt, rest.endsAt), rest);
  const nextWork = catchUp(restored, rest.endsAt);
  assert.equal(nextWork.phase, "work");
  assert.equal(nextWork.endsAt, rest.endsAt + 20 * 60_000);
  assert.equal(extendFocus(nextWork, rest.endsAt, oldEnd), nextWork);
  assert.equal(extendFocus(nextWork, rest.endsAt, nextWork.endsAt).focusExtended, true);
});
test("broken storage turns the session off", () => {
  const state = normalize({ enabled: true, phase: "work", endsAt: "soon", workMinutes: "25" });
  assert.equal(state.enabled, false);
  assert.equal(state.phase, "off");
  assert.equal(state.workMinutes, 25);
});

test("turning off during work can start the break, or just stop", () => {
  let state = enable(normalize({}), 0);
  const stopped = disable(state, 10 * 60000, false);
  assert.equal(stopped.phase, "off");
  assert.equal(stopped.enabled, false);

  state = disable(state, 10 * 60000, true);
  assert.equal(state.phase, "break");
  assert.equal(state.stopAfterBreak, true);
  assert.equal(state.endsAt, 25 * 60000);
  state = catchUp(state, 25 * 60000);
  assert.equal(state.phase, "off");
  assert.equal(state.enabled, false);
  assert.equal(state.stopAfterBreak, false);
});

test("several allowed sites match, lookalikes do not", () => {
  assert.equal(normalizeHost("https://open.spotify.com/track/1"), "open.spotify.com");
  assert.equal(normalizeHost("www.spotify.com"), "spotify.com");
  assert.equal(normalizeHost("not a site"), "");
  const saved = setHosts(normalize({ allowHost: "youtube.com" }), [
    "https://open.spotify.com/track/1",
    "youtube.com",
    "youtube.com",
    "not a hostname",
  ]);
  assert.deepEqual(saved.allowHosts, ["open.spotify.com", "youtube.com"]);
  assert.equal(hostAllowed("music.youtube.com", saved.allowHosts), true);
  assert.equal(hostAllowed("www.spotify.com", "spotify.com"), true);
  assert.equal(hostAllowed("evilspotify.com", saved.allowHosts), false);
  assert.equal(hostAllowed("example.com", []), false);
  const locked = { ...enable(normalize({}), 0), phase: "break", endsAt: 10, stopAfterBreak: false };
  assert.deepEqual(setHosts(locked, ["spotify.com"]).allowHosts, []);
  assert.equal(setHosts(normalize({}), Array.from({ length: 8 }, (_, i) => `a${i}.com`)).allowHosts.length, 5);
});

test("format remaining", () => {
  assert.equal(formatRemaining(60 * 1000), "01:00");
  assert.equal(formatRemaining(15 * 60000), "15:00");
  assert.equal(formatRemaining(59 * 60000), "59:00");
  assert.equal(formatRemaining(60 * 60000), "60:00");
  assert.equal(formatRemaining(90 * 60000), "90:00");
  assert.equal(formatRemaining(120 * 60000), "120:00");
  assert.equal(formatRemaining(0), "00:00");
  assert.equal(formatRemaining(30 * 60000 + 500), "30:01");
});

test("a long sleep still lands on the real phase", () => {
  const start = enable(normalize({ workMinutes: 1, breakMinutes: 1 }), 0);
  const threeHours = catchUp(start, 180 * 60000);
  assert.equal(threeHours.phase, "work");
  assert.equal(threeHours.endsAt, 181 * 60000);

  const threeDays = catchUp(start, 3 * 24 * 60 * 60000);
  assert.equal(threeDays.phase, "work");
  assert.equal(threeDays.endsAt, 3 * 24 * 60 * 60000 + 60000);

  const started = enable(normalize({}), 0);
  const afterNap = catchUp(started, 10 * 60 * 60000);
  assert.ok(afterNap.endsAt > 10 * 60 * 60000);
  assert.ok(afterNap.phase === "work" || afterNap.phase === "break");

  const early = disable(enable(normalize({}), 0), 5 * 60000, true);
  const later = catchUp(early, 5 * 60000 + 7 * 24 * 60 * 60000);
  assert.equal(later.phase, "off");
  assert.equal(later.enabled, false);
});
