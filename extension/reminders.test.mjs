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
import { reminderClip } from "./reminder-clips.js";
import { authorizeReminder, claimReminder, extendedReminderReceipt, scheduleReminders } from "./reminders.js";

test("explicit Off suppresses alarms and default Voice only claims applicable cues once", async (t) => {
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
  saved.reminderMode = "off";
  await scheduleReminders(short, 0);
  assert.equal(alarms.size, 0);
  delete saved.reminderMode;
  await scheduleReminders(short, 0);
  assert.deepEqual([...alarms.keys()], ["focus-reminder-1"]);
  const one = alarms.get("focus-reminder-1");
  assert.equal(await claimReminder(short, one, 59_999), null);
  assert.equal(await claimReminder(short, one, 90_000), null);
  const legacy = await claimReminder(short, one, 60_001);
  assert.equal(legacy.mode, "voice");
  assert.equal(legacy.voice, "eryn");
  assert.equal(reminderClip(legacy.mode, legacy.minutes, legacy.voice), "eryn-one");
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

test("both scheduled cues resolve to the selected bundled voice after worker restart", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 120_000 });
  const saved = { phase: "work", enabled: true, workMinutes: 5, endsAt: 300_000, reminderMode: "voice" };
  globalThis.chrome = { storage: { local: { get: async () => saved, set: async (update) => Object.assign(saved, update) } } };
  t.after(() => { delete globalThis.chrome; });
  const restarted = await import("./reminders.js?voice-restarted");
  for (const voice of [undefined, "eryn", "benjamin", "serena"]) {
    saved.reminderVoice = voice;
    if (voice === undefined) delete saved.reminderMode;
    else saved.reminderMode = "voice";
    const expectedVoice = voice ?? "eryn";
    saved.reminderReceipt = null;
    for (const [minutes, when] of [[3, 120_000], [1, 240_000]]) {
      t.mock.timers.setTime(when);
      const alarm = { name: `focus-reminder-${minutes}`, scheduledTime: when };
      const cue = await restarted.claimReminder(saved, alarm);
      assert.equal(cue.voice, expectedVoice);
      assert.equal(reminderClip(cue.mode, cue.minutes, cue.voice), `${expectedVoice}-${minutes === 3 ? "three" : "one"}`);
      assert.equal(await restarted.authorizeReminder({ ...cue, mode: undefined }), false);
      assert.equal(await restarted.authorizeReminder(cue), true);
      assert.equal(await claimReminder(saved, alarm), null);
    }
  }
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
      await popup.locator("#phase").waitFor();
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

async function openSettings(popup) {
  const settings = await popup.context().newPage();
  await settings.goto(new URL("settings.html", popup.url()).href);
  await settings.locator("[data-reminder]:enabled").waitFor();
  return settings;
}

async function selectMode(popup, mode, voice) {
  const settings = await openSettings(popup);
  const radio = settings.locator(`input[name=reminder][value=${mode}]`);
  if (await radio.isChecked()) await radio.dispatchEvent("change");
  else await radio.check();
  await settings.getByText("Reminder preference saved.", { exact: true }).waitFor();
  if (voice) {
    const picker = settings.getByRole("combobox", { name: "Reminder voice" });
    if (await picker.inputValue() !== voice) {
      await picker.selectOption(voice);
      await settings.getByText("Reminder voice saved.", { exact: true }).waitFor();
    }
  }
  await settings.close();
}

async function savedMode(popup) {
  const settings = await openSettings(popup);
  const value = await settings.locator("input[name=reminder]:checked").inputValue();
  await settings.close();
  return value;
}

async function prepareCue(worker, popup, mode, minutes, voice) {
  const { endsAt, due } = await worker.evaluate((threshold) => {
    const due = Date.now() + 3_000;
    const endsAt = due + threshold * 60_000;
    return chrome.storage.local.set({
      phase: "work", enabled: true, workMinutes: threshold + 1, endsAt,
    }).then(() => ({ endsAt, due }));
  }, minutes);
  await selectMode(popup, mode, voice);
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get(["reminderMode"])).reminderMode), mode);
  const alarm = await worker.evaluate((name) => chrome.alarms.get(name), `focus-reminder-${minutes}`);
  assert.equal(alarm?.scheduledTime, mode === "off" ? undefined : due);
  return { endsAt, due };
}

test("native Chrome plays all six voice cues and both sound patterns offline with the popup closed", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  const { worker, context, openPopup } = await launch();
  await watchPlayback(worker);
  await worker.evaluate(() => chrome.windows.create({ url: "about:blank" }));
  await context.newPage();
  await context.setOffline(true);
  const cues = [["sound", 3], ["sound", 1], ...["eryn", "benjamin", "serena"].flatMap((voice) =>
    [3, 1].map((minutes) => ["voice", minutes, voice]))];
  for (const [mode, minutes, voice] of cues) {
    const popup = await openPopup();
    const { endsAt } = await prepareCue(worker, popup, mode, minutes, voice);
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
    assert.deepEqual(matching.map(({ message, response }) => [message.mode, message.minutes, message.voice, response]),
      [[mode, minutes, voice, { played: true }]]);
    const result = await worker.evaluate(async () => ({
      receipt: (await chrome.storage.local.get(["reminderReceipt"])).reminderReceipt,
      contextCount: (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length,
    }));
    assert.deepEqual(result, { receipt: { endsAt, minutes: [minutes], authorized: [minutes] }, contextCount: 1 });
  }
  assert.equal(await worker.evaluate(() => globalThis.focusAudioResults.length), cues.length);
});

test("native Chrome schedules and plays both default Eryn cues without saving a preference", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  let browser = await launch();
  const popup = await browser.openPopup();
  const settings = await openSettings(popup);
  assert.equal(await settings.locator("input[name=reminder]:checked").inputValue(), "voice");
  assert.equal(await settings.getByRole("combobox", { name: "Reminder voice" }).inputValue(), "eryn");
  await settings.close();
  const start = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "enable" }));
  assert.equal(start.phase, "work");
  assert.deepEqual(await browser.worker.evaluate(async () => Promise.all([3, 1].map(async (minutes) =>
    (await chrome.alarms.get(`focus-reminder-${minutes}`)).scheduledTime))),
  [start.endsAt - 180_000, start.endsAt - 60_000]);
  await popup.close();

  for (const minutes of [3, 1]) {
    // Save a session shortly before its cue and reopen the same profile.
    const endsAt = await browser.worker.evaluate(async (threshold) => {
      const deadline = Date.now() + 5_000 + threshold * 60_000;
      await chrome.storage.local.set({ endsAt: deadline, workMinutes: threshold + 1 });
      return deadline;
    }, minutes);
    await browser.context.close();
    browser = await launch();
    await watchPlayback(browser.worker);
    const result = await browser.worker.evaluate(async (deadline) => {
      const stopAt = Date.now() + 12_000;
      while (Date.now() < stopAt) {
        const found = globalThis.focusAudioResults.find(({ message }) => message.endsAt === deadline);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return null;
    }, endsAt);
    assert.deepEqual(result && [result.message.mode, result.message.voice, result.message.minutes, result.response],
      ["voice", "eryn", minutes, { played: true }]);
    assert.deepEqual(await browser.worker.evaluate(() => chrome.storage.local.get(["reminderMode", "reminderVoice"])), {});
  }
});

test("native Chrome stays silent with explicit Off, after Stop, and after restarting past a cue", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  const { context, worker, openPopup } = await launch();
  await watchPlayback(worker);
  let popup = await openPopup();
  assert.equal(await savedMode(popup), "voice");
  const silent = await prepareCue(worker, popup, "off", 1);
  assert.equal(await savedMode(popup), "off");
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
  assert.equal(await savedMode(popup), "voice");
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
    const expectedBadge = `${Math.ceil((phaseAlarm.scheduledTime - Date.now()) / 60_000)}m`;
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
  await selectMode(restored, "sound");
  await restored.getByRole("button", { name: "+5 min", exact: true }).click();
  await delay(shortEnd - Date.now() + 250);
  const active = await restored.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
  assert.equal(active.phase, "work");
  assert.equal(active.endsAt, shortEnd + 300_000);
  assert.equal(active.workMinutes, 1);
  assert.equal(await restarted.worker.evaluate(async () => (await chrome.alarms.get("focus-reminder-3")).scheduledTime),
    active.endsAt - 180_000);
});

test("native Chrome Settings plays all four bundled previews without overlapping or consuming reminders", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  const { context, worker, openPopup } = await launch();
  const popup = await openPopup();
  const pageOpened = context.waitForEvent("page");
  await popup.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = await pageOpened;
  await settings.addInitScript(() => {
    globalThis.previewAudio = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      globalThis.previewAudio.push(this);
      return play.call(this);
    };
  });
  await settings.reload();
  assert.equal(new URL(settings.url()).pathname, "/settings.html");
  await settings.locator("[data-reminder]:enabled").waitFor();
  assert.equal(await settings.locator("input[value=voice]").isChecked(), true);
  assert.equal(await settings.getByRole("combobox", { name: "Reminder voice" }).inputValue(), "eryn");
  assert.equal(await settings.getByRole("button", { name: /Play preview/ }).count(), 2);
  const start = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "enable" }));
  assert.equal(start.phase, "work");
  const scheduled = () => worker.evaluate(async () => ({
    alarm: (await chrome.alarms.get("focus-reminder-3")).scheduledTime,
    receipt: (await chrome.storage.local.get("reminderReceipt")).reminderReceipt,
  }));
  const before = await scheduled();
  assert.equal(before.alarm, start.endsAt - 180_000);

  for (const [index, mode, minutes, clip, script] of [
    [0, "voice", 3, "eryn-three", "Your break starts in three minutes. Start wrapping up your work."],
    [1, "voice", 1, "eryn-one", "One minute until your break. Finish what you’re doing and get ready to rest."],
    [2, "sound", 3, "chime", "Single chime"],
    [3, "sound", 1, "double-chime", "Double chime"],
  ]) {
    if (index === 2) {
      await settings.locator("input[value=sound]").check();
      assert.equal(await settings.evaluate(() => globalThis.previewAudio[1].paused), true);
    }
    await settings.getByText(script, { exact: mode === "sound" }).waitFor();
    await settings.getByRole("button", { name: new RegExp(`Play preview, ${minutes} minute`) }).click();
    await settings.waitForFunction((i) => globalThis.previewAudio[i]?.currentTime > 0, index);
    const audio = await settings.evaluate(async (i) => {
      const url = globalThis.previewAudio[i].currentSrc;
      const playing = globalThis.previewAudio.filter((element) => !element.paused).length;
      const response = await fetch(url);
      const decoded = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(await response.arrayBuffer());
      return { path: new URL(url).pathname, playing, duration: decoded.duration };
    }, index);
    assert.equal(audio.path, `/audio/${clip}.ogg`);
    assert.equal(audio.playing, 1);
    assert.ok(mode === "voice" ? audio.duration >= 3.5 && audio.duration <= 5.5
      : Math.abs(audio.duration - (minutes === 3 ? 1 : 2)) < 0.15, JSON.stringify(audio));
  }
  await settings.getByRole("button", { name: "Stop preview" }).click();
  assert.equal(await settings.evaluate(() => globalThis.previewAudio.every((audio) => audio.paused)), true);
  await settings.getByRole("button", { name: /Play preview, 1 minute/ }).click();
  await settings.waitForFunction(() => globalThis.previewAudio[4]?.currentTime > 0);
  await settings.locator("input[value=off]").check();
  assert.equal(await settings.getByRole("button", { name: /Play preview/ }).count(), 0);
  assert.equal(await settings.evaluate(() => globalThis.previewAudio[4].paused), true);
  await settings.getByText("Reminder preference saved.", { exact: true }).waitFor();
  await settings.locator("input[value=voice]").check();
  await settings.getByText("Reminder preference saved.", { exact: true }).waitFor();
  assert.deepEqual(await scheduled(), before);

  const statisticsOpened = context.waitForEvent("page");
  await popup.getByRole("link", { name: "Statistics", exact: true }).click();
  const statistics = await statisticsOpened;
  await statistics.getByRole("heading", { name: "Statistics", exact: true }).waitFor();
  assert.equal(new URL(statistics.url()).pathname, "/statistics.html");
  await statistics.close();
  await settings.close();
  const time = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
  assert.equal(time.endsAt, start.endsAt);
  assert.equal(time.phase, "work");
});

test("native Chrome preset dropdown applies saved and custom durations without interrupting work", nativeOptions, async (t) => {
  const launch = await audioBrowser(t);
  const { context, openPopup } = await launch();
  const popup = await openPopup();
  const chooser = popup.getByRole("combobox", { name: "Focus presets" });
  await chooser.getByText("Default — 30 / 15 min", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await chooser.inputValue(), "@default");
  assert.equal(await popup.locator("body").evaluate((body) => body.getBoundingClientRect().width), 320);
  await chooser.selectOption("balanced");
  await popup.getByText("45:00", { exact: true }).waitFor();
  assert.equal(await popup.locator("#work").inputValue(), "45");
  assert.equal(await popup.locator("#break").inputValue(), "15");
  assert.equal((await popup.evaluate(() => chrome.runtime.sendMessage({ type: "get" }))).breakMinutes, 15);
  await popup.getByRole("button", { name: "Increase work time" }).click();
  await popup.getByText("46:00", { exact: true }).waitFor();
  assert.equal(await chooser.inputValue(), "@custom");
  await popup.getByRole("button", { name: "Decrease rest time" }).click();
  await popup.waitForFunction(() => document.querySelector("#break").value === "14");
  assert.equal((await popup.evaluate(() => chrome.runtime.sendMessage({ type: "get" }))).breakMinutes, 14);

  const settingsOpened = context.waitForEvent("page");
  await popup.getByRole("link", { name: "Manage presets", exact: true }).click();
  const settings = await settingsOpened;
  await settings.getByRole("heading", { name: "Settings", exact: true }).waitFor();
  assert.equal(new URL(settings.url()).hash, "#focus-presets");
  const manual = settings.locator("[data-manual]");
  await manual.getByRole("spinbutton", { name: "Focus minutes" }).fill("24");
  await manual.getByRole("spinbutton", { name: "Focus minutes" }).blur();
  await popup.getByText("24:00", { exact: true }).waitFor();
  assert.equal(await chooser.inputValue(), "@custom");
  await settings.getByRole("button", { name: "+ Add preset", exact: true }).click();
  const form = settings.locator("[data-editor]");
  await form.getByRole("textbox", { name: "Preset name" }).fill("Writing");
  await form.getByRole("spinbutton", { name: "Focus minutes" }).fill("37");
  await form.getByRole("spinbutton", { name: "Break minutes" }).fill("8");
  await form.getByRole("button", { name: "Save preset", exact: true }).click();
  await settings.getByText("Preset saved.", { exact: true }).waitFor();
  await chooser.selectOption({ label: "Writing — 37 / 8 min" });
  await popup.getByText("37:00", { exact: true }).waitFor();
  await chooser.selectOption("@custom");
  await popup.getByText("24:00", { exact: true }).waitFor();
  await popup.getByRole("button", { name: "Start session", exact: true }).click();
  await popup.getByText("Focus session", { exact: true }).waitFor();
  assert.equal(await chooser.isVisible(), false);
  await settings.getByText("Stop the session to change durations or presets.", { exact: true }).waitFor();
  assert.equal(await manual.getByRole("spinbutton", { name: "Focus minutes" }).isDisabled(), true);
  const active = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
  await settings.close();
  await popup.reload();
  const retained = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
  assert.equal(retained.endsAt, active.endsAt);
  assert.equal(retained.workMinutes, 24);
});
