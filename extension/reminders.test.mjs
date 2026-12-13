/* global chrome */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { claimReminder, scheduleReminders } from "./reminders.js";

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
  const longer = { phase: "work", workMinutes: 5, endsAt: 300_000 };
  saved.reminderMode = "sound";
  await scheduleReminders(longer, 0);
  assert.deepEqual([...alarms.keys()].sort(), ["focus-reminder-1", "focus-reminder-3"]);
  const three = alarms.get("focus-reminder-3");
  assert.equal((await claimReminder(longer, three, three.scheduledTime)).mode, "sound");
  await scheduleReminders({ phase: "off" }, 120_002);
  assert.equal(alarms.size, 0);
  assert.equal(await claimReminder({ phase: "off" }, three, 120_002), null);
});

test("native Chrome plays offscreen with the popup closed", {
  skip: process.env.BREAKLOCK_NATIVE_REMINDERS !== "1", timeout: 35_000,
}, async (t) => {
  const profile = await mkdtemp(join(tmpdir(), "breaklock-audio-"));
  const source = process.env.BREAKLOCK_EXTENSION_DIR ?? fileURLToPath(new URL(".", import.meta.url));
  let context;
  t.after(async () => {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  });
  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined, headless: true,
    ignoreDefaultArgs: ["--disable-extensions"], args: [`--disable-extensions-except=${source}`, `--load-extension=${source}`],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 8_000 });
  const popup = await context.newPage();
  await popup.goto(new URL("popup.html", worker.url()).href);
  await popup.evaluate(async () => {
    await chrome.runtime.sendMessage({ type: "acknowledge-setup", version: chrome.runtime.getManifest().version });
  });
  await popup.reload();
  const mode = popup.getByRole("combobox", { name: "Focus reminder" });
  await worker.evaluate(async () => {
    globalThis.focusAudioResults = [];
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = async (message) => {
      const response = await send(message);
      if (message?.target === "focus-audio") globalThis.focusAudioResults.push({ message, response });
      return response;
    };
    await chrome.storage.local.set({
      phase: "work", enabled: true, workMinutes: 2, endsAt: Date.now() + 65_000,
    });
  });
  await mode.selectOption("sound");
  await popup.locator("#reminder-mode:enabled").waitFor();
  await worker.evaluate(() => chrome.storage.local.get(["reminderMode"]).then((state) => {
    if (state.reminderMode !== "sound") throw new Error("The popup did not save the sound preference.");
  }));
  await popup.close();
  const result = await worker.evaluate(async () => {
    const { endsAt } = await chrome.storage.local.get(["endsAt"]);
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const { reminderReceipt } = await chrome.storage.local.get(["reminderReceipt"]);
      const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
      const chime = globalThis.focusAudioResults.find(({ message }) => message.mode === "sound");
      if (reminderReceipt?.endsAt === endsAt && contexts.length && chime) {
        await chrome.storage.local.set({ reminderMode: "voice" });
        return {
          receipt: reminderReceipt.minutes,
          chime: chime.response,
          voice: await chrome.runtime.sendMessage({ target: "focus-audio", mode: "voice", minutes: 1, endsAt, expiresAt: Date.now() + 4_000 }),
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error("The real Chrome alarm did not reach the offscreen document.");
  });
  assert.deepEqual(result, { receipt: [1], chime: { played: true }, voice: { played: true } });
});
