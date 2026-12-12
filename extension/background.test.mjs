import assert from "node:assert/strict";
import test from "node:test";
import { REVIEW_URL } from "./reviews.js";
import { isProtectedBrowserPage } from "./guard.js";

const tabs = [
  { id: 1, url: "https://blocked.example" },
  { id: 2, url: "https://allowed.example" },
  { id: 3, url: "chrome://version/" },
  { id: 4, url: "https://chromewebstore.google.com/" },
  { id: 5, url: "https://another.example" },
];

let workerInstance = 0;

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

function workerFixture(t, state = {}) {
  const injections = [];
  const releases = [];
  const events = {};
  const event = (name) => ({ addListener(callback) { events[name] = callback; } });
  const fail = async () => { throw new Error("Browser API unavailable"); };
  const chrome = {
    action: { setBadgeText: fail },
    notifications: { create: fail, clear: fail },
    alarms: { onAlarm: event("alarm"), get: async () => null, create: async () => {} },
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
      id: "test-extension", getURL: () => "chrome-extension://test-extension/",
      onMessage: event("message"), onMessageExternal: event("external"),
      onInstalled: event("installed"), onStartup: event("startup"),
    },
  };
  globalThis.chrome = chrome;
  t.after(() => { delete globalThis.chrome; });

  return {
    state, injections, releases, events, chrome,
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
  const { injections, releases, events, start } = workerFixture(t);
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
