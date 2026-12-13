import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { planLiveInjection, resumePlan, resumeTab, sessionPlan, shouldEnsure, shouldRedirect, tabPlan } from "./guard.js";

test("fullscreen ensure is skipped on an allowed host", () => {
  assert.equal(shouldEnsure("break", "www.youtube.com", ["youtube.com"]), false);
  assert.equal(shouldEnsure("break", "open.spotify.com", ["spotify.com"]), false);
  assert.equal(shouldEnsure("break", "news.ycombinator.com", ["youtube.com"]), true);
  assert.equal(shouldEnsure("work", "news.ycombinator.com", []), false);
  assert.equal(shouldEnsure("off", "news.ycombinator.com", []), false);
});

test("the fullscreen handler checks the allow-list before ensure", () => {
  const src = readFileSync(new URL("./content.js", import.meta.url), "utf8");
  const at = src.indexOf("function onTopLayerChange(");
  assert.ok(at > 0);
  const body = src.slice(at, src.indexOf("function svgEl", at));
  assert.ok(body.indexOf('actionNow() !== "lock"') < body.indexOf("place(true)"));
  const ensureAt = src.indexOf("function ensure()");
  const ensureBody = src.slice(ensureAt, src.indexOf("function remove()"));
  assert.match(ensureBody, /if \(actionNow\(\) !== "lock"\) return/);
  assert.doesNotMatch(src, /exitFullscreen/);
});

test("the isolated input guard starts before page scripts in all permitted HTTP and HTTPS frames", () => {
  const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.content_scripts, [{
    matches: manifest.host_permissions,
    exclude_matches: ["*://chromewebstore.google.com/*", "*://chrome.google.com/webstore*"],
    js: ["overlay-policy.js", "content.js"],
    run_at: "document_start",
    all_frames: true,
    match_origin_as_fallback: true,
  }]);
});

test("the worker does not inject break scripts while the timer is off or working", () => {
  for (const phase of ["off", "work"]) {
    assert.equal(tabPlan(phase, { status: "loading", url: "https://example.com" }), "none");
    assert.equal(tabPlan(phase, { status: "complete", url: "https://youtube.com" }), "none");
    assert.equal(tabPlan(phase, { status: "complete", url: "chrome://newtab" }), "none");
    assert.equal(sessionPlan(phase, phase), "none");
  }
  assert.equal(sessionPlan("off", "work"), "none");
});

test("a tab that loads during a break is injected, browser pages are left alone", () => {
  assert.equal(tabPlan("break", { status: "loading", url: "https://example.com/a" }), "inject");
  assert.equal(tabPlan("break", { status: "complete", url: "http://open.spotify.com/" }), "inject");
  assert.equal(tabPlan("break", { status: "complete", url: "chrome://newtab" }), "none");
  assert.equal(tabPlan("break", { status: "complete", url: "chrome://extensions" }), "none");
  assert.equal(tabPlan("break", { status: "loading", url: "chrome-search://local-ntp/local-ntp.html" }), "none");
  assert.equal(tabPlan("break", { status: "loading", url: "https://chromewebstore.google.com/detail/x" }), "none");
  assert.equal(tabPlan("break", { status: "complete", url: "https://chrome.google.com/webstore/category/extensions" }), "none");
  assert.equal(tabPlan("break", { url: "https://example.com" }), "none");
  assert.equal(shouldRedirect("https://chromewebstore.google.com/detail/x"), false);
  assert.equal(shouldRedirect("chrome://newtab"), false);
  assert.equal(shouldRedirect("about:blank"), false);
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

test("a break already running at startup re-locks open tabs and skips allowed hosts", () => {
  const now = 1_700_000_000_000;
  const running = {
    enabled: true,
    phase: "break",
    endsAt: now + 60_000,
    workMinutes: 30,
    breakMinutes: 15,
    stopAfterBreak: false,
    allowHosts: ["youtube.com", "open.spotify.com"],
  };
  assert.equal(resumePlan(running, now), "reinforce");
  assert.equal(resumePlan({ ...running, phase: "work" }, now), "none");
  assert.equal(resumePlan({ ...running, endsAt: now - 1 }, now), "transition");
  assert.equal(resumePlan({ ...running, endsAt: now - 1, stopAfterBreak: true }, now), "transition");

  assert.equal(resumeTab("https://example.com/story", running.allowHosts), "inject");
  assert.equal(resumeTab("https://www.youtube.com/watch?v=1", running.allowHosts), "none");
  assert.equal(resumeTab("https://open.spotify.com/track/1", running.allowHosts), "none");
  assert.equal(resumeTab("https://music.youtube.com/", ["youtube.com"]), "none");
  assert.equal(resumeTab("chrome://newtab", running.allowHosts), "none");
  assert.equal(resumeTab("chrome://extensions/", running.allowHosts), "none");
  assert.equal(resumeTab("https://chromewebstore.google.com/detail/x", running.allowHosts), "none");
  assert.equal(resumeTab("https://chrome.google.com/webstore/detail/x", running.allowHosts), "none");

  assert.equal(
    planLiveInjection(
      "break",
      { url: "https://news.example/a", pendingUrl: "https://www.youtube.com/watch?v=1" },
      running.allowHosts,
    ),
    "none",
  );
  assert.equal(
    planLiveInjection(
      "break",
      { url: "https://www.youtube.com/", pendingUrl: "https://news.example/next" },
      running.allowHosts,
    ),
    "none",
  );
  assert.equal(
    planLiveInjection("break", { url: "https://news.example/a", pendingUrl: "https://other.example/b" }, running.allowHosts),
    "inject",
  );
  assert.equal(
    planLiveInjection("break", { url: "https://chromewebstore.google.com/detail/x" }, running.allowHosts),
    "none",
  );
  assert.equal(planLiveInjection("work", { url: "https://news.example/a" }, running.allowHosts), "none");

  const worker = readFileSync(new URL("./background.js", import.meta.url), "utf8");
  assert.match(worker, /onInstalled\.addListener\(\(\{ reason \}\) => enqueue\(async \(\) => \{\s+await resume\(\);/);
  assert.match(worker, /onStartup\.addListener\(\(\) => enqueue\(\(\) => resume\(\)\)\)/);
  assert.match(worker, /enqueue\(\(\) => resume\(\)\)/);
});
