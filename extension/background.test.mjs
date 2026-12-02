import assert from "node:assert/strict";
import test from "node:test";

test("a break still injects and unlocks when badge and notification APIs fail", async (t) => {
  const tabs = [
    { id: 1, url: "https://blocked.example" },
    { id: 2, url: "https://allowed.example" },
    { id: 3, url: "chrome://version/" },
    { id: 4, url: "https://chromewebstore.google.com/" },
    { id: 5, url: "https://another.example" },
  ];
  const state = {};
  const injections = [];
  const releases = [];
  const events = {};
  const event = (name) => ({ addListener(callback) { events[name] = callback; } });
  const fail = async () => { throw new Error("Browser API unavailable"); };
  globalThis.chrome = {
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
  t.after(() => { delete globalThis.chrome; });
  await import("./background.js");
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
