/* global chrome */
import assert from "node:assert/strict";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { normalizeHosts } from "../extension/cycle.js";
import { readPresets } from "../extension/presets.js";
import { APP_ORIGINS } from "../extension/link.js";

const idle = {
  enabled: false, phase: "off", endsAt: null, workMinutes: 30, breakMinutes: 15,
  stopAfterBreak: false, allowHosts: [], setupRequiredVersion: null,
};
const { version: extensionVersion } = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url), "utf8"));
const startingLabel = "Starting…";
const privateDownload = "https://breaklock-5tq57lz6h-volodymyrkhomichenko.vercel.app/__breaklock_technical/breaklock-1.3.24-cws.zip";
const reloadText = "Before starting your first session after installing or updating Breaklock, save your work and manually reload your open tabs.";
const verificationText = "Breaklock never reloads tabs automatically and cannot verify which tabs you reloaded.";
const popupFiles = process.env.BREAKLOCK_EXTENSION_DIR || fileURLToPath(new URL("../extension/", import.meta.url));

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
  await page.addInitScript(({ demo, version }) => {
    if (demo) localStorage.setItem("breaklock", JSON.stringify(demo));
    Object.defineProperty(chrome, "runtime", { value: {
      getManifest: () => ({ version }),
      sendMessage(first, command, callback) {
        if (typeof first !== "string") return globalThis.breaklockTestReply(first);
        void globalThis.breaklockTestReply(command).then(callback);
      },
    } });
    if (!chrome.storage) Object.defineProperty(chrome, "storage", { value: {
      onChanged: { addListener() {}, removeListener() {} },
      local: {
        async get(key) { return { [key]: localStorage.getItem(key) === "true" }; },
        async set(values) { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, String(value)); },
      },
    } });
  }, { demo: savedDemo, version: extensionVersion });
  return page;
}

async function loadPopup(page) {
  await page.route("http://breaklock-popup.test/**", async (route) => {
    const filename = new URL(route.request().url()).pathname.slice(1);
    const mime = { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png" };
    const body = await readFile(join(popupFiles, filename)).catch(() => null);
    if (body) await route.fulfill({ contentType: mime[filename.split(".").at(-1)], body });
    else await route.fulfill({ status: 404 });
  });
  await page.goto("http://breaklock-popup.test/popup.html");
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
  const connectedDemo = await openPage(browser, () => remote);
  await connectedDemo.goto(url + "?demo=1");
  await connectedDemo.getByText("Extension connected", { exact: true }).waitFor();
  remote = null;
  await connectedDemo.getByText("Connect the extension to start a session.").waitFor();
  assert.equal(await connectedDemo.getByRole("button", { name: "Start session" }).isDisabled(), true);
  assert.equal(await connectedDemo.locator(".timer.live").count(), 0);

  const demo = await openPage(browser, () => null);
  await demo.goto(url);
  await demo.getByRole("heading", { name: "Breaklock" }).waitFor();
  assert.equal(await demo.getByRole("main").getByRole("link").count(), 2);
  assert.equal(await demo.getByRole("link", { name: "Download Extension" }).getAttribute("href"), privateDownload);
  await demo.getByRole("link", { name: "Try Breaklock" }).click();
  await demo.waitForURL((value) => value.searchParams.has("demo"));
  await demo.getByText("Extension not connected. Website blocking is not active.").waitFor();
  await demo.getByRole("button", { name: "Start session" }).click();
  const initial = await demo.locator(".timer.live .time").innerText();
  await demo.waitForFunction((previous) => {
    const time = document.querySelector(".timer.live .time")?.textContent;
    return Boolean(time && time !== previous);
  }, initial);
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
      if (command.type === "presets-get") return { presets: [] };
      if (command.type === "reminder-get") return { mode: "off" };
      return state;
    });
    if (popup) {
      await loadPopup(page);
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
    const settings = page.getByRole("link", { name: "Settings", exact: true });
    assert.equal(await settings.getAttribute("target"), "_blank");
    await page.goto(new URL(await settings.getAttribute("href"), page.url()).href);
    await page.getByText("Allowed websites (0)", { exact: true }).waitFor();
    const input = page.getByRole("textbox", { name: "Allowed website 1" });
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

test("setup fits the default popup and remains keyboard accessible with enlarged text", { timeout: 15_000 }, async (t) => {
  const browser = await launch(t);
  const { version } = JSON.parse(await readFile(join(popupFiles, "manifest.json"), "utf8"));
  let state = { ...idle, setupRequiredVersion: version };
  const acknowledgments = [];
  const page = await openPage(browser, (command) => {
    if (command.type === "acknowledge-setup") {
      acknowledgments.push(command);
      state = idle;
    }
    return state;
  });
  await page.setViewportSize({ width: 320, height: 600 });
  await loadPopup(page);
  const start = page.getByRole("button", { name: "Start session" });
  const acknowledge = page.getByRole("button", { name: "I’ve saved and reloaded my tabs" });
  await acknowledge.waitFor();
  await page.getByRole("link", { name: `What's new in v${extensionVersion}?` }).waitFor();
  assert.equal(await start.isVisible(), false);
  const measure = () => page.evaluate(() => ({
    viewportHeight: innerHeight,
    viewportWidth: innerWidth,
    documentHeight: document.scrollingElement.scrollHeight,
    documentWidth: document.scrollingElement.scrollWidth,
    footerBottom: document.querySelector("footer").getBoundingClientRect().bottom,
  }));
  const normal = await measure();
  assert.equal(normal.documentHeight, normal.viewportHeight, JSON.stringify(normal));
  assert.equal(normal.documentWidth, normal.viewportWidth, JSON.stringify(normal));
  assert.ok(normal.footerBottom <= normal.viewportHeight, JSON.stringify(normal));
  const capture = process.env.BREAKLOCK_UI_CAPTURE_DIR;
  if (capture) {
    await mkdir(capture, { recursive: true });
    await page.screenshot({ path: join(capture, "after.png"), scale: "css" });
  }

  // A 200% CSS zoom in a capped viewport exercises scrolling and control layout
  // without claiming to reproduce the extension's native browser popup sizing.
  await page.setViewportSize({ width: 640, height: 600 });
  await page.evaluate(() => { document.documentElement.style.zoom = "200%"; });
  const enlarged = await measure();
  assert.ok(enlarged.documentWidth <= enlarged.viewportWidth, JSON.stringify(enlarged));
  assert.ok(enlarged.footerBottom > enlarged.viewportHeight, JSON.stringify(enlarged));
  await acknowledge.focus();
  await acknowledge.scrollIntoViewIfNeeded();
  const button = await acknowledge.boundingBox();
  assert.ok(button.y >= 0 && button.y + button.height <= enlarged.viewportHeight + 1, JSON.stringify(button));
  if (capture) await page.screenshot({ path: join(capture, "after-enlarged.png"), scale: "css" });
  await page.keyboard.press("Enter");
  await start.waitFor();
  assert.deepEqual(acknowledgments, [{ type: "acknowledge-setup", version }]);
  assert.equal(await page.getByRole("heading", { name: "One-time setup" }).isVisible(), false);
  t.diagnostic(`default dimensions: ${JSON.stringify(normal)}; enlarged dimensions: ${JSON.stringify(enlarged)}`);
});

test("popup footer links open separate tabs and dismissing removes only the banner", { timeout: 25_000 }, async (t) => {
  const browser = await launch(t);
  const page = await openPage(browser, (command) => command.type === "presets-get" ? { presets: readPresets() } : idle);
  await page.setViewportSize({ width: 320, height: 600 });
  const targets = [
    [`What's new in v${extensionVersion}?`, "https://khomichenko.com/breaklock/changelog/"],
    ["What's New / Changelog", "https://khomichenko.com/breaklock/changelog/"],
    ["Rate Breaklock", "https://chromewebstore.google.com/detail/mjjidmlampekflkmmdamechmpkidpngf/reviews"],
    ["Contact the author", "https://khomichenko.com/contact-me/"],
  ];
  for (const url of new Set(targets.map(([, url]) => url))) {
    if (new URL(url).hostname === "khomichenko.com") {
      await page.context().route(url, (route) => route.fulfill({ body: "<title>Destination</title>", contentType: "text/html" }));
    }
  }
  await loadPopup(page);
  const banner = page.locator(".popup-whats-new");
  await banner.waitFor();
  const row = page.locator(".popup-footer-row");
  assert.equal((await row.innerText()).trim(), `v${extensionVersion}`);
  for (const [name, url] of targets) {
    const link = page.getByRole("link", { name, exact: true });
    assert.equal(await link.getAttribute("href"), url);
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.equal(await link.getAttribute("rel"), "noopener");
    if (!name.endsWith("?")) assert.equal(await link.getAttribute("title"), name);
    const expected = new URL(url);
    const store = expected.hostname === "chromewebstore.google.com";
    if (store && process.env.BREAKLOCK_REAL_DEMO_REVIEW !== "1") {
      // Managed local Chromium blocks Store navigation. CI exercises the new tab.
      await link.evaluate((node) => node.addEventListener("click", (event) => {
        event.preventDefault();
        node.dataset.activated = String(event.isTrusted);
      }, { once: true }));
      await link.press("Enter");
      assert.equal(await link.getAttribute("data-activated"), "true");
      continue;
    }
    const [tab] = await Promise.all([
      page.context().waitForEvent("page", { timeout: 8_000 }),
      store ? link.click() : link.press("Enter"),
    ]);
    if (store) {
      // The Store can insert the product slug before the item's ID.
      const item = expected.pathname.split("/").at(-2);
      await tab.waitForURL((target) => target.origin === expected.origin &&
        /^\/detail\/(?:[^/]+\/)?[a-p]{32}\/reviews$/.test(target.pathname) &&
        target.pathname.split("/").at(-2) === item, { waitUntil: "domcontentloaded" });
      await tab.waitForFunction(() => /Breaklock/i.test(document.title));
    } else {
      await tab.waitForURL(url);
    }
    assert.equal(await tab.evaluate(() => window.opener), null);
    await tab.close();
  }
  const measure = () => page.locator(".popup-links").evaluate((node) => {
    const slogan = document.querySelector(".footer").getBoundingClientRect();
    return {
      height: node.getBoundingClientRect().height,
      width: document.scrollingElement.scrollWidth,
      scroll: document.scrollingElement.scrollHeight,
      slogan: [slogan.top + window.scrollY, slogan.left, slogan.width, slogan.height],
    };
  });
  const visible = await measure();
  assert.equal(visible.width, 320);
  assert.ok(visible.scroll <= 625, JSON.stringify(visible));
  const capture = process.env.BREAKLOCK_POPUP_FOOTER_SCREENSHOTS;
  async function screenshot(name) {
    if (!capture) return;
    await mkdir(capture, { recursive: true });
    await page.locator("main").screenshot({ path: join(capture, name), scale: "css" });
  }
  await page.evaluate(() => document.activeElement.blur());
  await screenshot("whats-new-visible.png");
  await page.getByRole("button", { name: "Dismiss what's new" }).press("Enter");
  const hidden = await measure();
  assert.equal(await banner.boundingBox(), null);
  assert.equal(hidden.height, await row.evaluate((node) => node.getBoundingClientRect().height));
  assert.ok(hidden.height < visible.height);
  assert.equal(hidden.scroll, 600);
  assert.deepEqual(hidden.slogan, visible.slogan);
  assert.equal(await row.locator("a").first().evaluate((link) => link === document.activeElement), true);
  await page.evaluate(() => document.activeElement.blur());
  await screenshot("whats-new-dismissed.png");
  await page.reload();
  await row.waitFor();
  assert.equal(await banner.isVisible(), false);
  for (const [name] of targets.slice(1)) assert.equal(await page.getByRole("link", { name, exact: true }).isVisible(), true);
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
    for (const path of ["/", "/?demo=%221%22", "/?source=popup&app=%221%22", "/privacy", "/support", "/?install=1&platform=ios"]) {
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

test("the dashboard links to the protected archive and has no public ZIP routes", async () => {
  const assets = new URL("../.vercel/output/static/", import.meta.url);
  const archives = (await readdir(assets, { recursive: true })).filter((path) => path.endsWith(".zip")).sort();
  assert.deepEqual(archives, []);
  const { default: handler } = await import("../.vercel/output/functions/__server.func/index.mjs");
  const origin = "https://breaklock-two.vercel.app/";
  const response = await handler.fetch(new Request(origin), {});
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes(`href="${privateDownload}"`));
  assert.match(html.replaceAll("<!-- -->", ""), /Version 1\.3\.24/);
  assert.doesNotMatch(html, /1\.3\.16|Pomodoro Timer for Deep Work|Frequently asked questions/);
  for (const path of ["breaklock.zip", "breaklock-1.3.16-cws.zip", "breaklock-1.3.23-cws.zip", "breaklock-1.3.24-cws.zip", new URL(privateDownload).pathname]) {
    const download = await handler.fetch(new Request(new URL(path, origin)), {});
    assert.equal(download.status, 404, path);
    assert.match(download.headers.get("content-type") ?? "", /^text\/html\b/, path);
  }
});
