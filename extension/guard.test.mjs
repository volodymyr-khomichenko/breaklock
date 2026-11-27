import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { sessionPlan, shouldEnsure, shouldRedirect, tabPlan } from "./guard.js";

test("fullscreen ensure is skipped on an allowed host", () => {
  assert.equal(shouldEnsure("break", "www.youtube.com", ["youtube.com"]), false);
  assert.equal(shouldEnsure("break", "open.spotify.com", ["spotify.com"]), false);
  assert.equal(shouldEnsure("break", "news.ycombinator.com", ["youtube.com"]), true);
  assert.equal(shouldEnsure("work", "news.ycombinator.com", []), false);
  assert.equal(shouldEnsure("off", "news.ycombinator.com", []), false);
});

test("the fullscreen handler checks the allow-list before ensure", () => {
  const src = readFileSync(new URL("./content.js", import.meta.url), "utf8");
  const at = src.indexOf("function onFullscreen()");
  assert.ok(at > 0);
  const body = src.slice(at, src.indexOf("function onShow()"));
  assert.match(body, /allowedHere\(\)/);
  assert.match(body, /ensure\(\)/);
  assert.doesNotMatch(body, /if \(phase === "break"\) ensure\(\)/);
  const ensureAt = src.indexOf("function ensure()");
  const ensureBody = src.slice(ensureAt, src.indexOf("function remove()"));
  assert.match(ensureBody, /allowedHere\(\)/);
  assert.ok(ensureBody.indexOf("allowedHere()") < ensureBody.indexOf("exitFullscreen"));
});

test("nothing is injected while the timer is off or working", () => {
  for (const phase of ["off", "work"]) {
    assert.equal(tabPlan(phase, { status: "loading", url: "https://example.com" }), "none");
    assert.equal(tabPlan(phase, { status: "complete", url: "https://youtube.com" }), "none");
    assert.equal(tabPlan(phase, { status: "complete", url: "chrome://newtab" }), "none");
    assert.equal(sessionPlan(phase, phase), "none");
  }
  assert.equal(sessionPlan("off", "work"), "none");
});

test("a tab that loads during a break is injected, restricted pages redirect", () => {
  assert.equal(tabPlan("break", { status: "loading", url: "https://example.com/a" }), "inject");
  assert.equal(tabPlan("break", { status: "complete", url: "http://open.spotify.com/" }), "inject");
  assert.equal(tabPlan("break", { status: "complete", url: "chrome://newtab" }), "redirect");
  assert.equal(tabPlan("break", { status: "loading", url: "https://chromewebstore.google.com/detail/x" }), "redirect");
  assert.equal(tabPlan("break", { url: "https://example.com" }), "none");
  assert.equal(shouldRedirect("https://chrome.google.com/webstore/category/extensions"), true);
});

test("the break end releases injected tabs", () => {
  assert.equal(sessionPlan("work", "break"), "inject");
  assert.equal(sessionPlan("off", "break"), "inject");
  assert.equal(sessionPlan("break", "work"), "release");
  assert.equal(sessionPlan("break", "off"), "release");
  assert.equal(sessionPlan("break", "break"), "none");
  const src = readFileSync(new URL("./content.js", import.meta.url), "utf8");
  assert.match(src, /function release\(\)/);
  assert.match(src, /observer\?\.disconnect\(\)/);
  assert.match(src, /type === "release"/);
});
