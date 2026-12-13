/* global chrome */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { dismissFirstRun } from "../scripts/extension-browser-fixture.mjs";
import { authorizeReminder, claimReminder, extendedReminderReceipt, scheduleReminders } from "./reminders.js";

test("focus alarms are opt-in, bounded to reached thresholds and claimed once across restarts", async (t) => {
  const saved = {};
  const alarms = new Map();
  globalThis.chrome = {
    storage: { local: { get: async () => saved, set: async (value) => Object.assign(saved, value) } },
    alarms: {
      get: async (id) => alarms.get(id),
      create: async (name, { when }) => alarms.set(name, { name, scheduledTime: when }),
      clear: async (id) => alarms.delete(id),
    },
  };
  t.after(() => { delete globalThis.chrome; });
  const short = { phase: "work", workMinutes: 2, endsAt: 120_000 };
  await scheduleReminders(short, 0);
  assert.equal(alarms.size, 0);
  saved.reminderMode = "voice";
  await scheduleReminders(short, 0);
  assert.deepEqual([...alarms.keys()], ["focus-reminder-1"]);
  const one = alarms.get("focus-reminder-1");
  assert.equal(await claimReminder(short, one, 59_999), null);
  assert.equal(await claimReminder(short, one, 90_000), null);
  assert.equal((await claimReminder(short, one, 60_001)).mode, "voice");
  const restarted = await import("./reminders.js?restarted");
  assert.equal(await restarted.claimReminder(short, one, 60_002), null);
  await restarted.scheduleReminders(short, 65_000);
  assert.equal(alarms.size, 0);
  await scheduleReminders({ ...short, workMinutes: 1, endsAt: 60_000 }, 0);
  assert.equal(alarms.size, 0);
  const longer = { phase: "work", workMinutes: 5, endsAt: 300_000 };
  saved.reminderMode = "sound";
  await scheduleReminders(longer, 0);
  assert.deepEqual([...alarms.keys()].sort(), ["focus-reminder-1", "focus-reminder-3"]);
  const three = alarms.get("focus-reminder-3");
  assert.equal((await claimReminder(longer, three, three.scheduledTime)).mode, "sound");
  await scheduleReminders({ phase: "off" }, 120_002);
  assert.equal(alarms.size, 0);
  assert.equal(await claimReminder({ phase: "off" }, three, 120_002), null);
  const next = { ...longer, endsAt: 600_000 };
  await scheduleReminders(next, 429_000);
  assert.deepEqual([...alarms.keys()], ["focus-reminder-1"]);
  assert.equal(await claimReminder(next, { name: three.name, scheduledTime: 420_000 }, 429_000), null);
});

const nativeOptions = { skip: process.env.BREAKLOCK_NATIVE_REMINDERS !== "1", timeout: 60_000 };

test("extension invalidates old alarms and pending playback but carries forward authorized cues", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 120_000 });
  const saved = { phase: "work", enabled: true, workMinutes: 5, endsAt: 300_000, reminderMode: "voice" };
  const alarms = new Map();
  globalThis.chrome = {
    storage: { local: { get: async () => saved, set: async (value) => Object.assign(saved, value) } },
    alarms: {
      get: async (name) => alarms.get(name),
      create: async (name, { when }) => alarms.set(name, { name, scheduledTime: when }),
      clear: async (name) => alarms.delete(name),
    },
  };
  t.after(() => { delete globalThis.chrome; });
  const three = { name: "focus-reminder-3", scheduledTime: 120_000 };
  const one = { name: "focus-reminder-1", scheduledTime: 240_000 };
  const played = await claimReminder(saved, three);
  assert.equal(await authorizeReminder(played), true);
  t.mock.timers.setTime(240_000);
  const pending = await claimReminder(saved, one);
  assert.ok(pending);
  const reminderReceipt = await extendedReminderReceipt(saved.endsAt, 600_000);
  Object.assign(saved, { endsAt: 600_000, focusExtended: true, reminderReceipt, reminderMode: "sound" });
  assert.equal(await authorizeReminder(pending), false);
  assert.equal(await claimReminder(saved, one), null);
  await scheduleReminders(saved);
  assert.deepEqual([...alarms.values()], [{ name: one.name, scheduledTime: 540_000 }]);
  t.mock.timers.setTime(540_000);
  const replacement = await claimReminder(saved, alarms.get(one.name));
  assert.equal(replacement.mode, "sound");
  assert.equal(await authorizeReminder(replacement), true);
  assert.equal(await authorizeReminder(replacement), false);

  Object.assign(saved, { endsAt: 840_000, workMinutes: 1, reminderReceipt: null });
  await scheduleReminders(saved);
  assert.deepEqual([...alarms.entries()].sort().map(([name, alarm]) => [name, alarm.scheduledTime]),
    [[one.name, 780_000], [three.name, 660_000]]);
});

async function audioBrowser(t) {
  const profile = await mkdtemp(join(tmpdir(), "breaklock-audio-"));
  const source = process.env.BREAKLOCK_EXTENSION_DIR ?? fileURLToPath(new URL(".", import.meta.url));
  let context;
  let fresh = true;
  t.after(async () => {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  });
  return async function launch() {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined, headless: true,
      ignoreDefaultArgs: ["--disable-extensions"], args: [`--disable-extensions-except=${source}`, `--load-extension=${source}`],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 8_000 });
    if (fresh) {
      fresh = false;
      await dismissFirstRun(context, worker);
    }
    return { context, worker, openPopup: async () => {
      const popup = await context.newPage();
      await popup.goto(new URL("popup.html", worker.url()).href);
      await popup.evaluate(() => chrome.runtime.sendMessage({
        type: "acknowledge-setup", version: chrome.runtime.getManifest().version,
      }));
      await popup.reload();
      await popup.getByRole("combobox", { name: "Focus reminder" }).waitFor();
      return popup;
    } };
  };
}

async function watchPlayback(worker) {
  await worker.evaluate(() => {
    globalThis.focusAudioResults = [];
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = async (message) => {
      if (message?.target !== "focus-audio") return send(message);
      try {
        const response = await send(message);
        globalThis.focusAudioResults.push({ message, response });
        return response;
      } catch (error) {
        globalThis.focusAudioResults.push({ message, response: { error: error.message } });
        throw error;
      }
    };
  });
}

async function prepareCue(worker, popup, mode, minutes) {
  const { endsAt, due } = await worker.evaluate((threshold) => {
    const due = Date.now() + 3_000;
    const endsAt = due + threshold * 60_000;
    return chrome.storage.local.set({
      phase: "work", enabled: true, workMinutes: threshold + 1, endsAt,
    }).then(() => ({ endsAt, due }));
  }, minutes);
  await popup.getByRole("combobox", { name: "Focus reminder" }).selectOption(mode);
  await popup.locator("#reminder-mode:enabled").waitFor();
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get(["reminderMode"])).reminderMode), mode);
  const alarm = await worker.evaluate((name) => chrome.alarms.get(name), `focus-reminder-${minutes}`);
  assert.equal(alarm?.scheduledTime, mode === "off" ? undefined : due);
  return { endsAt, due };
}

test("native Chrome plays both voice cues and the chime with the popup closed", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  const { worker, context, openPopup } = await launch();
  await watchPlayback(worker);
  await worker.evaluate(() => chrome.windows.create({ url: "about:blank" }));
  await context.newPage();
  for (const [mode, minutes] of [["sound", 1], ["voice", 3], ["voice", 1]]) {
    const popup = await openPopup();
    const { endsAt } = await prepareCue(worker, popup, mode, minutes);
    await popup.close();
    const matching = await worker.evaluate(async (sessionEnd) => {
      const deadline = Date.now() + 12_000;
      while (Date.now() < deadline) {
        const results = globalThis.focusAudioResults.filter(({ message }) => message.endsAt === sessionEnd);
        if (results.length) return results;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return [];
    }, endsAt);
    assert.deepEqual(matching.map(({ message, response }) => [message.mode, message.minutes, response]),
      [[mode, minutes, { played: true }]]);
    const result = await worker.evaluate(async () => ({
      receipt: (await chrome.storage.local.get(["reminderReceipt"])).reminderReceipt,
      contextCount: (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length,
    }));
    assert.deepEqual(result, { receipt: { endsAt, minutes: [minutes], authorized: [minutes] }, contextCount: 1 });
  }
  assert.equal(await worker.evaluate(() => globalThis.focusAudioResults.length), 3);
});

test("native Chrome stays silent by default, after Stop, and after restarting past a cue", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  const { context, worker, openPopup } = await launch();
  await watchPlayback(worker);
  let popup = await openPopup();
  assert.equal(await popup.getByRole("combobox", { name: "Focus reminder" }).inputValue(), "off");
  const silent = await prepareCue(worker, popup, "off", 1);
  const canceled = await prepareCue(worker, popup, "sound", 1);
  const stopped = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "disable", takeBreak: false }));
  assert.equal(stopped.phase, "off");
  assert.equal(await worker.evaluate(() => chrome.alarms.get("focus-reminder-1")), undefined);
  await popup.close();
  await delay(Math.max(silent.due, canceled.due) - Date.now() + 250);
  assert.deepEqual(await worker.evaluate(() => globalThis.focusAudioResults), []);
  assert.deepEqual(await worker.evaluate(() => chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })), []);

  popup = await openPopup();
  const expired = await prepareCue(worker, popup, "voice", 1);
  await context.close();
  await delay(expired.due - Date.now() + 9_000);
  const restarted = await launch();
  popup = await restarted.openPopup();
  assert.equal(await popup.getByRole("combobox", { name: "Focus reminder" }).inputValue(), "voice");
  const state = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
  assert.equal(state.phase, "work");
  assert.equal(state.endsAt, expired.endsAt);
  const afterRestart = await restarted.worker.evaluate(async () => ({
    receipt: (await chrome.storage.local.get(["reminderReceipt"])).reminderReceipt,
    contexts: await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }),
    alarm: await chrome.alarms.get("focus-reminder-1"),
  }));
  assert.deepEqual(afterRestart, { receipt: undefined, contexts: [], alarm: undefined });
});

test("native Chrome extends once, moves reminders and the break, and persists the deadline across restarts", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  const { context, worker, openPopup } = await launch();
  await watchPlayback(worker);
  const popup = await openPopup();
  const button = popup.getByRole("button", { name: "+5 min", exact: true });
  assert.equal(await button.isVisible(), false);

  const original = await prepareCue(worker, popup, "voice", 3);
  await button.click();
  await button.waitFor({ state: "hidden" });
  const extended = original.endsAt + 300_000;
  const duplicate = await popup.evaluate((endsAt) => chrome.runtime.sendMessage({ type: "extend-focus", endsAt }), extended);
  assert.equal(duplicate.rejected, true);
  assert.equal(duplicate.endsAt, extended);
  assert.deepEqual(await worker.evaluate(async () => {
    const phaseAlarm = await chrome.alarms.get("phase");
    const three = await chrome.alarms.get("focus-reminder-3");
    const one = await chrome.alarms.get("focus-reminder-1");
    const badge = await chrome.action.getBadgeText({});
    const expectedBadge = String(Math.ceil((phaseAlarm.scheduledTime - Date.now()) / 60_000));
    return { phase: phaseAlarm.scheduledTime, three: three.scheduledTime, one: one.scheduledTime, badgeMatches: badge === expectedBadge };
  }), { phase: extended, three: extended - 180_000, one: extended - 60_000, badgeMatches: true });
  await delay(original.due - Date.now() + 250);
  assert.deepEqual(await worker.evaluate(() => globalThis.focusAudioResults), []);
  await popup.close();

  const blank = await context.newPage();
  const cdp = await context.newCDPSession(blank);
  try {
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers");
    const deadline = Date.now() + 5_000;
    let running = true;
    while (running && Date.now() < deadline) {
      const { targetInfos } = await cdp.send("Target.getTargets");
      running = targetInfos.some(({ type, url }) => type === "service_worker" && url === worker.url());
      if (running) await delay(50);
    }
    assert.equal(running, false);
    const reopened = await openPopup();
    assert.equal((await reopened.evaluate(() => chrome.runtime.sendMessage({ type: "get" }))).endsAt, extended);
    assert.equal(await reopened.getByRole("button", { name: "+5 min", exact: true }).isVisible(), false);
    await reopened.close();
  } finally {
    await cdp.detach();
  }

  await context.close();
  const restarted = await launch();
  const restored = await restarted.openPopup();
  const restoredState = await restored.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
  assert.equal(restoredState.endsAt, extended);
  assert.equal(restoredState.focusExtended, true);
  assert.equal(await restored.getByRole("button", { name: "+5 min", exact: true }).isVisible(), false);
  const shortEnd = await restarted.worker.evaluate(async () => {
    const endsAt = Date.now() + 2_500;
    await chrome.storage.local.set({ phase: "work", endsAt, focusExtended: false, workMinutes: 1 });
    return endsAt;
  });
  const sound = restored.getByRole("combobox", { name: "Focus reminder" });
  await sound.selectOption("sound");
  await restored.locator("#reminder-mode:enabled").waitFor();
  await restored.getByRole("button", { name: "+5 min", exact: true }).click();
  await delay(shortEnd - Date.now() + 250);
  const active = await restored.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
  assert.equal(active.phase, "work");
  assert.equal(active.endsAt, shortEnd + 300_000);
  assert.equal(active.workMinutes, 1);
  assert.equal(await restarted.worker.evaluate(async () => (await chrome.alarms.get("focus-reminder-3")).scheduledTime),
    active.endsAt - 180_000);
});
