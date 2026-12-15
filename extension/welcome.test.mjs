/* global chrome */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

async function profileFixture(t, windowSize = false) {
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
      ignoreDefaultArgs: ["--disable-extensions"], args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
        ...(windowSize ? ["--window-size=1280,800", "--window-position=0,0"] : [])],
      ...(windowSize ? { viewport: null } : {}),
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

async function pinToolbar(profile, id) {
  // Set Chrome's toolbar preference in the closed, disposable test profile.
  const file = join(profile, "Default", "Preferences");
  const preferences = JSON.parse(await readFile(file, "utf8"));
  (preferences.extensions ??= {}).pinned_extensions = [id];
  await writeFile(file, JSON.stringify(preferences));
}

test("real MV3 first install opens the static guide once and preserves the normal popup start", nativeOptions, async (t) => {
  const fixture = await profileFixture(t);
  let worker = await fixture.launch();
  const first = await fixture.firstWelcome();
  await first.getByRole("heading", { name: "Welcome to Breaklock!" }).waitFor();
  await first.getByText(/Your extension is ready/).waitFor();
  assert.equal(await first.getByRole("list", { name: "Quick Start Guide" }).getByRole("listitem").count(), 5);
  const images = first.locator(".welcome-picture");
  assert.equal(await images.count(), 6);
  assert.equal(await images.evaluateAll(async (pictures) => {
    await Promise.all(pictures.map((image) => image.decode()));
    return pictures.every((image) => image.naturalWidth > 0 && new URL(image.src).hostname === location.hostname);
  }), true);
  assert.equal(await first.locator("input, button, select, a").count(), 0);
  assert.equal((await stateFrom(first)).phase, "off");
  await first.close();

  let popup = await fixture.openPopup();
  await popup.getByRole("heading", { name: "One-time setup" }).waitFor();
  assert.equal((await popup.evaluate(() => chrome.runtime.sendMessage({ type: "enable" }))).rejected, true);
  await popup.evaluate(() => chrome.storage.local.set({ feedbackHidden: true }));
  const version = await popup.evaluate(() => chrome.runtime.getManifest().version);
  await popup.getByRole("link", { name: `What's new in v${version}?` }).waitFor();
  await popup.bringToFront();
  await popup.getByRole("button", { name: "Dismiss what's new" }).press("Enter");
  const dismissKey = `whatsNewDismissed:${version}`;
  await popup.waitForFunction(async (key) => (await chrome.storage.local.get(key))[key] === true, dismissKey);
  assert.equal(await popup.getByRole("link", { name: "Rate Breaklock" }).isVisible(), true);
  await popup.close();
  await fixture.close();

  worker = await fixture.launch();
  popup = await fixture.openPopup();
  const restarted = await stateFrom(popup);
  assert.equal(restarted.phase, "off");
  assert.equal(restarted.feedbackHidden, true);
  assert.equal(await popup.evaluate(async (key) => (await chrome.storage.local.get(key))[key], dismissKey), true);
  assert.equal(await popup.locator(".popup-whats-new").isVisible(), false);
  await popup.getByRole("navigation", { name: "Breaklock links" }).waitFor();
  assert.deepEqual(fixture.welcomePages(), []);

  await popup.bringToFront();
  await popup.getByRole("button", { name: "I’ve saved and reloaded my tabs" }).press("Enter");
  const presets = popup.getByRole("combobox", { name: "Focus presets" });
  await presets.selectOption("balanced");
  await popup.locator("#time").filter({ hasText: "45:00" }).waitFor();
  await popup.locator("#toggle:enabled").waitFor();
  await popup.getByRole("button", { name: "Start session", exact: true }).press("Enter");
  const active = await stateFrom(popup);
  assert.equal(active.phase, "work");
  assert.equal(active.workMinutes, 45);
  assert.equal(active.breakMinutes, 15);
  assert.equal(active.setupRequiredVersion, null);
  assert.ok(active.endsAt - Date.now() > 44 * 60_000);

  await popup.goto(new URL("icons/icon32.png", worker.url()).href);
  await stopWorker(fixture.context, popup, worker);
  await popup.goto(fixture.popupUrl);
  assert.equal((await stateFrom(popup)).endsAt, active.endsAt);
  assert.deepEqual(fixture.welcomePages(), []);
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
    allowHosts: ["allowed.example"], reminderMode: "sound", feedbackHidden: true,
    presets: [{ id: "custom", name: "Writing", workMinutes: 32, breakMinutes: 8 }],
  };
  const endsAt = Date.now() + 24 * 60_000;
  const day = new Date().toISOString().slice(0, 10);
  const history = { [day]: { focusMs: 600_000, breakMs: 120_000, focusCount: 1, breakCount: 1 } };
  await bounded(seed.evaluate(({ data, days, deadline }) => chrome.storage.local.set({
    ...data, enabled: true, phase: "work", workMinutes: 24, breakMinutes: 6, endsAt: deadline,
    setupAcknowledgedVersion: chrome.runtime.getManifest().version,
    [`whatsNewDismissed:${chrome.runtime.getManifest().version}`]: true,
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
  await popup.getByRole("link", { name: "What's new in v1.4.1?" }).waitFor();
  assert.equal(await popup.locator(".popup-footer-row > span").textContent(), "v1.4.1");
  console.log("Chrome reloaded the unpacked extension and showed the banner for the updated version.");
  const upgraded = await stateFrom(popup);
  assert.equal(upgraded.endsAt, endsAt);
  assert.equal(upgraded.feedbackHidden, true);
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

test("native Chrome toolbar displays full minute badge labels at default scale", nativeOptions, async (t) => {
  const capture = process.env.BREAKLOCK_TOOLBAR_CAPTURE;
  const fixture = await profileFixture(t, Boolean(capture));
  let worker = await fixture.launch();
  const id = new URL(worker.url()).hostname;
  await (await fixture.firstWelcome()).close();
  await fixture.close();
  await pinToolbar(fixture.profile, id);
  worker = await fixture.launch();
  const popup = await fixture.openPopup();
  await popup.bringToFront();
  assert.equal(await popup.evaluate(async () => (await chrome.action.getUserSettings()).isOnToolbar), true);
  assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "");
  if (capture) await mkdir(capture, { recursive: true });

  const state = (message) => popup.evaluate((command) => chrome.runtime.sendMessage(command), message);
  const snapshot = async (label, phase) => {
    assert.equal((await state({ type: "get" })).phase, phase);
    assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), label);
    assert.match(await worker.evaluate(() => chrome.action.getTitle({})), new RegExp(`— ${label.slice(0, -1)} min left`));
    assert.deepEqual(await worker.evaluate(() => chrome.action.getBadgeBackgroundColor({})),
      phase === "break" ? [17, 24, 39, 255] : [36, 73, 216, 255]);
    if (capture) {
      await delay(300);
      const image = join(capture, `${phase}-${label}.png`);
      execFileSync("python3", [fileURLToPath(new URL("../scripts/capture-x11-toolbar.py", import.meta.url)), image]);
      console.log(`Toolbar image ${phase}-${label} ${await readFile(image, "base64")}`);
    }
  };
  await state({ type: "acknowledge-setup", version: await popup.evaluate(() => chrome.runtime.getManifest().version) });
  await state({ type: "settings", workMinutes: 30 });
  await state({ type: "enable" });
  await snapshot("30m", "work");
  await state({ type: "disable", takeBreak: false });
  assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "");
  await state({ type: "settings", workMinutes: 180, breakMinutes: 120 });
  const work = await state({ type: "enable" });
  await state({ type: "extend-focus", endsAt: work.endsAt });
  await snapshot("185m", "work");
  await state({ type: "disable", takeBreak: true });
  await snapshot("120m", "break");

  // Exercise the existing minute rounding with 20 seconds remaining in this disposable profile.
  await worker.evaluate(() => chrome.storage.local.set({ endsAt: Date.now() + 20_000 }));
  await snapshot("1m", "break");
});
