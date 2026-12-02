/* global chrome */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

const CHROME = "/opt/pw-browsers/chromium-1148/chrome-linux/chrome";

test("the cover stays up under Trusted Types and a replaced stylesheet list", { timeout: 40000 }, async () => {
  const html = `<!doctype html><html><head></head><body>
    <button id="hit">page</button>
    <script>
      window.hits = 0;
      document.getElementById("hit").addEventListener("click", () => { window.hits += 1; });
      setInterval(() => { document.adoptedStyleSheets = []; }, 40);
    </script>
  </body></html>`;
  const server = createServer((req, res) => {
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "require-trusted-types-for 'script'; trusted-types; style-src 'none'",
    });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const profile = mkdtempSync(join(tmpdir(), "breaklock-tt-"));
  const errors = [];
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: CHROME,
      headless: true,
      args: [
        `--disable-extensions-except=/workspace/extension`,
        `--load-extension=/workspace/extension`,
        "--no-sandbox",
      ],
    });
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 15000 });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
    await worker.evaluate(async (pageUrl) => {
      const now = Date.now();
      await chrome.storage.local.set({
        enabled: true,
        phase: "break",
        endsAt: now + 10 * 60000,
        workMinutes: 30,
        breakMinutes: 15,
        stopAfterBreak: false,
        allowHosts: [],
        breakSet: {
          id: 1,
          slogan: "Rest",
          subtitle: "Pause",
          activities: [{ title: "Walk", description: "Stand", svg: '<path d="M1 1"/><script/>' }],
        },
      });
      const [tab] = await chrome.tabs.query({ url: pageUrl });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["top-layer.js"],
        world: "MAIN",
      });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["overlay-policy.js", "content.js"],
      });
    }, `http://127.0.0.1:${port}/*`);
    await page.waitForSelector("#breaklock-lock-host", { timeout: 5000 });
    await page.waitForTimeout(250);
    const covered = await page.evaluate(() => {
      const host = document.getElementById("breaklock-lock-host");
      const button = document.getElementById("hit");
      const box = button.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      const style = getComputedStyle(host);
      return {
        position: style.position,
        pointerEvents: style.pointerEvents,
        zIndex: style.zIndex,
        blocked: top === host,
        styleTags: document.querySelectorAll("style").length,
        scripts: document.querySelectorAll("script").length,
      };
    });
    assert.equal(covered.position, "fixed");
    assert.equal(covered.pointerEvents, "auto");
    assert.equal(covered.zIndex, "2147483647");
    assert.equal(covered.blocked, true);
    assert.equal(covered.styleTags, 0);
    assert.equal(covered.scripts, 1);
    const box = await page.locator("#hit").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await page.evaluate(() => window.hits), 0);

    await worker.evaluate(async () => {
      await chrome.storage.local.set({ enabled: false, phase: "off", endsAt: null, breakSet: null });
    });
    await page.waitForSelector("#breaklock-lock-host", { state: "detached", timeout: 5000 });
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await page.evaluate(() => window.hits), 1);
    assert.deepEqual(errors, []);
  } finally {
    if (context) await context.close();
    server.close();
  }
});

test("modal dialogs, popovers and fullscreen cannot stay above an active break", { timeout: 40000 }, async () => {
  const html = `<!doctype html><html><head></head><body>
    <dialog id="early"><button id="early-btn">Early</button>
      <dialog id="nested"><button id="nested-btn">Nested</button></dialog>
    </dialog>
    <dialog id="late"><button id="late-btn">Late</button></dialog>
    <div id="pop" popover="manual"><button id="pop-btn">Pop</button></div>
    <button id="fs">Fullscreen</button>
    <script>
      window.hits = 0;
      window.keys = 0;
      window.fsOk = false;
      window.fsError = "";
      for (const id of ["early-btn", "nested-btn", "late-btn", "pop-btn"]) {
        document.getElementById(id).addEventListener("click", () => { window.hits += 1; });
      }
      document.getElementById("nested-btn").addEventListener("keydown", (event) => {
        if (event.key === "Enter") window.keys += 1;
      });
      document.getElementById("fs").addEventListener("click", () => {
        document.documentElement.requestFullscreen().then(() => { window.fsOk = true; }).catch((error) => { window.fsError = String(error); });
      });
    </script>
  </body></html>`;
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const profile = mkdtempSync(join(tmpdir(), "breaklock-modal-"));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: CHROME,
      headless: true,
      args: [
        `--disable-extensions-except=/workspace/extension`,
        `--load-extension=/workspace/extension`,
        "--no-sandbox",
      ],
    });
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 15000 });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
    await page.locator("#fs").click();
    await page.waitForTimeout(200);
    const enteredFullscreen = await page.evaluate(() => window.fsOk === true);
    await page.evaluate(() => {
      const early = document.getElementById("early");
      const nested = document.getElementById("nested");
      early.showModal();
      nested.showModal();
      document.getElementById("pop").showPopover();
    });
    await worker.evaluate(async (pageUrl) => {
      const now = Date.now();
      await chrome.storage.local.set({
        enabled: true,
        phase: "break",
        endsAt: now + 10 * 60000,
        workMinutes: 30,
        breakMinutes: 15,
        stopAfterBreak: false,
        allowHosts: [],
        breakSet: { id: 1, slogan: "Rest", subtitle: "Pause", activities: [] },
      });
      const [tab] = await chrome.tabs.query({ url: pageUrl });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["top-layer.js"],
        world: "MAIN",
      });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["overlay-policy.js", "content.js"],
      });
    }, `http://127.0.0.1:${port}/*`);
    await page.waitForSelector("#breaklock-lock-host", { timeout: 5000 });
    await page.waitForTimeout(300);
    const covered = await page.evaluate(() => {
      const host = document.getElementById("breaklock-lock-host");
      const nested = document.getElementById("nested");
      const box = nested.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {
        earlyModal: document.getElementById("early").matches(":modal"),
        nestedModal: nested.matches(":modal"),
        popover: document.getElementById("pop").matches(":popover-open"),
        fullscreen: Boolean(document.fullscreenElement),
        blocked: top === host,
        earlyConnected: document.getElementById("early").isConnected,
        nestedText: nested.textContent,
      };
    });
    assert.equal(covered.earlyModal, false);
    assert.equal(covered.nestedModal, false);
    assert.equal(covered.popover, false);
    assert.equal(covered.fullscreen, false, enteredFullscreen ? "left fullscreen" : "fullscreen unavailable");
    assert.equal(covered.blocked, true);
    assert.equal(covered.earlyConnected, true);
    assert.match(covered.nestedText, /Nested/);
    const size = page.viewportSize();
    await page.mouse.click(size.width / 2, size.height / 2);
    assert.equal(await page.evaluate(() => window.hits), 0);
    assert.equal(
      await page.evaluate(() => {
        document.getElementById("nested-btn").dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
        );
        return window.keys;
      }),
      0,
    );
    const late = await page.evaluate(() => {
      const el = document.getElementById("late");
      let error = "";
      try {
        el.showModal();
      } catch (err) {
        error = String(err);
      }
      return { open: el.open, modal: el.matches(":modal"), error };
    });
    await page.waitForTimeout(300);
    const lateAfter = await page.evaluate(() => {
      const el = document.getElementById("late");
      const host = document.getElementById("breaklock-lock-host");
      const box = el.getBoundingClientRect();
      const x = box.width ? box.x + box.width / 2 : window.innerWidth / 2;
      const y = box.height ? box.y + box.height / 2 : window.innerHeight / 2;
      return {
        modal: el.matches(":modal"),
        topIsHost: document.elementFromPoint(x, y) === host,
      };
    });
    assert.equal(late.open, false);
    assert.equal(late.modal, false);
    assert.equal(lateAfter.modal, false);
    assert.equal(lateAfter.topIsHost, true);

    await worker.evaluate(async () => {
      await chrome.storage.local.set({ enabled: false, phase: "off", endsAt: null, breakSet: null });
    });
    await page.waitForSelector("#breaklock-lock-host", { state: "detached", timeout: 5000 });
    const restored = await page.evaluate(() => ({
      earlyModal: document.getElementById("early").matches(":modal"),
      nestedModal: document.getElementById("nested").matches(":modal"),
      popover: document.getElementById("pop").matches(":popover-open"),
      lateModal: document.getElementById("late").matches(":modal"),
      earlyConnected: document.getElementById("early").isConnected,
      lockFlag: document.documentElement.dataset.breaklockLock || "",
    }));
    assert.equal(restored.earlyModal, true);
    assert.equal(restored.nestedModal, true);
    assert.equal(restored.popover, true);
    assert.equal(restored.lateModal, false);
    assert.equal(restored.earlyConnected, true);
    assert.equal(restored.lockFlag, "");
    await page.evaluate(() => {
      const el = document.getElementById("late");
      el.showModal();
      if (!el.matches(":modal")) throw new Error("showModal stayed blocked after unlock");
      el.close();
    });
    const nestedBox = await page.locator("#nested-btn").boundingBox();
    await page.mouse.click(nestedBox.x + nestedBox.width / 2, nestedBox.y + nestedBox.height / 2);
    assert.equal(await page.evaluate(() => window.hits), 1);
  } finally {
    if (context) await context.close();
    server.close();
  }
});

