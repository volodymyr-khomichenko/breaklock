import assert from "node:assert/strict";
import test from "node:test";
import { AUTHOR_CONTACT_URL, REVIEW_URL, reviewMessage } from "./reviews.js";
import { isProtectedBrowserPage } from "./guard.js";

const tabs = [
  { id: 1, url: "https://blocked.example" },
  { id: 2, url: "https://allowed.example" },
  { id: 3, url: "chrome://version/" },
  { id: 4, url: "https://chromewebstore.google.com/" },
  { id: 5, url: "https://another.example" },
];

let workerInstance = 0;

test("presets preserve legacy durations, support CRUD and apply only while idle", async (t) => {
  const { chrome, request, start, state } = workerFixture(t, { workMinutes: 23, breakMinutes: 7, setupAcknowledgedVersion: "1.3.19" });
  await start();
  const sender = { id: chrome.runtime.id, url: chrome.runtime.getURL("popup.html") };
  const call = (message) => request(message, false, sender);
  assert.deepEqual((await call({ type: "presets-get" })).presets.map(({ name, workMinutes, breakMinutes }) =>
    [name, workMinutes, breakMinutes]), [["Quick Focus", 30, 10], ["Balanced Focus", 45, 15], ["Deep Work", 60, 30]]);
  assert.equal(state.workMinutes, 23);
  assert.equal(state.breakMinutes, 7);
  assert.ok((await call({ type: "preset-save", name: "Invalid", workMinutes: 181, breakMinutes: 2 })).error);
  const { id } = await call({ type: "preset-save", name: " Call prep ", workMinutes: 22, breakMinutes: 5 });
  assert.ok(id);
  await call({ type: "preset-save", id, name: "Prep", workMinutes: 21, breakMinutes: 6 });
  assert.equal((await call({ type: "presets-get" })).presets.find((preset) => preset.id === id).name, "Prep");
  assert.equal((await call({ type: "preset-apply", id })).state.workMinutes, 21);
  assert.equal(state.breakMinutes, 6);
  await request({ type: "enable" });
  assert.ok((await call({ type: "preset-apply", id: "deep" })).error);
  await request({ type: "settings", workMinutes: 31, allowHosts: ["example.com"] });
  assert.equal(state.workMinutes, 21);
  assert.deepEqual(state.allowHosts, ["example.com"]);
  await request({ type: "disable" });
  assert.equal((await call({ type: "preset-delete", id })).presets.some((preset) => preset.id === id), false);
});

test("the dedicated Settings tab preserves manual durations and denies private commands to web pages", async (t) => {
  const { chrome, request, start, state } = workerFixture(t, { setupAcknowledgedVersion: "1.4.0", reminderMode: "voice" });
  await start("1.4.0");
  const settings = { id: chrome.runtime.id, frameId: 0, url: chrome.runtime.getURL("settings.html#manual-duration") };
  const popup = { ...settings, url: chrome.runtime.getURL("popup.html") };
  const manual = { type: "manual-duration", workMinutes: 22, breakMinutes: 8 };
  for (const message of [manual, { type: "reminder-voice-set", voice: "serena" }, { type: "reminder-set", mode: "sound" }, { type: "preset-delete", id: "deep" }]) {
    assert.equal((await request(message, true, { url: "https://breaklock-two.vercel.app/settings" })).error, "rejected");
    assert.equal((await request(message, false, { ...settings, frameId: 1 })).error, "rejected");
  }
  assert.deepEqual(await request({ type: "reminder-get" }, false, settings), { mode: "voice", voice: "eryn" });
  assert.match((await request({ type: "reminder-voice-set", voice: "../../bad" }, false, settings)).error, /Invalid/);
  assert.deepEqual(await request({ type: "reminder-voice-set", voice: "serena" }, false, settings), { mode: "voice", voice: "serena" });
  assert.match((await request({ ...manual, breakMinutes: 121 }, false, settings)).error, /valid/);
  await request(manual, false, settings);
  await request({ type: "preset-apply", id: "balanced" }, false, popup);
  assert.equal(state.workMinutes, 45);
  assert.equal(state.breakMinutes, 15);
  await request({ type: "preset-apply", id: "@custom" }, false, popup);
  assert.equal(state.workMinutes, 22);
  assert.equal(state.breakMinutes, 8);
  const active = await request({ type: "enable" });
  assert.match((await request({ ...manual, workMinutes: 60 }, false, settings)).error, /Stop/);
  assert.deepEqual(await request({ type: "reminder-set", mode: "sound" }, false, settings), { mode: "sound", voice: "serena" });
  assert.equal(state.endsAt, active.endsAt);
  assert.equal(state.phase, "work");
});

test("only the extension's top-frame review action can open the protected Store page during a break", async (t) => {
  const { chrome, request, start } = workerFixture(t, { enabled: true, phase: "break", endsAt: Date.now() + 120_000 });
  const opened = [];
  chrome.tabs.create = async ({ url }) => opened.push(url);
  await start();
  const sender = { id: chrome.runtime.id, frameId: 0, url: "https://breaklock-two.vercel.app/" };
  await request({ type: "get" });
  assert.deepEqual(opened, []);
  assert.ok((await request({ type: "open-review" }, true, sender)).error);
  assert.ok((await request({ type: "open-review" }, false, { ...sender, frameId: 1 })).error);
  assert.deepEqual(opened, []);
  await request({ type: "open-review", url: "https://example.com" }, false, sender);
  assert.deepEqual(opened, [REVIEW_URL]);
  assert.equal(isProtectedBrowserPage(REVIEW_URL), true);
});

test("author feedback opens only its fixed destination and visibility saves independently of the timer", async (t) => {
  const endsAt = Date.now() + 120_000;
  const { chrome, request, start, state } = workerFixture(t, { enabled: true, phase: "break", endsAt });
  const tabs = [];
  chrome.tabs.create = async ({ url }) => tabs.push(url);
  await start();
  const origin = { frameId: 0, url: "https://breaklock-two.vercel.app/" };
  const sender = { ...origin, id: chrome.runtime.id };
  assert.equal((await request({ type: "get" })).feedbackHidden, false);
  assert.ok((await request({ type: "open-author-contact" }, true, origin)).error);
  assert.ok((await request({ type: "open-author-contact" }, false, { ...sender, frameId: 1 })).error);
  await request({ type: "open-author-contact", url: "https://other.example/" }, false, sender);
  assert.deepEqual(tabs, [AUTHOR_CONTACT_URL]);
  const hide = { type: "set-feedback-visibility", hidden: true };
  assert.ok((await request(hide, true, { url: "https://other.example/" })).error);
  assert.ok((await request(hide, true, { ...origin, frameId: 1 })).error);
  assert.ok((await request({ ...hide, hidden: "true" }, true, origin)).error);
  assert.deepEqual(await request(hide, true, origin), { feedbackHidden: true });
  assert.equal((await request({ type: "get" })).feedbackHidden, true);
  assert.equal(state.endsAt, endsAt);
  assert.equal(state.phase, "break");
});

test("the worker fills in review copy for a break started before the message list was available", async (t) => {
  const endsAt = Date.now() + 120_000;
  const rotation = { index: 0, breakId: endsAt };
  const { request, start, state } = workerFixture(t, {
    enabled: true, phase: "break", endsAt, reviewRotation: rotation, reviewMessage: null,
  });
  await start();
  const current = await request({ type: "get" });
  assert.deepEqual(current.reviewRotation, rotation);
  assert.equal(current.reviewMessage, reviewMessage(rotation));
  assert.ok(state.reviewMessage);
  assert.equal(state.reviewMessage, current.reviewMessage);
});

test("offscreen audio requires a current claim and is rejected after Stop or a mode change", async (t) => {
  const due = Date.now() - 100;
  const endsAt = due + 60_000;
  const state = {
    enabled: true, phase: "work", workMinutes: 2, endsAt, reminderMode: "voice",
    reminderReceipt: { endsAt, minutes: [1], authorized: [] },
  };
  const { chrome, request, start } = workerFixture(t, state);
  await start();
  const sender = { id: chrome.runtime.id, url: chrome.runtime.getURL("audio.html") };
  const cue = { mode: "voice", minutes: 1, endsAt, expiresAt: due + 8_000 };
  const authorize = (clip, from = sender) => request({ type: "authorize-focus-audio", cue: clip }, false, from);
  assert.equal(await authorize(cue, { ...sender, url: chrome.runtime.getURL("popup.html") }), false);
  assert.equal(await authorize(cue, { ...sender, id: "another-extension" }), false);
  assert.equal(await authorize(cue), true);
  assert.equal(await authorize(cue), false);
  state.reminderReceipt.authorized = [];
  assert.equal(await authorize({ ...cue, expiresAt: due }), false);
  state.reminderReceipt = { endsAt, minutes: [], authorized: [] };
  assert.equal(await authorize(cue), false);
  state.reminderReceipt.minutes.push(1);
  state.reminderMode = "off";
  assert.equal(await authorize(cue), false);
  state.reminderMode = "voice";
  await request({ type: "disable", takeBreak: false });
  assert.equal(await authorize(cue), false);
});

test("concurrent popup and companion extensions share one persisted deadline and preserve settings", async (t) => {
  const endsAt = Date.now() + 120_001;
  const preset = { id: "saved", name: "Saved", workMinutes: 42, breakMinutes: 13 };
  const { chrome, request, state, start, alarms, badges } = workerFixture(t, {
    enabled: true, phase: "work", workMinutes: 42, breakMinutes: 13, endsAt, presets: [preset],
    reminderMode: "voice", reminderReceipt: { endsAt, minutes: [3], authorized: [3] },
  });
  await start();
  const popup = { id: chrome.runtime.id, url: chrome.runtime.getURL("popup.html") };
  const companion = { url: "https://breaklock-two.vercel.app/?app=1" };
  const command = { type: "extend-focus", endsAt, minutes: 50 };
  assert.equal((await request(command, true, { url: "https://example.com/" })).error, "rejected");
  assert.equal((await request(command, false, { id: chrome.runtime.id, url: "https://example.com/" })).rejected, true);
  const results = await Promise.all([request(command, false, popup), request(command, true, companion)]);
  assert.equal(results.filter((result) => !result.rejected).length, 1);
  assert.equal(state.endsAt, endsAt + 300_000);
  assert.equal(state.focusExtended, true);
  assert.equal(state.workMinutes, 42);
  assert.equal(state.breakMinutes, 13);
  assert.deepEqual(state.presets, [preset]);
  assert.equal(alarms.get("phase").scheduledTime, state.endsAt);
  assert.equal(alarms.get("focus-reminder-1").scheduledTime, state.endsAt - 60_000);
  assert.equal(alarms.has("focus-reminder-3"), false);
  assert.deepEqual(state.reminderReceipt, { endsAt: state.endsAt, minutes: [3], authorized: [3] });
  assert.match(badges.at(-1), /^\d+m$/);
  assert.ok(parseInt(badges.at(-1), 10) >= 7);
  await start();
  assert.equal((await request({ type: "get" })).endsAt, state.endsAt);
  assert.equal((await request({ type: "extend-focus", endsAt: state.endsAt }, false, popup)).rejected, true);
});

test("onboarding only opens once on install and never on updates or startup", async (t) => {
  const { chrome, events, state, start } = workerFixture(t);
  const opened = [];
  chrome.tabs.create = async ({ url }) => opened.push(url);
  await start();
  await events.installed({ reason: "update" });
  await events.installed({ reason: "chrome_update" });
  await events.startup();
  assert.deepEqual(opened, []);
  await Promise.all([events.installed({ reason: "install" }), events.installed({ reason: "install" })]);
  await start();
  await events.startup();
  assert.deepEqual(opened, [chrome.runtime.getURL("welcome.html")]);
  assert.equal(state.welcomeOpened, true);
  assert.equal(state.enabled, false);
  assert.equal(state.phase, "off");
  assert.equal(state.setupAcknowledgedVersion, undefined);
});

test("welcome Start validates sender, setup version, and durations, then commits once", async (t) => {
  const preset = { id: "saved", name: "Saved", workMinutes: 24, breakMinutes: 6 };
  const { chrome, state, request, start } = workerFixture(t, {
    workMinutes: 31, breakMinutes: 14, allowHosts: ["allowed.example"], presets: [preset],
    reminderMode: "voice", setupAcknowledgedVersion: "1.3.24",
  });
  await start("1.4.0");
  const sender = { id: chrome.runtime.id, frameId: 0, url: chrome.runtime.getURL("welcome.html") };
  const command = { type: "welcome-start", durations: { workMinutes: 45, breakMinutes: 12 }, version: "1.4.0" };
  assert.equal((await request(command, true, { url: "https://breaklock-two.vercel.app" })).error, "rejected");
  assert.equal((await request(command, false, { ...sender, url: "https://example.com/" })).error, "rejected");
  assert.equal((await request(command, false, { ...sender, frameId: 1 })).error, "rejected");
  assert.match((await request({ ...command, version: "1.3.24" }, false, sender)).error, /Confirm/);
  assert.match((await request({ ...command, durations: { workMinutes: -1, breakMinutes: 12 } }, false, sender)).error, /durations/);
  assert.equal(state.setupAcknowledgedVersion, "1.3.24");
  assert.equal((await request({ type: "get" })).phase, "off");

  const [first, repeated] = await Promise.all([request(command, false, sender), request(command, false, sender)]);
  assert.equal(first.phase, "work");
  assert.match(repeated.error, /already started/);
  assert.equal(first.endsAt, state.endsAt);
  assert.equal(first.workMinutes, 45);
  assert.equal(first.breakMinutes, 12);
  assert.equal(first.setupRequiredVersion, null);
  assert.equal(state.setupAcknowledgedVersion, "1.4.0");
  assert.deepEqual(state.allowHosts, ["allowed.example"]);
  assert.deepEqual(state.presets, [preset]);
  assert.equal(state.reminderMode, "voice");
  await request({ type: "disable", takeBreak: false });
  assert.match((await request(command, false, sender)).error, /already started/);
  assert.equal((await request({ type: "get" })).phase, "off");
});

test("updating with no reminder preference schedules Voice and keeps all explicit mode choices", async (t) => {
  const endsAt = Date.now() + 600_000;
  const { chrome, events, request, start, state, alarms } = workerFixture(t, {
    enabled: true, phase: "work", endsAt, setupAcknowledgedVersion: "1.3.24",
  });
  await start("1.4.0");
  const sender = { id: chrome.runtime.id, frameId: 0, url: chrome.runtime.getURL("settings.html") };
  const read = () => request({ type: "reminder-get" }, false, sender);
  await events.installed({ reason: "update" });
  assert.deepEqual(await read(), { mode: "voice", voice: "eryn" });
  assert.equal(Object.hasOwn(state, "reminderMode"), false);
  for (const minutes of [3, 1]) {
    assert.equal(alarms.get(`focus-reminder-${minutes}`).scheduledTime, endsAt - minutes * 60_000);
  }

  for (const mode of ["off", "sound", "voice"]) {
    assert.deepEqual(await request({ type: "reminder-set", mode }, false, sender), { mode, voice: "eryn" });
    await events.installed({ reason: "update" });
    assert.deepEqual(await read(), { mode, voice: "eryn" });
    assert.equal(alarms.has("focus-reminder-3"), mode !== "off");
  }
  assert.equal(state.endsAt, endsAt);
});

function workerFixture(t, state = {}) {
  const injections = [];
  const releases = [];
  const events = {};
  const alarms = new Map();
  const badges = [];
  const event = (name) => ({ addListener(callback) { events[name] = callback; } });
  const fail = async () => { throw new Error("Browser API unavailable"); };
  const chrome = {
    action: {
      setBadgeText: async ({ text }) => { badges.push(text); },
      setBadgeBackgroundColor: async () => {},
      setTitle: async () => {},
    },
    notifications: { create: fail, clear: fail },
    alarms: {
      onAlarm: event("alarm"),
      get: async (name) => alarms.get(name),
      create: async (name, { when }) => alarms.set(name, { name, scheduledTime: when }),
      clear: async (name) => alarms.delete(name),
    },
    storage: { local: {
      get: async (keys) => Object.fromEntries(keys.map((key) => [key, state[key]])),
      set: async (updates) => Object.assign(state, updates),
    } },
    tabs: {
      onUpdated: event("updated"),
      query: async () => tabs,
      get: async (id) => tabs.find((tab) => tab.id === id),
      sendMessage: async (id, message) => {
        releases.push({ id, message });
        if (id === 5) await fail();
      },
    },
    scripting: { executeScript: async ({ target, files }) => {
      injections.push({ ...target, files });
      if (target.tabId === 5 && target.allFrames) await fail();
    } },
    runtime: {
      id: "test-extension", getURL: (path = "") => `chrome-extension://test-extension/${path}`,
      onMessage: event("message"), onMessageExternal: event("external"),
      onInstalled: event("installed"), onStartup: event("startup"),
    },
  };
  globalThis.chrome = chrome;
  t.after(() => { delete globalThis.chrome; });

  return {
    state, injections, releases, events, chrome, alarms, badges,
    async start(version = "1.3.19") {
      chrome.runtime.getManifest = () => ({ version });
      await import(`./background.js?worker=${++workerInstance}`);
    },
    request(message, external = false, sender = {}) {
      return new Promise((resolve) => events[external ? "external" : "message"](message, sender, resolve));
    },
  };
}

test("a break still injects and unlocks when badge and notification APIs fail", async (t) => {
  const { chrome, injections, releases, events, start } = workerFixture(t);
  chrome.action.setBadgeText = async () => { throw new Error("Badge API unavailable"); };
  await start();
  const get = () => new Promise((resolve) => events.message({ type: "get" }, {}, resolve));
  await get(); // Wait for the service worker's startup sync.
  await globalThis.chrome.storage.local.set({
    phase: "work", enabled: true, endsAt: Date.now() - 1,
    workMinutes: 30, breakMinutes: 15, allowHosts: ["allowed.example"],
  });
  assert.equal((await get()).phase, "break");
  const files = ["overlay-policy.js", "content.js"];
  assert.deepEqual(injections, [
    { tabId: 1, allFrames: true, files },
    { tabId: 5, allFrames: true, files },
    { tabId: 5, files },
  ]);

  const frameContext = (tab, fields = {}) => new Promise((resolve) => events.message(
    { type: "breaklock-frame-context" }, { id: globalThis.chrome.runtime.id, frameId: 2, tab, ...fields }, resolve,
  ));
  assert.deepEqual(await frameContext(tabs[0]), { url: tabs[0].url });
  assert.equal(await frameContext(tabs[2]), null);
  assert.equal(await frameContext(tabs[3]), null);
  assert.equal(await frameContext(tabs[0], { frameId: 0 }), null);

  await globalThis.chrome.storage.local.set({ endsAt: Date.now() - 1 });
  assert.equal((await get()).phase, "work");
  assert.ok(releases.some(({ id, message }) => id === 1 && message.type === "release"));
  assert.ok(releases.some(({ id, message }) => id === 5 && message.type === "release"));
});

const webSender = {
  origin: "https://breaklock-two.vercel.app",
  url: "https://breaklock-two.vercel.app/?app=1",
};

test("both Start paths require an explicit acknowledgment for the installed version", async (t) => {
  const previousVersion = "1.3.18";
  const installedVersion = "1.3.19";
  const { state, start, request } = workerFixture(t);
  await start(installedVersion);

  const enable = { type: "enable" };
  const acknowledge = (version) => ({ type: "acknowledge-setup", version });
  for (const external of [false, true]) {
    const blocked = await request({ ...enable, acknowledged: true }, external, webSender);
    assert.equal(blocked.rejected, true);
    assert.equal(blocked.phase, "off");
    assert.equal(blocked.setupRequiredVersion, installedVersion);
  }
  assert.equal((await request(acknowledge(previousVersion))).setupRequiredVersion, installedVersion);
  assert.deepEqual(await request(acknowledge(installedVersion), true, { url: "https://elsewhere.example/" }), {
    error: "rejected",
  });
  assert.equal(state.setupAcknowledgedVersion, undefined);

  const confirmed = await request(acknowledge(installedVersion), true, webSender);
  assert.equal(confirmed.setupRequiredVersion, null);
  assert.equal(confirmed.phase, "off");
  assert.equal(state.setupAcknowledgedVersion, installedVersion);
  await start(installedVersion); // A worker restart still reads this version's acknowledgment.
  assert.equal((await request({ type: "get" })).setupRequiredVersion, null);
  assert.equal((await request(enable)).phase, "work");
  await request({ type: "disable", takeBreak: false });
  assert.equal((await request(enable, true, webSender)).phase, "work");
});

test("a version update preserves work in progress and gates only the next session", async (t) => {
  const { state, start, request } = workerFixture(t, {
    enabled: true,
    phase: "work",
    endsAt: Date.now() + 120_000,
    setupAcknowledgedVersion: "1.3.18",
  });
  const deadline = state.endsAt;
  await start();
  const current = await request({ type: "get" });
  assert.equal(current.phase, "work");
  assert.equal(current.endsAt, deadline);
  assert.equal(current.setupRequiredVersion, "1.3.19");
  assert.equal((await request({ type: "enable" })).endsAt, deadline);
  const continued = await request({ type: "disable", takeBreak: true });
  assert.equal(continued.phase, "break");
  assert.equal(continued.setupRequiredVersion, "1.3.19");
  state.endsAt = Date.now() - 1;
  assert.equal((await request({ type: "enable" }, true, webSender)).rejected, true);
  assert.equal(state.phase, "off");
  assert.equal(state.setupAcknowledgedVersion, "1.3.18");
  assert.equal(state.setupRequiredVersion, undefined);
});

test("frame authorization uses the live tab and invalidates cached context on navigation", async (t) => {
  const { chrome, events, releases, start, request } = workerFixture(t);
  await start();
  const sender = {
    id: chrome.runtime.id, frameId: 2, documentLifecycle: "active",
    tab: { id: 1, url: "https://stale.example/" },
  };
  const message = { type: "breaklock-frame-context" };
  assert.deepEqual(await request(message, false, sender), { url: "https://blocked.example" });
  assert.equal(await request(message, false, { ...sender, documentLifecycle: "cached" }), null);
  chrome.tabs.get = async () => ({ url: "https://blocked.example", pendingUrl: "https://allowed.example" });
  assert.deepEqual(await request(message, false, sender), {
    url: "https://blocked.example", pendingUrl: "https://allowed.example",
  });
  chrome.tabs.get = async () => ({ url: "https://blocked.example", pendingUrl: "chrome://version/" });
  assert.equal(await request(message, false, sender), null);
  events.updated(1, { status: "loading" }, sender.tab);
  assert.deepEqual(releases.at(-1), {
    id: 1,
    message: { type: "breaklock-frame-context-invalidated", url: sender.tab.url, pendingUrl: undefined },
  });
});

test("concurrent Open App requests reuse the worker's pending window and matching committed tabs", async (t) => {
  const { chrome, start, request } = workerFixture(t);
  const windows = [];
  const focused = [];
  const active = [];
  let created = 0;
  chrome.windows = {
    getAll: async () => windows,
    update: async (id, properties) => { focused.push({ id, properties }); },
    create: async (properties) => {
      assert.equal(properties.url, "https://breaklock-two.vercel.app/?app=1");
      created += 1;
      const win = { id: 23, tabs: [{ id: 42, status: "loading", url: "about:blank" }] };
      windows.push(win);
      return win;
    },
  };
  chrome.tabs.update = async (id, properties) => { active.push({ id, properties }); };
  await start();
  const open = { type: "open-app" };
  const popup = { id: chrome.runtime.id };
  await Promise.all([request(open, false, popup), request(open, false, popup)]);
  assert.equal(created, 1);
  assert.deepEqual(focused, [{ id: 23, properties: { focused: true } }]);
  windows[0].tabs[0] = { id: 42, url: "https://breaklock-two.vercel.app/?from=toolbar&app=%31#session" };
  await request(open, false, popup);
  assert.equal(created, 1);
  assert.deepEqual(active, [{ id: 42, properties: { active: true } }]);
  windows[0].tabs[0] = {
    id: 42, url: "https://breaklock-two.vercel.app/", status: "loading",
    pendingUrl: "https://breaklock-two.vercel.app/?from=toolbar&app=%221%22#session",
  };
  await Promise.all([request(open, false, popup), request(open, false, popup)]);
  windows[0].tabs[0] = { id: 42, url: windows[0].tabs[0].pendingUrl, status: "complete" };
  await request(open, false, popup);
  assert.equal(created, 1);
  assert.deepEqual(active.map(({ id }) => id), [42, 42, 42, 42]);
  assert.deepEqual(await request(open, true, webSender), { error: "rejected" });
});
