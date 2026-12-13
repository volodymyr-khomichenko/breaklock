import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";
import { REVIEW_URL } from "../extension/reviews.js";

const demoUrl = "https://breaklock-two.vercel.app";
const capturePath = process.env.BREAKLOCK_DEMO_CAPTURE;
const screenshots = process.env.BREAKLOCK_DEMO_SCREENSHOTS;
const options = { timeout: 45_000 };
const time = Date.UTC(2026, 11, 13, 10);

async function fixture(t) {
  let url = demoUrl;
  const captured = capturePath && JSON.parse(await readFile(capturePath, "utf8"));
  if (!captured) {
    const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
    t.after(() => new Promise((resolve) => site.httpServer.close(resolve)));
    url = `http://127.0.0.1:${site.httpServer.address().port}`;
  }
  const browser = await chromium.launch({ channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1040, height: 900 }, serviceWorkers: "block" });
  const missing = [];
  if (captured) {
    await context.route(`${demoUrl}/**`, (route) => {
      const request = new URL(route.request().url());
      const path = request.pathname + request.search;
      const entry = captured[path];
      if (!entry) {
        if (route.request().resourceType() !== "image") missing.push(path);
        return route.abort();
      }
      return route.fulfill({
        status: 200, contentType: entry.mime,
        body: entry.base64 ? Buffer.from(entry.base64, "base64") : entry.body,
      });
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.deepEqual(missing, []);
  });
  await page.clock.install({ time });
  return { page, context, url };
}

async function shot(page, name) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: join(screenshots, `${name}.png`), fullPage: true });
}

async function setMinutes(page, label, value) {
  const input = page.getByRole("textbox", { name: label, exact: true });
  await input.fill(String(value));
  await input.blur();
  await page.waitForFunction((expected) => {
    const timer = JSON.parse(localStorage.getItem("breaklock"));
    return timer?.[expected.field] === expected.value;
  }, { field: label === "Work minutes" ? "workMinutes" : "breakMinutes", value });
}

const readTimer = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("breaklock")));

test("demo presets select, create, edit, delete and persist alongside manual settings", options, async (t) => {
  const { page, url } = await fixture(t);
  await page.goto(url);
  await page.getByRole("link", { name: "Try Breaklock" }).click();
  const quick = page.getByRole("button", { name: /Quick Focus/ });
  await quick.waitFor();
  await page.getByRole("button", { name: /Deep Work, 60 min focus/ }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("breaklock"))?.workMinutes === 60);
  await page.getByText("Manage presets", { exact: true }).click();
  const presets = page.getByRole("heading", { name: "Focus presets" }).locator("..");
  const name = presets.getByRole("textbox", { name: "Name" });
  const focus = presets.getByRole("spinbutton", { name: "Focus minutes" });
  const rest = presets.getByRole("spinbutton", { name: "Break minutes" });
  await name.fill("Writing");
  await focus.fill("38");
  await rest.fill("8");
  await presets.getByRole("button", { name: "Save preset" }).click();
  await presets.getByRole("button", { name: "Writing, 38 min focus, 8 min break" }).waitFor();
  await name.fill("Writing sprint");
  await focus.fill("40");
  await presets.getByRole("button", { name: "Save preset" }).click();
  const custom = presets.getByRole("button", { name: "Writing sprint, 40 min focus, 8 min break" });
  await custom.click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("breaklock"))?.workMinutes === 40);
  await shot(page, "03a-presets");
  await page.reload();
  await custom.waitFor();
  assert.equal((await readTimer(page)).breakMinutes, 8);
  await page.getByText("Manage presets", { exact: true }).click();
  await presets.getByRole("combobox", { name: "Preset" }).selectOption({ label: "Writing sprint" });
  await presets.getByRole("button", { name: "Delete preset" }).click();
  await custom.waitFor({ state: "hidden" });
  await setMinutes(page, "Work minutes", 7);
  assert.equal((await readTimer(page)).workMinutes, 7);
  assert.equal(await presets.getByRole("button", { name: /min focus/ }).count(), 3);
});

test("demo records observed timer activity and rotates the break, activities, and review together", options, async (t) => {
  const { page, context, url } = await fixture(t);
  await page.goto(`${url}/?demo=1`);
  const openStatistics = page.getByRole("button", { name: "Statistics", exact: true });
  await openStatistics.click();
  await page.getByText("No timer activity recorded for this period.").waitFor();
  await page.getByRole("button", { name: "Back to timer" }).click();
  await setMinutes(page, "Work minutes", 1);
  await setMinutes(page, "Rest minutes", 1);
  await page.getByRole("button", { name: "Start session" }).click();
  const extend = page.getByRole("button", { name: "+5 min", exact: true });
  await extend.waitFor();
  assert.match(await page.locator(".timer .time").innerText(), /^(01:00|00:5\d)$/);
  await shot(page, "03a-extend-focus");
  const started = await readTimer(page);
  await page.clock.setSystemTime(started.endsAt - 30_000);
  await page.waitForFunction(() => document.querySelector(".time").textContent.startsWith("00:"));
  await page.clock.setSystemTime(started.endsAt + 10);
  await page.getByText("Demo break. Other websites remain available.").waitFor();
  const readStats = () => page.evaluate(() => JSON.parse(localStorage.getItem("breaklock-demo-statistics")));
  const [completedFocus] = Object.values((await readStats()).days);
  assert.equal(completedFocus.focusMs, 60_000);
  const first = await page.locator(".message h1").innerText();
  const rate = page.getByRole("link", { name: "Rate Breaklock" });
  const review = page.locator(".feedback span");
  const firstReview = await review.innerText();
  assert.match(firstReview, /^Plot twist:/);
  assert.equal(await page.locator(".activity").count(), 3);
  assert.equal(await rate.getAttribute("href"), REVIEW_URL);
  assert.equal(await rate.getAttribute("target"), "_blank");
  assert.equal(context.pages().length, 1);
  await shot(page, "03a-break-and-review");
  if (process.env.BREAKLOCK_REAL_DEMO_REVIEW === "1") {
    const [tab] = await Promise.all([context.waitForEvent("page", { timeout: 8_000 }), rate.click()]);
    const expected = new URL(REVIEW_URL);
    const item = expected.pathname.split("/").at(-2);
    await tab.waitForURL((target) => target.origin === expected.origin &&
      /^\/detail\/(?:[^/]+\/)?[a-p]{32}\/reviews$/.test(target.pathname) &&
      target.pathname.split("/").at(-2) === item, { waitUntil: "domcontentloaded" });
    await tab.waitForFunction(() => /Breaklock/i.test(document.title));
    await tab.close();
  } else {
    // The managed local Chromium cannot open the Store. Verify the actual click
    // and the unmodified link while keeping navigation in the native Chrome job.
    await rate.evaluate((link) => link.addEventListener("click", (event) => {
      event.preventDefault();
      link.dataset.activated = String(event.isTrusted);
    }, { once: true }));
    await rate.click();
    assert.equal(await rate.getAttribute("data-activated"), "true");
  }
  const rest = await readTimer(page);
  await page.clock.setSystemTime(rest.endsAt - 30_000);
  await page.waitForFunction(() => document.querySelector(".countdown").textContent.startsWith("00:"));
  await page.clock.setSystemTime(rest.endsAt + 100);
  await openStatistics.click();
  const today = page.locator(".daily section").first();
  assert.equal(await today.getByText("1", { exact: true }).count(), 2);
  const { days, cursor } = await readStats();
  const [day] = Object.values(days);
  assert.ok(day.focusMs >= completedFocus.focusMs &&
    day.focusMs <= completedFocus.focusMs + cursor.at - rest.endsAt, JSON.stringify({ day, cursor }));
  assert.ok(day.breakMs >= 59_000 && day.breakMs <= 60_000, JSON.stringify(day));
  assert.equal(await today.getByText(day.breakMs < 60_000 ? "<1 min" : "1 min", { exact: true }).count(),
    day.breakMs < 60_000 ? 1 : 2);
  assert.equal(await page.locator(".history li").count(), 7);
  await shot(page, "03a-statistics");
  await page.getByLabel("Period").selectOption("30");
  assert.equal(await page.locator(".history li").count(), 30);
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Clear statistics" }).click();
  assert.equal(await page.locator(".history li").count(), 30);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear statistics" }).click();
  await page.getByText("Statistics cleared.").waitFor();
  await page.getByText("No timer activity recorded for this period.").waitFor();
  await page.getByRole("button", { name: "Back to timer" }).click();
  await page.getByRole("button", { name: "Stop session" }).click();
  await page.getByRole("button", { name: "Start break" }).click();
  await page.getByText(/Got a spare minute/).waitFor();
  assert.notEqual(await page.locator(".message h1").innerText(), first);
  await page.reload();
  assert.match(await review.innerText(), /^Got a spare minute/);
});

test("demo plays bundled voice and sound in Chromium, reschedules on extension, and stays silent in Off", options, async (t) => {
  const { page, url } = await fixture(t);
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    window.demoClips = [];
    HTMLMediaElement.prototype.play = function () {
      this.addEventListener("ended", () => window.demoClips.push(this.currentSrc), { once: true });
      return play.call(this);
    };
  });
  await page.goto(`${url}/?demo=1`);
  const mode = page.getByRole("combobox", { name: "Focus reminder" });
  assert.equal(await mode.inputValue(), "off");
  await mode.selectOption("voice");
  await page.reload();
  await mode.waitFor();
  assert.equal(await mode.inputValue(), "voice");
  await shot(page, "03a-voice-reminders");
  await setMinutes(page, "Work minutes", 4);
  await page.getByRole("button", { name: "Start session" }).click();
  const extend = page.getByRole("button", { name: "+5 min", exact: true });
  await extend.waitFor();
  const original = await readTimer(page);
  await page.clock.setSystemTime(original.endsAt - 180_000 + 25);
  await page.waitForFunction(() => window.demoClips.length === 1);
  assert.match((await page.evaluate(() => window.demoClips))[0], /three-.*\.ogg$/);
  await extend.click();
  await extend.waitFor({ state: "hidden" });
  const extended = await readTimer(page);
  assert.equal(extended.endsAt - original.endsAt, 300_000);
  await page.clock.setSystemTime(extended.endsAt - 60_000 + 25);
  await page.waitForFunction(() => window.demoClips.length === 2);
  assert.match((await page.evaluate(() => window.demoClips))[1], /one-.*\.ogg$/);

  async function startShort(reminderMode) {
    await page.getByRole("button", { name: "Stop session" }).click();
    await page.getByRole("button", { name: "Just stop" }).click();
    await setMinutes(page, "Work minutes", 2);
    await mode.selectOption(reminderMode);
    await page.getByRole("button", { name: "Start session" }).click();
    await extend.waitFor();
    const timer = await readTimer(page);
    await page.clock.setSystemTime(timer.endsAt - 60_000 + 25);
  }
  await startShort("sound");
  await page.waitForFunction(() => window.demoClips.length === 3);
  assert.match((await page.evaluate(() => window.demoClips))[2], /data:audio\/ogg|chime-.*\.ogg$/);
  await startShort("off");
  const silent = await readTimer(page);
  await page.clock.setSystemTime(silent.endsAt + 30);
  await page.getByText("Demo break. Other websites remain available.").waitFor();
  assert.equal((await page.evaluate(() => window.demoClips)).length, 3);
});
