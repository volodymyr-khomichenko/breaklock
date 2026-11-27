import assert from "node:assert/strict";
import test from "node:test";
import { catchUp, disable, enable, formatRemaining, hostAllowed, normalize, normalizeHost, setHosts, setMinutes } from "./cycle.js";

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
    "nope",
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
  assert.equal(formatRemaining(30 * 60000), "30:00");
  assert.equal(formatRemaining(0), "00:00");
  assert.equal(formatRemaining(90 * 60000), "1:30:00");
});
