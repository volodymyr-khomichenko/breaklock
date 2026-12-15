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
  await first.bringToFront();
  const skipped = first.waitForEvent("close");
  try {
    await first.getByRole("button", { name: "I’ll start later" }).press("Enter");
  } catch (error) {
    // The keyboard action can close Welcome before Playwright receives its reply.
    if (!first.isClosed() || !String(error).includes("has been closed")) throw error;
  }
  await skipped;
  console.log("Fresh installation opened one welcome tab, and Skip left the timer off.");

  let popup = await fixture.openPopup();
  await popup.getByRole("heading", { name: "One-time setup" }).waitFor();
  assert.equal((await popup.evaluate(() => chrome.runtime.sendMessage({ type: "enable" }))).rejected, true);
  await popup.evaluate(() => chrome.storage.local.set({ feedbackHidden: true }));
  await popup.close();
  await fixture.close();

  await pinToolbar(fixture.profile, id);
  worker = await fixture.launch();
  popup = await fixture.openPopup();
  const restarted = await stateFrom(popup);
  assert.equal(restarted.phase, "off");
  assert.equal(restarted.feedbackHidden, true);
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
  // Use the foreground tab and real keyboard activation in the Xvfb profile.
  await welcome.bringToFront();
  const acknowledgement = welcome.getByRole("checkbox", { name: "I’ve saved and reloaded my tabs" });
  assert.equal(await acknowledgement.isChecked(), false);
  await acknowledgement.press("Space");
  assert.equal(await acknowledgement.isChecked(), true);
  assert.equal(await start.isEnabled(), true);
  const before = Date.now();
  const started = welcome.waitForEvent("close");
  try {
    await start.press("Enter");
  } catch (error) {
    if (!welcome.isClosed() || !String(error).includes("has been closed")) throw error;
  }
  await started;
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
    allowHosts: ["allowed.example"], reminderMode: "sound", feedbackHidden: true,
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

test("capture Quick Start", nativeOptions, async (t) => {
  const capture = process.env.BREAKLOCK_TOOLBAR_CAPTURE;
  await mkdir(capture, { recursive: true });
  const fixture = await profileFixture(t, true);
  let worker = await fixture.launch();
  const id = new URL(worker.url()).hostname;
  await (await fixture.firstWelcome()).close();
  let popup = await fixture.openPopup();
  await popup.evaluate(() => chrome.runtime.sendMessage({ type: "acknowledge-setup", version: chrome.runtime.getManifest().version }));
  await popup.getByRole("button", { name: "Start session" }).waitFor();
  const py = (script, ...args) => execFileSync("python3", [fileURLToPath(new URL("../scripts/" + script, import.meta.url)), ...args.map(String)]);
  const shot = (name, x, y, w, h) => py("capture-x11-toolbar.py", join(capture, name + ".png"), x, y, w, h);
  const click = (x, y) => py("quick-start-click.py", x, y);
  let browserTab = await fixture.context.newPage();
  await browserTab.goto("about:blank");
  await browserTab.bringToFront();
  await delay(400);
  shot("unpinned-debug", 800, 0, 480, 150);
  click(1167, 62);
  await delay(300);
  py("quick-start-click.py", 1097, 224, "move");
  await delay(100);
  shot("pin", 765, 31, 515, 300);
  click(742, 115);
  await browserTab.close();
  await popup.bringToFront();
  await popup.locator("#preset-choice").selectOption({ label: "Balanced Focus — 45 / 15 min" });
  await popup.locator("#preset-choice").focus();
  await popup.locator("#minutes").screenshot({ path: join(capture, "rhythm.png") });
  await popup.locator("#preset-choice").selectOption({ label: "Default — 30 / 15 min" });
  await popup.locator("#toggle").focus();
  await popup.locator("#timer").screenshot({ path: join(capture, "start.png") });
  const settings = await fixture.context.newPage();
  await settings.goto(new URL("settings.html#focus-reminders", worker.url()).href);
  await settings.getByText(/Eryn/, { exact: false }).first().waitFor({state:"attached"});
  await settings.locator("#focus-reminders").screenshot({ path: join(capture, "reminders.png") });
  await settings.close();
  await fixture.close();
  await pinToolbar(fixture.profile, id);
  worker = await fixture.launch();
  popup = await fixture.openPopup();
  browserTab = await fixture.context.newPage();
  await browserTab.goto("about:blank");
  await browserTab.bringToFront();
  await delay(400);
  shot("pinned-debug", 800, 0, 480, 150);
  click(1130, 62);
  await delay(500);
  shot("open", 765, 31, 515, 405);
  click(742, 115);
  await browserTab.close();
  await popup.bringToFront();
  await popup.evaluate(async () => {
    await chrome.runtime.sendMessage({ type: "enable" });
    await chrome.runtime.sendMessage({ type: "disable", takeBreak: true });
  });
  const lock = await fixture.context.newPage();
  await lock.goto(new URL("lock.html", worker.url()).href);
  await lock.locator("#time").filter({hasNotText:"00:00"}).waitFor();
  await lock.screenshot({path:join(capture, "break.png")});
});
