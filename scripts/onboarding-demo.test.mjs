import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";

const screenshots = process.env.BREAKLOCK_WELCOME_SCREENSHOTS;
const captureFile = process.env.BREAKLOCK_WELCOME_CAPTURE;

async function fixture(t) {
  let origin = "https://breaklock-two.vercel.app";
  const captured = captureFile ? JSON.parse(await readFile(captureFile, "utf8")) : null;
  if (!captured) {
    const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
    t.after(() => new Promise((resolve) => site.httpServer.close(resolve)));
    origin = `http://127.0.0.1:${site.httpServer.address().port}`;
  }
  const browser = await chromium.launch({ channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH });
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1150, height: 1050 } });
  const missing = [];
  if (captured) {
    await context.route(`${origin}/**`, (route) => {
      const path = new URL(route.request().url());
      const entry = captured[path.pathname + path.search];
      if (!entry) {
        missing.push(path.pathname + path.search);
        return route.abort();
      }
      return route.fulfill({ status: 200, contentType: entry.mime, body: entry.body });
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.deepEqual(missing, []);
  });
  return { page, origin };
}

async function shot(page, name) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: join(screenshots, `${name}.png`), fullPage: true });
}

test("onboarding offers presets and custom durations and starts a standalone timer once", { timeout: 25_000 }, async (t) => {
  const { page, origin } = await fixture(t);
  await page.addInitScript(() => {
    globalThis.welcomeChromeCalls = [];
    Object.defineProperty(globalThis.chrome, "runtime", { value: {
      sendMessage(_id, message, reply) {
        globalThis.welcomeChromeCalls.push(message);
        reply(null);
      },
    } });
  });
  const response = await page.goto(`${origin}/?demo=onboarding`);
  assert.equal(response.status(), 200);
  await page.getByRole("heading", { name: "Find your rhythm." }).waitFor();
  await page.getByText("Onboarding demo", { exact: true }).waitFor();
  assert.equal(await page.getByText("Successfully installed", { exact: true }).count(), 0);
  assert.equal(await page.getByRole("checkbox").count(), 0);
  await page.getByText("Pinning is optional. This demo can’t read your Chrome toolbar.").waitFor();
  await page.getByText("The demo runs a timer in this tab. Other websites remain available.").waitFor();
  const start = page.getByRole("button", { name: /Start my first focus session/ });
  const focus = page.getByRole("spinbutton", { name: "Focus minutes" });
  const rest = page.getByRole("spinbutton", { name: "Break minutes" });
  assert.equal(await focus.inputValue(), "30");
  assert.equal(await rest.inputValue(), "15");
  assert.equal(await page.evaluate(() => localStorage.getItem("breaklock")), null);
  for (const [name, minutes, breakMinutes] of [["Quick Focus", "30", "10"], ["Balanced Focus", "45", "15"], ["Deep Work", "60", "30"]]) {
    const preset = page.getByRole("button", { name: new RegExp(name) });
    await preset.focus();
    await preset.press("Enter");
    assert.equal(await focus.inputValue(), minutes);
    assert.equal(await rest.inputValue(), breakMinutes);
    assert.equal(await preset.getAttribute("aria-pressed"), "true");
  }
  await page.getByRole("button", { name: /Balanced Focus/ }).click();
  await shot(page, "onboarding-demo-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await shot(page, "onboarding-demo-mobile");
  await focus.fill("181");
  await start.click();
  assert.equal(await page.evaluate(() => localStorage.getItem("breaklock")), null);
  await focus.fill("20");
  await rest.fill("7");
  assert.match(await start.innerText(), /20 min/);
  await start.click();
  await page.getByText("Focus session", { exact: true }).waitFor();
  await page.getByText("Extension not connected. Website blocking is not active.").waitFor();
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem("breaklock")));
  assert.equal(state.phase, "work");
  assert.equal(state.workMinutes, 20);
  assert.equal(state.breakMinutes, 7);
  assert.ok(state.endsAt - Date.now() > 19 * 60_000);
  assert.deepEqual(await page.evaluate(() => globalThis.welcomeChromeCalls), []);
  assert.equal(await start.count(), 0);
  await shot(page, "onboarding-started-demo");
});

test("skip opens the existing demo without creating a focus session", { timeout: 20_000 }, async (t) => {
  const { page, origin } = await fixture(t);
  await page.goto(`${origin}/?demo=onboarding`);
  await page.getByRole("button", { name: "I’ll start later" }).click();
  await page.waitForURL((url) => ["1", '"1"'].includes(url.searchParams.get("demo")));
  await page.getByRole("button", { name: "Start session", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("breaklock"))?.enabled), undefined);
  assert.equal(await page.getByRole("button", { name: "Statistics", exact: true }).isVisible(), true);
});
