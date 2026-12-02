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
