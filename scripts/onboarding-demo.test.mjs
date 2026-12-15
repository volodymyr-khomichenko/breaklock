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
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
  const missing = [];
  if (captured) {
    await context.route(`${origin}/**`, (route) => {
      const path = new URL(route.request().url());
      const entry = captured[path.pathname + path.search];
      if (!entry) {
        missing.push(path.pathname + path.search);
        return route.abort();
      }
      return route.fulfill({ status: 200, contentType: entry.mime, body: entry.base64 ? Buffer.from(entry.base64, "base64") : entry.body });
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

test("onboarding shows a responsive guide with six locally bundled screenshots", { timeout: 25_000 }, async (t) => {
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
  await page.getByRole("heading", { name: "Welcome to Breaklock!" }).waitFor();
  assert.equal(await page.getByText(/Your extension is ready/).count(), 0);
  const headings = await page.getByRole("list", { name: "Quick Start Guide" }).getByRole("heading").allTextContents();
  assert.deepEqual(headings, ["Pin Breaklock", "Open Breaklock", "Choose your rhythm", "Customize reminders", "Start your first session"]);
  await page.getByRole("heading", { name: "During breaks, Breaklock helps you disconnect." }).waitFor();
  const images = page.locator(".welcome-picture");
  assert.equal(await images.count(), 6);
  assert.equal(await images.evaluateAll(async (pictures) => {
    await Promise.all(pictures.map((image) => image.decode()));
    return pictures.every((image) => image.naturalWidth > 0 && image.alt && new URL(image.src).origin === location.origin);
  }), true);
  assert.equal(await page.locator(".welcome input, .welcome button, .welcome select, .welcome a").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("breaklock")), null);
  assert.deepEqual(await page.evaluate(() => globalThis.welcomeChromeCalls), []);
  const layout = () => page.locator(".welcome-step").evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().top));
  const desktop = await layout();
  assert.deepEqual(desktop.slice(0, 3), Array(3).fill(desktop[0]));
  assert.equal(desktop[3], desktop[4]);
  assert.ok(desktop[3] > desktop[0]);
  await shot(page, "onboarding-demo-desktop");

  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  const mobile = await layout();
  assert.equal(new Set(mobile).size, 5);
  assert.deepEqual(mobile, [...mobile].sort((a, b) => a - b));
  await shot(page, "onboarding-demo-mobile");
  await page.setViewportSize({ width: 320, height: 680 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});

test("opening the onboarding preview preserves the existing standalone web timer", { timeout: 20_000 }, async (t) => {
  const { page, origin } = await fixture(t);
  await page.goto(`${origin}/?demo=1`);
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await page.getByText("Focus session", { exact: true }).waitFor();
  const before = await page.evaluate(() => localStorage.getItem("breaklock"));
  assert.equal(JSON.parse(before).phase, "work");
  await page.goto(`${origin}/?demo=onboarding`);
  await page.getByRole("heading", { name: "Welcome to Breaklock!" }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("breaklock")), before);
  await page.goto(`${origin}/?demo=1`);
  await page.getByText("Focus session", { exact: true }).waitFor();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("breaklock")));
  assert.equal(after.endsAt, JSON.parse(before).endsAt);
});
