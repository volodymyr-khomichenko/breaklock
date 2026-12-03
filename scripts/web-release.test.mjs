/* global chrome */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";
import { normalizeHosts } from "../extension/cycle.js";
import { APP_ORIGINS } from "../extension/link.js";

const idle = {
  enabled: false, phase: "off", endsAt: null, workMinutes: 30, breakMinutes: 15,
  stopAfterBreak: false, allowHosts: [], setupRequiredVersion: null,
};
const startingLabel = "Starting…";
const reloadText = "Before starting your first session after installing or updating Breaklock, save your work and manually reload your open tabs.";
const verificationText = "Breaklock never reloads tabs automatically and cannot verify which tabs you reloaded.";

async function launch(t) {
  const browser = await chromium.launch({
    executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined,
    channel: "chromium",
  });
  t.after(() => browser.close());
  return browser;
}

async function openPage(browser, send, savedDemo = null) {
  const page = await browser.newPage();
  await page.exposeBinding("breaklockTestReply", (_source, command) => send(command));
  await page.addInitScript((demo) => {
    if (demo) localStorage.setItem("breaklock", JSON.stringify(demo));
    Object.defineProperty(chrome, "runtime", { value: {
      sendMessage(first, command, callback) {
        if (typeof first !== "string") return globalThis.breaklockTestReply(first);
        void globalThis.breaklockTestReply(command).then(callback);
      },
    } });
  }, savedDemo);
  return page;
}

test("the companion waits for worker confirmation and never restores a demo as a real start", { timeout: 35_000 }, async (t) => {
  const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => new Promise((resolve) => site.httpServer.close(resolve)));
  const url = `http://127.0.0.1:${site.httpServer.address().port}/`;
  assert.equal((await fetch(new URL("api/auth/get-session", url))).status, 404);
  const browser = await launch(t);
  let firstRead;
  let replyToStart;
  let reads = 0;
  let starts = 0;
  let remote = null;
  const active = { ...idle, enabled: true, phase: "work", endsAt: Date.now() + 30 * 60_000 };
  const page = await openPage(browser, (command) => {
    if (command.type === "get") {
      if (reads++ === 0) return new Promise((resolve) => { firstRead = resolve; });
      return remote;
    }
    assert.equal(command.type, "enable");
    starts += 1;
    return new Promise((resolve) => { replyToStart = resolve; });
  }, active);
  await page.goto(url + "?app=1");
  const start = page.getByRole("button", { name: "Start session" });
  const live = page.locator(".timer.live");
  assert.equal(await start.isDisabled(), true);
  assert.equal(await live.count(), 0);
  while (!firstRead) await new Promise(setImmediate);
  firstRead(null);
  await page.getByText("Connect the extension to start a session.").waitFor();
  assert.equal(await start.isDisabled(), true);
  assert.equal(await live.count(), 0);
  assert.equal(starts, 0);
  remote = idle;
  await page.getByText("Extension connected", { exact: true }).waitFor();

  await start.click();
  await page.getByRole("button", { name: startingLabel }).waitFor();
  assert.equal(await page.getByRole("button", { name: startingLabel }).isDisabled(), true);
  assert.equal(await live.count(), 0);
  while (!replyToStart) await new Promise(setImmediate);
  replyToStart({ ...idle, rejected: true });
  replyToStart = null;
  await page.getByText("The extension did not confirm the start.", { exact: false }).waitFor();
  assert.equal(await live.count(), 0);

  await start.click();
  await page.getByRole("button", { name: startingLabel }).waitFor();
  while (!replyToStart) await new Promise(setImmediate);
  replyToStart(null);
  replyToStart = null;
  await page.getByText("The extension did not confirm the start.", { exact: false }).waitFor();
  assert.equal(await live.count(), 0);

  await start.click();
  await page.getByRole("button", { name: startingLabel }).waitFor();
  assert.equal(await live.count(), 0);
  while (!replyToStart) await new Promise(setImmediate);
  remote = active;
  replyToStart(active);
  await live.waitFor();
  assert.equal(starts, 3);

  remote = idle;
  await start.waitFor();
  remote = null;
  await page.getByText("Connect the extension to start a session.").waitFor();
  assert.equal(await start.isDisabled(), true);
  assert.equal(await live.count(), 0);

  remote = idle;
  const connectedLanding = await openPage(browser, () => remote);
  await connectedLanding.goto(url);
  await connectedLanding.getByText("Extension connected", { exact: true }).waitFor();
  remote = null;
  await connectedLanding.getByText("Connect the extension to start a session.").waitFor();
  assert.equal(await connectedLanding.getByRole("button", { name: "Start session" }).isDisabled(), true);
  assert.equal(await connectedLanding.locator(".timer.live").count(), 0);

  const demo = await openPage(browser, () => null);
  await demo.goto(url);
  await demo.getByText("Extension not connected. Website blocking is not active.").waitFor();
  await demo.getByRole("button", { name: "Start session" }).click();
  await demo.locator(".timer.live").waitFor();
});

test("both setup surfaces explain manual reload and show invalid allowlist feedback", { timeout: 25_000 }, async (t) => {
  const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => new Promise((resolve) => site.httpServer.close(resolve)));
  const browser = await launch(t);
  const { version } = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url), "utf8"));
  const pending = { ...idle, setupRequiredVersion: version };
  for (const popup of [true, false]) {
    let state = pending;
    let acknowledged = 0;
    let savedLists = 0;
    const page = await openPage(browser, (command) => {
      if (command.type === "acknowledge-setup") {
        assert.equal(command.version, version);
        acknowledged += 1;
        state = idle;
      }
      if (command.type === "settings" && command.allowHosts) {
        savedLists += 1;
        state = { ...state, allowHosts: normalizeHosts(command.allowHosts) };
      }
      return state;
    });
    if (popup) {
      await page.route("http://breaklock-popup.test/**", async (route) => {
        const filename = new URL(route.request().url()).pathname.slice(1);
        const mime = { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png" };
        const file = new URL(`../extension/${filename}`, import.meta.url);
        const body = await readFile(file).catch(() => null);
        if (body) await route.fulfill({ contentType: mime[filename.split(".").at(-1)], body });
        else await route.fulfill({ status: 404 });
      });
      await page.goto("http://breaklock-popup.test/popup.html");
    } else {
      await page.goto(`http://127.0.0.1:${site.httpServer.address().port}/?app=1`);
    }
    const notice = page.getByRole("heading", { name: "One-time setup" });
    await notice.waitFor();
    assert.equal(await page.getByText(reloadText, { exact: true }).isVisible(), true);
    assert.equal(await page.getByText(verificationText, { exact: true }).isVisible(), true);
    assert.equal(await page.getByRole("button", { name: "Start session" }).isVisible(), false);
    await page.getByRole("button", { name: "I’ve saved and reloaded my tabs" }).click();
    await notice.waitFor({ state: "hidden" });
    assert.equal(await page.getByRole("button", { name: "Start session" }).isVisible(), true);
    assert.equal(acknowledged, 1);
    await page.getByText("Allowed websites (0)", { exact: true }).click();
    const input = page.getByRole("textbox", { name: popup ? "Allowed site 1" : "Allowed website 1" });
    await input.fill("bad host");
    await input.press("Enter");
    await page.getByText("Enter a valid hostname, IP address, or HTTP(S) URL.", { exact: true }).waitFor();
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.equal(await input.inputValue(), "bad host");
    assert.equal(savedLists, 0);
    await input.fill("2001:db8::1");
    await input.press("Enter");
    await page.getByText("Allowed websites (1)", { exact: true }).waitFor();
    assert.equal(await input.inputValue(), "[2001:db8::1]");
    assert.equal(await page.getByText("Enter a valid hostname, IP address, or HTTP(S) URL.").isVisible(), false);
    await page.close();
  }
});

test("the privacy route discloses extension storage, tab eligibility and companion access", { timeout: 15_000 }, async (t) => {
  const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => new Promise((resolve) => site.httpServer.close(resolve)));
  const browser = await launch(t);
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${site.httpServer.address().port}/privacy`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Privacy policy" }).waitFor();
  for (const disclosure of [
    /extension version for which you acknowledged the save-and-reload notice/,
    /current and pending tab addresses.*check eligibility during focus/,
    /companion can read session status and the allowlist/,
    /standalone demo.*browser local storage/,
    /public Breaklock website serves its scripts from its own origin.*companion origins/,
  ]) {
    assert.equal(await page.getByText(disclosure).isVisible(), true, String(disclosure));
  }
});

test("the production handler excludes remotely hosted JavaScript on both connected origins", async () => {
  const output = new URL("../.vercel/output/functions/__server.func/index.mjs", import.meta.url);
  const { default: handler } = await import(output.href);
  for (const pattern of APP_ORIGINS) {
    const origin = new URL(pattern).origin;
    for (const path of ["/", "/?source=popup&app=%221%22", "/privacy", "/support", "/?install=1&platform=ios"]) {
      const request = new Request(origin + path, {
        headers: { accept: "text/html", "x-forwarded-host": "breaklock-preview.grok.me" },
      });
      const response = await handler.fetch(request, {});
      assert.equal(response.status, 200, request.url);
      const html = await response.text();
      assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\//i, request.url);
      assert.doesNotMatch(html, /\/grok-app-builder\/extensions\.js/i, request.url);
      if (!path.includes("install=")) assert.match(html, /rel="manifest"/, request.url);
    }
    const response = await handler.fetch(new Request(origin + "/api/auth/get-session"), {});
    assert.equal(response.status, 404);
  }
});
