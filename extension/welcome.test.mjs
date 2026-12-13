/* global chrome */
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const nativeOptions = { skip: process.env.BREAKLOCK_NATIVE_WELCOME !== "1", timeout: 45_000 };

async function bounded(promise, operation) {
  let timeout;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(`Chrome timed out while ${operation}.`)), 7_000);
    })]);
  } finally {
    clearTimeout(timeout);
  }
}

async function profileFixture(t) {
  const temp = await mkdtemp(join(tmpdir(), "breaklock-welcome-"));
  const ext = join(temp, "extension");
  const profile = join(temp, "profile");
  const source = process.env.BREAKLOCK_EXTENSION_DIR ?? fileURLToPath(new URL(".", import.meta.url));
  await cp(source, ext, { recursive: true });
  let context;
  let welcomeUrl;
  let popupUrl;
  const close = () => bounded(context.close(), "closing the test profile");
  t.after(async () => {
    if (context) await close();
    await rm(temp, { recursive: true, force: true });
  });

  async function launch() {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined,
      headless: !process.env.DISPLAY, timeout: 12_000,
      ignoreDefaultArgs: ["--disable-extensions"], args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    });
    context.setDefaultTimeout(6_000);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 8_000 });
    welcomeUrl = new URL("welcome.html", worker.url()).href;
    popupUrl = new URL("popup.html", worker.url()).href;
    return worker;
  }

  const welcomePages = () => context.pages().filter((page) => page.url() === welcomeUrl);
  async function openPopup() {
    const popup = await context.newPage();
    await popup.goto(popupUrl);
    await popup.locator("#phase").waitFor();
    return popup;
  }
  async function firstWelcome() {
    const deadline = Date.now() + 8_000;
    while (!welcomePages().length && Date.now() < deadline) await delay(50);
    assert.equal(welcomePages().length, 1);
    return welcomePages()[0];
  }
  return {
    launch, close, openPopup, firstWelcome, welcomePages, ext, profile,
    get context() { return context; },
    get welcomeUrl() { return welcomeUrl; },
    get popupUrl() { return popupUrl; },
  };
}

const stateFrom = (page) => bounded(page.evaluate(() => chrome.runtime.sendMessage({ type: "get" })), "reading timer state");

async function stopWorker(context, page, worker) {
  const cdp = await context.newCDPSession(page);
  try {
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers");
    const deadline = Date.now() + 6_000;
    while (Date.now() < deadline) {
      const { targetInfos } = await cdp.send("Target.getTargets");
      if (targetInfos.every((target) => target.url !== worker.url())) return;
      await delay(50);
    }
    assert.fail("Chrome did not stop the MV3 worker.");
  } finally {
    await cdp.detach();
  }
}

test("real MV3 first install, Skip, pin states, Start, and service worker restart", nativeOptions, async (t) => {
  const fixture = await profileFixture(t);
  console.log("Launching Chrome with a fresh profile.");
  let worker = await fixture.launch();
  const id = new URL(worker.url()).hostname;
  const first = await fixture.firstWelcome();
  await first.getByText("Pinning is optional", { exact: true }).waitFor();
  assert.equal(await first.evaluate(async () => (await chrome.action.getUserSettings()).isOnToolbar), false);
  await first.getByRole("checkbox", { name: "I’ve saved and reloaded my tabs" }).waitFor();
  assert.equal(await first.getByRole("button", { name: /Start my first focus session/ }).isDisabled(), true);
  assert.equal((await stateFrom(first)).phase, "off");
  await Promise.all([first.waitForEvent("close"), first.getByRole("button", { name: "I’ll start later" }).click()]);
  console.log("Fresh installation opened one welcome tab, and Skip left the timer off.");

  let popup = await fixture.openPopup();
  await popup.getByRole("heading", { name: "One-time setup" }).waitFor();
  assert.equal((await popup.evaluate(() => chrome.runtime.sendMessage({ type: "enable" }))).rejected, true);
  await popup.close();
  await fixture.close();

  // Set Chrome's own toolbar preference in the closed, disposable test profile.
  // The product still reads the actual state through action.getUserSettings.
  const prefsFile = join(fixture.profile, "Default", "Preferences");
  const preferences = JSON.parse(await readFile(prefsFile, "utf8"));
  (preferences.extensions ??= {}).pinned_extensions = [id];
  await writeFile(prefsFile, JSON.stringify(preferences));
  worker = await fixture.launch();
  popup = await fixture.openPopup();
  assert.equal((await stateFrom(popup)).phase, "off");
  assert.deepEqual(fixture.welcomePages(), []);

  const welcome = await fixture.context.newPage();
  await welcome.goto(fixture.welcomeUrl);
  await welcome.getByText("Pinned to your Chrome toolbar", { exact: true }).waitFor();
  assert.equal(await welcome.evaluate(async () => (await chrome.action.getUserSettings()).isOnToolbar), true);
  console.log("Chrome reported the pinned state after restarting with the same profile.");
  const focus = welcome.getByRole("spinbutton", { name: "Focus minutes" });
  const rest = welcome.getByRole("spinbutton", { name: "Break minutes" });
  const start = welcome.getByRole("button", { name: /Start my first focus session/ });
  const balanced = welcome.getByRole("button", { name: /Balanced Focus/ });
  await balanced.focus();
  await balanced.press("Enter");
  assert.equal(await balanced.getAttribute("aria-pressed"), "true");
  assert.equal(await focus.inputValue(), "45");
  assert.equal(await rest.inputValue(), "15");
  await focus.fill("24");
  await rest.fill("6");
  assert.match(await start.innerText(), /24 min/);
  assert.equal(await start.isDisabled(), true);
  await welcome.getByRole("checkbox", { name: "I’ve saved and reloaded my tabs" }).check();
  const before = Date.now();
  await Promise.all([welcome.waitForEvent("close"), start.click()]);
  const active = await stateFrom(popup);
  assert.equal(active.phase, "work");
  assert.equal(active.workMinutes, 24);
  assert.equal(active.breakMinutes, 6);
  assert.equal(active.setupRequiredVersion, null);
  assert.ok(active.endsAt >= before + 24 * 60_000 && active.endsAt <= Date.now() + 24 * 60_000);
  console.log("The acknowledged Start created one real focus session.");

  console.log("Stopping the service worker while no popup is polling it.");
  await popup.goto(new URL("icons/icon32.png", worker.url()).href);
  await stopWorker(fixture.context, popup, worker);
  console.log("Chrome confirmed that the service worker stopped.");
  await popup.goto(fixture.popupUrl);
  assert.equal((await stateFrom(popup)).endsAt, active.endsAt);
  assert.deepEqual(fixture.welcomePages(), []);
  console.log("The service worker resumed the existing timer without opening welcome.");
  await popup.close();
});

test("real Chrome update preserves the active timer and existing data without opening welcome", nativeOptions, async (t) => {
  const fixture = await profileFixture(t);
  const worker = await fixture.launch();
  const id = new URL(worker.url()).hostname;
  await (await fixture.firstWelcome()).close();
  const seed = await fixture.context.newPage();
  await seed.goto(new URL("icons/icon32.png", worker.url()).href);
  // Seed existing data while the old worker's statistics cache is dormant.
  await stopWorker(fixture.context, seed, worker);
  const retained = {
    allowHosts: ["allowed.example"], reminderMode: "sound",
    presets: [{ id: "custom", name: "Writing", workMinutes: 32, breakMinutes: 8 }],
  };
  const endsAt = Date.now() + 24 * 60_000;
  const day = new Date().toISOString().slice(0, 10);
  const history = { [day]: { focusMs: 600_000, breakMs: 120_000, focusCount: 1, breakCount: 1 } };
  await bounded(seed.evaluate(({ data, days, deadline }) => chrome.storage.local.set({
    ...data, enabled: true, phase: "work", workMinutes: 24, breakMinutes: 6, endsAt: deadline,
    setupAcknowledgedVersion: chrome.runtime.getManifest().version,
    welcomeOpened: false, statistics: { days, cursor: null },
  }), { data: retained, days: history, deadline: endsAt }), "saving the existing installation");
  assert.deepEqual(await seed.evaluate(async () => (await chrome.storage.local.get(["statistics"])).statistics.days), history);
  await seed.close();
  console.log("Saved an existing work session and user data before updating.");
  const manifestFile = join(fixture.ext, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  await writeFile(manifestFile, JSON.stringify({ ...manifest, version: "1.4.1" }));
  const manager = await fixture.context.newPage();
  await manager.goto("chrome://extensions/");
  const developerMode = manager.locator("extensions-toolbar #devMode");
  await developerMode.waitFor();
  if (!(await developerMode.evaluate((toggle) => toggle.checked))) await developerMode.click();
  const item = manager.locator(`extensions-item[id="${id}"]`);
  await item.locator("#dev-reload-button").click();
  await item.getByText("1.4.1", { exact: true }).waitFor();
  const popup = await fixture.openPopup();
  assert.equal(await popup.evaluate(() => chrome.runtime.getManifest().version), "1.4.1");
  assert.equal(new URL(popup.url()).hostname, id);
  console.log("Chrome reloaded the unpacked extension after the version change.");
  const upgraded = await stateFrom(popup);
  assert.equal(upgraded.endsAt, endsAt);
  assert.equal(upgraded.workMinutes, 24);
  assert.equal(upgraded.breakMinutes, 6);
  assert.equal(upgraded.setupRequiredVersion, "1.4.1");
  assert.deepEqual(await popup.evaluate((keys) => chrome.storage.local.get(keys), Object.keys(retained)), retained);
  assert.deepEqual(await popup.evaluate(async () => (await chrome.storage.local.get(["statistics"])).statistics.days), history);
  assert.deepEqual(fixture.welcomePages(), []);
  console.log("The update retained the running timer and user data without opening welcome.");

  const server = createServer((_request, response) => response.end("<!doctype html><title>Untrusted origin</title>"));
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const site = await fixture.context.newPage();
  await site.goto(`http://127.0.0.1:${server.address().port}/`);
  const unauthorized = await bounded(site.evaluate((extensionId) => new Promise((resolve) => {
    if (!globalThis.chrome?.runtime?.sendMessage) return resolve(true);
    chrome.runtime.sendMessage(extensionId, { type: "welcome-start", version: "1.4.1" }, (result) => {
      resolve(Boolean(chrome.runtime.lastError || result?.error));
    });
  }), id), "checking the untrusted context");
  assert.equal(unauthorized, true);
  await site.close();
});
