import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";
import { AUTHOR_CONTACT_URL, REVIEW_URL } from "../extension/reviews.js";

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

async function openPanel(page, label) {
  const [panel] = await Promise.all([
    page.context().waitForEvent("page"),
    page.getByRole("link", { name: label, exact: true }).click(),
  ]);
  await panel.waitForLoadState("domcontentloaded");
  await panel.clock.install({ time: await page.evaluate(() => Date.now()) });
  await panel.reload();
  return panel;
}

async function setMinutes(settings, label, value) {
  const input = settings.locator("[data-manual]").getByRole("spinbutton", { name: label, exact: true });
  await input.fill(String(value));
  await input.blur();
  await settings.waitForFunction((expected) => {
    const timer = JSON.parse(localStorage.getItem("breaklock"));
    return timer?.[expected.field] === expected.value;
  }, { field: label === "Focus minutes" ? "workMinutes" : "breakMinutes", value });
}

const readTimer = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("breaklock")));

test("demo presets select, create, edit, delete and persist alongside manual settings", options, async (t) => {
  const { page, url } = await fixture(t);
  await page.goto(url);
  await page.getByRole("link", { name: "Try Breaklock" }).click();
  const chooser = page.getByRole("combobox", { name: "Focus presets" });
  await chooser.getByText("Quick Focus — 30 / 10 min", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await chooser.inputValue(), "@default");
  await chooser.selectOption({ label: "Deep Work — 60 / 30 min" });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("breaklock"))?.workMinutes === 60);
  await page.getByText("60:00", { exact: true }).waitFor();
  assert.equal(await page.getByRole("spinbutton", { name: "Work minutes" }).inputValue(), "60");
  assert.equal(await page.getByRole("spinbutton", { name: "Rest minutes" }).inputValue(), "30");
  await page.getByRole("button", { name: "Increase work time" }).click();
  await page.getByText("61:00", { exact: true }).waitFor();
  assert.equal(await chooser.inputValue(), "@custom");
  await page.getByRole("button", { name: "Decrease rest time" }).click();
  await page.getByText("61 minutes of focus. 29 minutes of recovery.").waitFor();
  await chooser.selectOption("deep");
  await page.getByText("60:00", { exact: true }).waitFor();
  await shot(page, "05-main");
  await chooser.click();
  await shot(page, "05-preset-dropdown");
  await page.keyboard.press("Escape");
  const settings = await openPanel(page, "Manage presets");
  assert.equal(new URL(settings.url()).pathname, "/settings");
  const presets = settings.locator("#focus-presets");
  await presets.getByRole("button", { name: "+ Add preset" }).click();
  const editor = presets.locator("[data-editor]");
  const name = editor.getByRole("textbox", { name: "Preset name" });
  const focus = editor.getByRole("spinbutton", { name: "Focus minutes" });
  const rest = editor.getByRole("spinbutton", { name: "Break minutes" });
  await name.fill("Writing");
  await focus.fill("38");
  await rest.fill("8");
  await editor.getByRole("button", { name: "Save preset" }).click();
  await presets.getByText("38 min focus · 8 min break", { exact: true }).waitFor();
  await presets.getByRole("button", { name: "Edit Writing", exact: true }).click();
  await name.fill("Writing sprint");
  await focus.fill("40");
  await editor.getByRole("button", { name: "Save preset" }).click();
  await presets.getByText("40 min focus · 8 min break", { exact: true }).waitFor();
  const customLabel = "Writing sprint — 40 / 8 min";
  await chooser.selectOption({ label: customLabel });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("breaklock"))?.workMinutes === 40);
  await page.reload();
  await chooser.getByText(customLabel, { exact: true }).waitFor({ state: "attached" });
  assert.equal((await readTimer(page)).breakMinutes, 8);
  settings.once("dialog", (dialog) => dialog.accept());
  await presets.getByRole("button", { name: "Delete Writing sprint" }).click();
  await chooser.getByText(customLabel, { exact: true }).waitFor({ state: "detached" });
  await setMinutes(settings, "Focus minutes", 7);
  assert.equal((await readTimer(page)).workMinutes, 7);
  assert.equal(await chooser.locator("option").count(), 5);
  await chooser.selectOption("quick");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("breaklock"))?.workMinutes === 30);
  await chooser.selectOption("@custom");
  await page.getByText("07:00", { exact: true }).waitFor();
  assert.equal((await readTimer(page)).breakMinutes, 8);
  await settings.close();
});

test("demo records observed timer activity and rotates the break, activities, and review together", options, async (t) => {
  const { page, context, url } = await fixture(t);
  await page.goto(`${url}/?demo=1`);
  let statistics = await openPanel(page, "Statistics");
  assert.equal(new URL(statistics.url()).pathname, "/statistics");
  await statistics.getByText("No timer activity recorded for this period.").waitFor();
  await statistics.close();
  const settings = await openPanel(page, "Settings");
  await setMinutes(settings, "Focus minutes", 1);
  await setMinutes(settings, "Break minutes", 1);
  await settings.close();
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
  const review = page.locator(".feedback-content > p:first-child:not(.feedback-contact)");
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
  statistics = await openPanel(page, "Statistics");
  await statistics.getByRole("meter").first().waitFor();
  const today = statistics.locator(".daily section").first();
  assert.equal(await today.getByText("1", { exact: true }).count(), 2);
  const { days, cursor } = await readStats();
  const [day] = Object.values(days);
  assert.ok(day.focusMs >= completedFocus.focusMs &&
    day.focusMs <= completedFocus.focusMs + cursor.at - rest.endsAt, JSON.stringify({ day, cursor }));
  assert.ok(day.breakMs >= 59_000 && day.breakMs <= 60_000, JSON.stringify(day));
  assert.equal(await today.getByText(day.breakMs < 60_000 ? "<1 min" : "1 min", { exact: true }).count(),
    day.breakMs < 60_000 ? 1 : 2);
  assert.equal(await statistics.locator(".history li").count(), 7);
  await shot(statistics, "05-statistics");
  await statistics.getByLabel("Period").selectOption("30");
  assert.equal(await statistics.locator(".history li").count(), 30);
  statistics.once("dialog", (dialog) => dialog.dismiss());
  await statistics.getByRole("button", { name: "Clear statistics" }).click();
  assert.equal(await statistics.locator(".history li").count(), 30);
  statistics.once("dialog", (dialog) => dialog.accept());
  await statistics.getByRole("button", { name: "Clear statistics" }).click();
  await statistics.getByText("Statistics cleared.").waitFor();
  await statistics.getByText("No timer activity recorded for this period.").waitFor();
  await statistics.close();
  await page.getByRole("button", { name: "Stop session" }).click();
  await page.getByRole("button", { name: "Start break" }).click();
  await page.getByText(/Got a spare minute/).waitFor();
  assert.notEqual(await page.locator(".message h1").innerText(), first);
  await page.reload();
  assert.match(await review.innerText(), /^Got a spare minute/);
});

test("demo feedback is compact, accessible, and keeps its visibility across tabs and breaks", options, async (t) => {
  const { page, context, url } = await fixture(t);
  await context.route(AUTHOR_CONTACT_URL, (route) => route.fulfill({ contentType: "text/html", body: "<title>Contact fixture</title>" }));
  await page.goto(url + "/?demo=1");
  await page.getByRole("button", { name: "Start session" }).click();
  await page.getByText("Focus session", { exact: true }).waitFor();
  const work = await readTimer(page);
  await page.clock.setSystemTime(work.endsAt + 10);
  const hide = page.getByRole("button", { name: "Hide feedback area" });
  const show = page.getByRole("button", { name: "Show feedback area" });
  const rate = page.getByRole("link", { name: "Rate Breaklock" });
  const author = page.getByRole("link", { name: "Contact the author" });
  await hide.waitFor();
  for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const layout = await page.locator(".screen").evaluate((screen) => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      main: screen.querySelector("main").getBoundingClientRect().width,
      footer: screen.querySelector("footer").getBoundingClientRect().bottom,
      countdown: Number.parseFloat(getComputedStyle(screen.querySelector(".countdown")).fontSize),
      heading: Number.parseFloat(getComputedStyle(screen.querySelector(".message h1")).fontSize),
    }));
    assert.equal(layout.width, width, `horizontal overflow at ${width} × ${height}`);
    assert.equal(layout.height, height, `vertical overflow at ${width} × ${height}`);
    assert.ok(layout.main <= 768 && layout.footer <= height && layout.countdown > layout.heading);
  }
  // A short, narrow viewport and enlarged text need reflow and vertical access.
  await page.setViewportSize({ width: 320, height: 480 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await author.scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.ok(await page.evaluate(() => window.scrollY > 0));
  const zoomedLink = await author.boundingBox();
  assert.ok(zoomedLink.y >= 0 && zoomedLink.y + zoomedLink.height <= 480);
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await page.setViewportSize({ width: 1040, height: 900 });
  const deadline = (await readTimer(page)).endsAt;
  const review = await page.locator(".feedback-content > p:first-child").innerText();
  assert.match(review, /^Plot twist:/);
  assert.equal(await rate.getAttribute("href"), REVIEW_URL);
  assert.equal(await author.getAttribute("href"), AUTHOR_CONTACT_URL);
  assert.equal(await author.getAttribute("target"), "_blank");
  await shot(page, "task10-feedback-visible-desktop");
  const [tab] = await Promise.all([context.waitForEvent("page"), author.click()]);
  await tab.waitForURL(AUTHOR_CONTACT_URL);
  assert.equal(await tab.title(), "Contact fixture");
  await tab.close();
  const other = await context.newPage();
  await other.clock.install({ time: await page.evaluate(() => Date.now()) });
  await other.goto(url + "/?demo=1");
  await other.getByRole("button", { name: "Hide feedback area" }).waitFor();
  await page.setViewportSize({ width: 360, height: 680 });
  await shot(page, "task10-feedback-visible-mobile");
  const expandedHeight = (await page.locator(".feedback").boundingBox()).height;
  await hide.press("Enter");
  await show.waitFor();
  await other.getByRole("button", { name: "Show feedback area" }).waitFor();
  assert.equal(await author.isVisible(), false);
  assert.equal(await rate.isVisible(), false);
  assert.equal(await page.locator(".feedback-content").boundingBox(), null);
  assert.ok((await page.locator(".feedback").boundingBox()).height < expandedHeight);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  assert.equal((await readTimer(page)).endsAt, deadline);
  await shot(page, "task10-feedback-hidden-mobile");
  await page.setViewportSize({ width: 1040, height: 900 });
  await shot(page, "task10-feedback-hidden-desktop");
  await page.reload();
  await show.waitFor();
  await other.close();
  await page.clock.setSystemTime(deadline + 10);
  await page.getByText("Focus session", { exact: true }).waitFor();
  await page.clock.setSystemTime((await readTimer(page)).endsAt + 10);
  await show.waitFor();
  await show.click();
  await author.waitFor();
  assert.notEqual(await page.locator(".feedback-content > p:first-child").innerText(), review);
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
  const settings = await openPanel(page, "Settings");
  const mode = (value) => settings.locator(`input[name=reminder][value=${value}]`);
  await settings.locator("[data-reminder]:enabled").waitFor();
  assert.equal(await mode("voice").isChecked(), true);
  assert.equal(await settings.getByRole("combobox", { name: "Reminder voice" }).inputValue(), "eryn");
  assert.equal(await settings.evaluate(() => localStorage.getItem("breaklock-demo-reminder-mode")), null);
  await settings.reload();
  await settings.locator("[data-reminder]:enabled").waitFor();
  assert.equal(await mode("voice").isChecked(), true);
  await setMinutes(settings, "Focus minutes", 4);
  await page.getByRole("button", { name: "Start session" }).click();
  const extend = page.getByRole("button", { name: "+5 min", exact: true });
  await extend.waitFor();
  const original = await readTimer(page);
  await page.clock.setSystemTime(original.endsAt - 180_000 + 25);
  await page.waitForFunction(() => window.demoClips.length === 1);
  assert.match((await page.evaluate(() => window.demoClips))[0], /eryn-three-.*\.ogg$/);
  await settings.getByRole("combobox", { name: "Reminder voice" }).selectOption("benjamin");
  await settings.getByText("Reminder voice saved.", { exact: true }).waitFor();
  await extend.click();
  await extend.waitFor({ state: "hidden" });
  const extended = await readTimer(page);
  assert.equal(extended.endsAt - original.endsAt, 300_000);
  await page.clock.setSystemTime(extended.endsAt - 60_000 + 25);
  await page.waitForFunction(() => window.demoClips.length === 2);
  assert.match((await page.evaluate(() => window.demoClips))[1], /benjamin-one-.*\.ogg$/);

  async function startShort(reminderMode) {
    await page.getByRole("button", { name: "Stop session" }).click();
    await page.getByRole("button", { name: "Just stop" }).click();
    await settings.clock.setSystemTime(await page.evaluate(() => Date.now()));
    await setMinutes(settings, "Focus minutes", 2);
    await mode(reminderMode).check();
    await settings.waitForFunction((value) => JSON.parse(localStorage.getItem("breaklock-demo-reminder-mode")) === value, reminderMode);
    await settings.reload();
    await settings.locator("[data-reminder]:enabled").waitFor();
    assert.equal(await mode(reminderMode).isChecked(), true);
    await page.getByRole("button", { name: "Start session" }).click();
    await extend.waitFor();
    const timer = await readTimer(page);
    await page.clock.setSystemTime(timer.endsAt - 60_000 + 25);
  }
  await startShort("sound");
  await page.waitForFunction(() => window.demoClips.length === 3);
  assert.match((await page.evaluate(() => window.demoClips))[2], /double-chime-.*\.ogg$/);
  await startShort("off");
  const silent = await readTimer(page);
  await page.clock.setSystemTime(silent.endsAt + 30);
  await page.getByText("Demo break. Other websites remain available.").waitFor();
  assert.equal((await page.evaluate(() => window.demoClips)).length, 3);
});

test("web Settings plays the six voices and both chimes without interrupting the running demo timer", options, async (t) => {
  const { page, context, url } = await fixture(t);
  await context.addInitScript(() => {
    globalThis.previewAudio = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      globalThis.previewAudio.push(this);
      return play.call(this);
    };
  });
  await page.goto(`${url}/?demo=1`);
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await page.getByText("Focus session", { exact: true }).waitFor();
  const start = await readTimer(page);
  const settings = await openPanel(page, "Settings");
  await settings.locator("[data-reminder]:enabled").waitFor();
  assert.equal(await settings.locator("input[value=voice]").isChecked(), true);
  assert.equal(await settings.getByRole("button", { name: /Play preview/ }).count(), 2);
  assert.match(await settings.getByText(/Your break starts in three minutes/).innerText(), /Start wrapping up your work/);
  assert.match(await settings.getByText(/One minute until your break/).innerText(), /Finish what you’re doing and get ready to rest/);
  const picker = settings.getByRole("combobox", { name: "Reminder voice" });
  assert.equal(await picker.inputValue(), "eryn");
  await shot(settings, "07-voice-profiles");
  const clips = ["eryn", "benjamin", "serena"].flatMap((voice) =>
    [[3, `${voice}-three`, voice], [1, `${voice}-one`, voice]]);
  clips.push([3, "chime"], [1, "double-chime"]);
  for (const [index, [minutes, clip, voice]] of clips.entries()) {
    if (voice && index && index % 2 === 0) {
      await picker.selectOption(voice);
      await settings.getByText("Reminder voice saved.", { exact: true }).waitFor();
      assert.equal(await settings.evaluate((old) => globalThis.previewAudio[old].paused, index - 1), true);
    }
    if (!voice && index === 6) {
      await settings.locator("input[value=sound]").check();
      assert.equal(await picker.isVisible(), false);
      assert.equal(await settings.evaluate(() => globalThis.previewAudio[5].paused), true);
      await settings.getByText("Single chime", { exact: true }).waitFor();
      await settings.getByText("Double chime", { exact: true }).waitFor();
    }
    await settings.getByRole("button", { name: new RegExp(`Play preview, ${minutes} minute`) }).click();
    await settings.waitForFunction((i) => globalThis.previewAudio[i]?.currentTime > 0, index);
    const preview = await settings.evaluate(async (i) => {
      const url = globalThis.previewAudio[i].currentSrc;
      const playing = globalThis.previewAudio.filter((audio) => !audio.paused).length;
      const response = await fetch(url);
      const decoded = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(await response.arrayBuffer());
      return { url, playing, duration: decoded.duration };
    }, index);
    assert.match(preview.url, new RegExp(`/assets/${clip}-[^/]+\\.ogg$`));
    assert.equal(preview.playing, 1);
    assert.ok(voice ? preview.duration >= 3.5 && preview.duration <= 5.5
      : Math.abs(preview.duration - (minutes === 3 ? 1 : 2)) < 0.15, JSON.stringify(preview));
  }
  await settings.getByRole("button", { name: "Stop preview" }).click();
  assert.equal(await settings.evaluate(() => globalThis.previewAudio.every((element) => element.paused)), true);
  await settings.locator("input[value=off]").check();
  await settings.getByText("Reminder preference saved.", { exact: true }).waitFor();
  assert.equal(await settings.getByRole("button", { name: /Play preview/ }).count(), 0);
  assert.equal(await picker.isVisible(), false);
  await settings.reload();
  await settings.locator("[data-reminder]:enabled").waitFor();
  assert.equal(await settings.locator("input[value=off]").isChecked(), true);
  await settings.locator("input[value=voice]").check();
  await settings.getByText("Reminder preference saved.", { exact: true }).waitFor();
  assert.equal(await picker.inputValue(), "serena");
  await settings.setViewportSize({ width: 390, height: 844 });
  await shot(settings, "07-voice-profiles-mobile");
  assert.equal(await settings.evaluate(() => document.documentElement.scrollWidth), 390);
  await settings.close();
  assert.equal(await page.evaluate(() => localStorage.getItem("breaklock-demo-reminder-receipt")), null);
  assert.equal((await readTimer(page)).endsAt, start.endsAt);
  await page.getByRole("button", { name: "+5 min", exact: true }).click();
  await page.waitForFunction((endsAt) => JSON.parse(localStorage.getItem("breaklock")).endsAt === endsAt, start.endsAt + 300_000);
});

for (const voice of ["eryn", "benjamin", "serena"]) {
  test(`web timer schedules both ${voice} recordings across a page reload`, options, async (t) => {
    const { page, url } = await fixture(t);
    await page.addInitScript((chosen) => {
      if (chosen !== "eryn") {
        localStorage.setItem("breaklock-demo-reminder-mode", JSON.stringify("voice"));
        localStorage.setItem("breaklock-demo-reminder-voice", JSON.stringify(chosen));
      }
      globalThis.scheduledVoice = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        this.addEventListener("ended", () => globalThis.scheduledVoice.push(this.currentSrc), { once: true });
        return play.call(this);
      };
    }, voice);
    await page.goto(`${url}/?demo=1`);
    await page.getByRole("button", { name: "Start session", exact: true }).click();
    await page.getByText("Focus session", { exact: true }).waitFor();
    const started = await readTimer(page);
    await page.clock.setSystemTime(started.endsAt - 180_000 + 20);
    await page.waitForFunction(() => globalThis.scheduledVoice.length === 1);
    assert.match((await page.evaluate(() => globalThis.scheduledVoice))[0], new RegExp(`/${voice}-three-[^/]+\\.ogg$`));

    await page.reload();
    await page.getByText("Focus session", { exact: true }).waitFor();
    assert.equal((await readTimer(page)).endsAt, started.endsAt);
    await page.waitForFunction(() => document.querySelector(".timer .time")?.textContent.startsWith("02:"));
    await page.clock.setSystemTime(started.endsAt - 60_000 + 20);
    await page.waitForFunction(() => globalThis.scheduledVoice.length === 1);
    assert.match((await page.evaluate(() => globalThis.scheduledVoice))[0], new RegExp(`/${voice}-one-[^/]+\\.ogg$`));
  });
}

test("the web timer shares the popup's 320 px layout and typography", options, async (t) => {
  const { page, context, url } = await fixture(t);
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto(`${url}/?demo=1`);
  await page.getByText("Extension not connected. Website blocking is not active.").waitFor();
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 320, height: 650 });
  await popup.clock.setFixedTime(time);
  const directory = process.env.BREAKLOCK_EXTENSION_DIR ?? new URL("../extension/", import.meta.url);
  const asset = (file) => typeof directory === "string" ? join(directory, file) : new URL(file, directory);
  await popup.route("http://breaklock-popup.test/**", async (route) => {
    const file = new URL(route.request().url()).pathname.slice(1);
    const mime = { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png" };
    const body = await readFile(asset(file)).catch(() => null);
    await route.fulfill(body ? { body, contentType: mime[file.split(".").at(-1)] } : { status: 404 });
  });
  const { version } = JSON.parse(await readFile(asset("manifest.json"), "utf8"));
  await popup.addInitScript((version) => {
    let state = { enabled: false, phase: "off", workMinutes: 30, breakMinutes: 15, endsAt: null, allowHosts: [] };
    Object.defineProperty(globalThis.chrome, "runtime", { value: {
      getManifest: () => ({ version }),
      async sendMessage(message) {
        if (message.type === "presets-get") return { presets: [] };
        if (message.type === "enable") state = { ...state, enabled: true, phase: "work", endsAt: Date.now() + 30 * 60_000 };
        return state;
      },
    } });
  }, version);
  await popup.goto("http://breaklock-popup.test/popup.html");

  const dimensions = (target, selectors) => target.evaluate((keys) => keys.map((key) => {
    const node = document.querySelector(key);
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return [key, box.x, box.y, box.width, box.height, style.fontFamily, style.fontSize,
      style.fontWeight, style.lineHeight, style.color, style.backgroundColor];
  }), selectors);
  const start = (target) => target.getByRole("button", { name: "Start session", exact: true });
  await start(popup).waitFor();
  const core = [".brand", ".phase", ".time", ".slogan", ".hint", ".timer > .action"];
  const idle = [...core, ".settings .row", ".settings .row + .row", ".step button", ".step input"];
  assert.deepEqual(await dimensions(page, idle), await dimensions(popup, idle));
  assert.equal((await dimensions(page, [".time"]))[0][6], "66px");
  await Promise.all([start(page).click(), start(popup).click()]);
  for (const target of [page, popup]) await target.getByRole("button", { name: "+5 min", exact: true }).waitFor();
  const active = [...core, ".progress", ".end", ".extend-focus"];
  assert.deepEqual(await dimensions(page, active), await dimensions(popup, active));
  assert.equal((await dimensions(page, [".time"]))[0][6], "80px");
  await popup.close();
});


test("the web demo keeps its What's New preference across reloads", options, async (t) => {
  const { page, url } = await fixture(t);
  const { version } = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url), "utf8"));
  const demo = `${url}/?demo=1`;
  await page.goto(demo);
  const banner = page.getByRole("link", { name: `What's new in v${version}?` });
  await banner.waitFor();
  await page.getByRole("button", { name: "Dismiss what's new" }).click();
  assert.equal(await banner.isVisible(), false);
  await page.reload();
  const footer = page.getByRole("navigation", { name: "Breaklock links" });
  await footer.waitFor();
  assert.equal(await page.evaluate((current) => localStorage.getItem(`whatsNewDismissed:${current}`), version), "true");
  assert.equal(await banner.isVisible(), false);
  assert.equal(await footer.getByRole("link").count(), 3);
});
