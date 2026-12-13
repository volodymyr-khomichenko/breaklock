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

test("real MV3 install, pin states, Start, skip, worker restart, browser restart, and update", {
  skip: process.env.BREAKLOCK_NATIVE_WELCOME !== "1",
  timeout: 65_000,
}, async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "breaklock-welcome-"));
  const ext = join(temp, "extension");
  const profile = join(temp, "profile");
  const source = process.env.BREAKLOCK_EXTENSION_DIR ?? fileURLToPath(new URL(".", import.meta.url));
  await cp(source, ext, { recursive: true });
  let context;
  t.after(async () => {
    await context?.close();
    await rm(temp, { recursive: true, force: true });
  });

  async function launch() {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined,
      headless: !process.env.DISPLAY, timeout: 12_000,
      ignoreDefaultArgs: ["--disable-extensions"], args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    });
    context.setDefaultTimeout(6_000);
    return context.serviceWorkers()[0] ?? context.waitForEvent("serviceworker", { timeout: 8_000 });
  }

  console.log("Launching Chrome with a fresh profile.");
  let worker = await launch();
  const id = new URL(worker.url()).hostname;
  const welcomeUrl = new URL("welcome.html", worker.url()).href;
  const popupUrl = new URL("popup.html", worker.url()).href;
  const welcomePages = () => context.pages().filter((page) => page.url() === welcomeUrl);
  async function openPopup() {
    const popup = await context.newPage();
    await popup.goto(popupUrl);
    await popup.locator("#phase").waitFor();
    return popup;
  }
  const stateFrom = (page) => page.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));

  const startupDeadline = Date.now() + 8_000;
  while (!welcomePages().length && Date.now() < startupDeadline) await delay(50);
  assert.equal(welcomePages().length, 1);
  const first = welcomePages()[0];
  await first.getByText("Pinning is optional", { exact: true }).waitFor();
  assert.equal(await first.evaluate(async () => (await chrome.action.getUserSettings()).isOnToolbar), false);
  await first.getByRole("checkbox", { name: "I’ve saved and reloaded my tabs" }).waitFor();
  assert.equal(await first.getByRole("button", { name: /Start my first focus session/ }).isDisabled(), true);
  assert.equal((await stateFrom(first)).phase, "off");
  await Promise.all([first.waitForEvent("close"), first.getByRole("button", { name: "I’ll start later" }).click()]);
  console.log("Fresh installation opened one welcome tab, and Skip left the timer off.");

  let popup = await openPopup();
  await popup.getByRole("heading", { name: "One-time setup" }).waitFor();
  assert.equal((await popup.evaluate(() => chrome.runtime.sendMessage({ type: "enable" }))).rejected, true);
  await popup.close();
  await context.close();

  // Set Chrome's own toolbar preference in the closed, disposable test profile.
  // The product still reads the actual state through action.getUserSettings.
  const prefsFile = join(profile, "Default", "Preferences");
  const preferences = JSON.parse(await readFile(prefsFile, "utf8"));
  (preferences.extensions ??= {}).pinned_extensions = [id];
  await writeFile(prefsFile, JSON.stringify(preferences));
  worker = await launch();
  popup = await openPopup();
  assert.equal((await stateFrom(popup)).phase, "off");
  assert.deepEqual(welcomePages(), []);

  const welcome = await context.newPage();
  await welcome.goto(welcomeUrl);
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
  const control = await context.newPage();
  const cdp = await context.newCDPSession(control);
  try {
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers");
    const deadline = Date.now() + 6_000;
    while (Date.now() < deadline) {
      const { targetInfos } = await cdp.send("Target.getTargets");
      if (targetInfos.every((target) => target.url !== worker.url())) break;
      await delay(50);
    }
    const { targetInfos } = await cdp.send("Target.getTargets");
    assert.ok(targetInfos.every((target) => target.url !== worker.url()), "MV3 worker stopped");
    console.log("Chrome confirmed that the service worker stopped.");
    await popup.goto(popupUrl);
    assert.equal((await stateFrom(popup)).endsAt, active.endsAt);
    assert.deepEqual(welcomePages(), []);
  } finally {
    await cdp.detach();
    await control.close();
  }
  console.log("The service worker resumed the existing timer without opening welcome.");

  const retained = {
    allowHosts: ["allowed.example"], reminderMode: "sound",
    presets: [{ id: "custom", name: "Writing", workMinutes: 32, breakMinutes: 8 }],
  };
  const day = new Date().toISOString().slice(0, 10);
  const history = { [day]: { focusMs: 600_000, breakMs: 120_000, focusCount: 1, breakCount: 1 } };
  await popup.evaluate(({ data, days }) => chrome.storage.local.set({
    ...data, welcomeOpened: false, statistics: { days, cursor: null },
  }), { data: retained, days: history });
  await context.close();
  const manifestFile = join(ext, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  await writeFile(manifestFile, JSON.stringify({ ...manifest, version: "1.4.1" }));
  worker = await launch();
  popup = await openPopup();
  const upgraded = await stateFrom(popup);
  assert.equal(await popup.evaluate(() => chrome.runtime.getManifest().version), "1.4.1");
  assert.equal(upgraded.endsAt, active.endsAt);
  assert.equal(upgraded.workMinutes, 24);
  assert.equal(upgraded.breakMinutes, 6);
  assert.equal(upgraded.setupRequiredVersion, "1.4.1");
  assert.deepEqual(await popup.evaluate((keys) => chrome.storage.local.get(keys), Object.keys(retained)), retained);
  assert.deepEqual(await popup.evaluate(async () => (await chrome.storage.local.get(["statistics"])).statistics.days), history);
  assert.deepEqual(welcomePages(), []);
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
  const site = await context.newPage();
  await site.goto(`http://127.0.0.1:${server.address().port}/`);
  const unauthorized = await site.evaluate((extensionId) => new Promise((resolve) => {
    if (!globalThis.chrome?.runtime?.sendMessage) return resolve(true);
    chrome.runtime.sendMessage(extensionId, { type: "welcome-start", version: "1.4.1" }, (result) => {
      resolve(Boolean(chrome.runtime.lastError || result?.error));
    });
  }), id);
  assert.equal(unauthorized, true);
  await site.close();
});
