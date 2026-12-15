/* global chrome */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { dismissFirstRun } from "../scripts/extension-browser-fixture.mjs";
import { serveEditor } from "../tests/editor-fixture/server.mjs";
import { AUTHOR_CONTACT_URL, REVIEW_URL, reviewMessage } from "./reviews.js";

const extension = process.env.BREAKLOCK_EXTENSION_DIR || fileURLToPath(new URL(".", import.meta.url));
const cover = "#breaklock-lock-host";
const testOptions = { timeout: 40_000 };
const domFixture = process.env.BREAKLOCK_DOM_FIXTURE === "1";
const editorFixtures = process.env.BREAKLOCK_REAL_EDITORS === "1";

async function serve(t, render) {
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(render(req, res));
  });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function fixture(t, url, frameContext) {
  const profile = await mkdtemp(join(tmpdir(), "breaklock-test-"));
  let context;
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  });
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined,
      headless: true,
      ignoreDefaultArgs: ["--disable-extensions"],
      args: domFixture ? [] : [
        `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      ],
    });
  } catch (cause) {
    throw new Error("Browser fixture could not launch Chromium. Install it through Playwright or set BREAKLOCK_CHROMIUM_PATH.", { cause });
  }
  if (domFixture) return createDomFixture(context, url, frameContext);

  const worker = context.serviceWorkers()[0] ??
    await context.waitForEvent("serviceworker", { timeout: 8_000 }).catch((cause) => {
      throw new Error("Browser fixture loaded no Breaklock service worker. Use Chromium with unpacked extensions enabled.", { cause });
    });
  await dismissFirstRun(context, worker);
  const commands = await context.newPage();
  await commands.goto(new URL("popup.html", worker.url()).href);
  const page = await context.newPage();

  return {
    page,
    async load() {
      await page.goto(url);
      await page.bringToFront();
    },
    async open() {
      const tab = await context.newPage();
      await tab.goto(url);
      return tab;
    },
    async openWithColdWorker() {
      const workerUrl = worker.url();
      // Stop the popup's periodic polling before stopping the worker.
      await commands.goto(new URL("icons/icon32.png", workerUrl).href);
      const cdp = await context.newCDPSession(commands);
      async function waitForWorker(running) {
        const deadline = performance.now() + 8_000;
        do {
          const { targetInfos } = await cdp.send("Target.getTargets");
          if (targetInfos.some(({ type, url }) => type === "service_worker" && url === workerUrl) === running) return;
          await delay(50);
        } while (performance.now() < deadline);
        assert.fail(`Chromium did not report the Breaklock worker as ${running ? "running" : "stopped"}`);
      }
      try {
        await cdp.send("ServiceWorker.enable");
        await cdp.send("ServiceWorker.stopAllWorkers");
        // A Chrome worker restart can reuse Playwright's Worker object. Check
        // Chromium's target list for an actual stop before opening the editor.
        await waitForWorker(false);
        t.diagnostic("Chromium confirmed the MV3 worker stopped before editor navigation");
        await page.goto(url, { timeout: 10_000 });
        await waitForWorker(true);
        t.diagnostic("Chromium confirmed the MV3 worker restarted on editor navigation");
      } finally {
        await cdp.detach();
      }
      return page;
    },
    async start(allowHosts = []) {
      // Drive the real service worker from an expired focus block, like the phase alarm.
      await worker.evaluate((hosts) => chrome.storage.local.set({
        enabled: true, phase: "work", endsAt: Date.now() - 1,
        workMinutes: 30, breakMinutes: 15, stopAfterBreak: false, allowHosts: hosts,
      }), allowHosts);
      const state = await commands.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
      assert.equal(state.phase, "break", JSON.stringify(state));
    },
    async readTimer() {
      return commands.evaluate(() => chrome.runtime.sendMessage({ type: "get" }));
    },
    async tabs() {
      return commands.evaluate(() => chrome.tabs.query({}));
    },
    async closeTab(id) {
      await commands.evaluate((tabId) => chrome.tabs.remove(tabId), id);
    },
    async shorten() {
      await worker.evaluate(() => chrome.storage.local.set({ endsAt: Date.now() + 500 }));
    },
    async failChromeApis() {
      await worker.evaluate(() => {
        chrome.action.setBadgeText = async () => { throw new Error("fixture badge API failure"); };
        chrome.notifications.create = async () => { throw new Error("fixture notification API failure"); };
      });
    },
    async stop() {
      await worker.evaluate(() => chrome.storage.local.set({ enabled: false, phase: "off", endsAt: null }));
      await page.locator(cover).waitFor({ state: "detached" });
    },
  };
}

// Content-script-only mode for Chromium installations where managed policy bars
// unpacked extensions. The normal fixture exercises the actual MV3 service worker.
async function createDomFixture(context, url, frameContext) {
  let storage = {};
  await context.exposeBinding("breaklockFixtureRead", () => storage);
  await context.exposeBinding("breaklockFixtureContext", () => frameContext ? frameContext() : { url });
  const page = await context.newPage();
  const [policy, content] = await Promise.all(
    ["overlay-policy.js", "content.js"].map((name) => readFile(join(extension, name), "utf8")),
  );
  await context.addInitScript({ content: `
    (() => {
      if (!/^https?:$/.test(location.protocol) && !(window !== top && /^about:(blank|srcdoc)$/.test(location.href))) return;
      const listeners = [];
      Object.defineProperties(chrome, {
        runtime: { value: {
          sendMessage: async ({ type }) => type === "breaklock-frame-context"
            ? globalThis.breaklockFixtureContext()
            : undefined,
          onMessage: { addListener() {} },
        } },
        storage: { value: {
          local: { get(_keys, callback) { globalThis.breaklockFixtureRead().then(callback); } },
          onChanged: { addListener(callback) { listeners.push(callback); } },
        } },
      });
      globalThis.breaklockFixtureState = (next) => {
        for (const listener of listeners) listener(next, "local");
      };
      ${policy}
      ${content}
    })();
  ` });
  async function update(next) {
    storage = { ...storage, ...next };
    const frames = context.pages().flatMap((tab) => tab.frames())
      .filter((frame) => /^https?:/.test(frame.url()) || (frame.parentFrame() && /^about:(blank|srcdoc)$/.test(frame.url())));
    await Promise.all(frames.map((frame) => frame.evaluate((state) => {
      globalThis.breaklockFixtureState(state);
    }, next)));
  }
  return {
    page,
    async load() {
      await page.goto(url);
      await page.bringToFront();
    },
    async open() {
      const tab = await context.newPage();
      await tab.goto(url);
      return tab;
    },
    async start(allowHosts = []) {
      await update({
        phase: "break", endsAt: Date.now() + 15 * 60_000, breakMinutes: 15, allowHosts,
        breakSet: { id: 1, slogan: "Rest", subtitle: "Pause", activities: [
          { title: "Walk", description: "Stand", svg: '<path d="M1 1"/><script/>' },
        ] },
      });
    },
    async shorten() {
      await update({ endsAt: Date.now() + 500 });
    },
    async stop() {
      await update({ phase: "off", endsAt: null });
      await page.locator(cover).waitFor({ state: "detached" });
    },
  };
}

async function assertReviewCopy(tab, index) {
  const cdp = await tab.context().newCDPSession(tab);
  try {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    assert.ok(nodes.some(({ role, name }) => role?.value === "link" && name?.value === "Rate Breaklock"));
    assert.ok(nodes.some(({ role, name }) =>
      role?.value === "StaticText" && name?.value === reviewMessage({ index, breakId: 1 })), `Review message ${index + 1} is rendered`);
  } finally {
    await cdp.detach();
  }
}

test("all 20 review messages rotate across breaks and stay consistent across tabs and reloads", {
  timeout: 60_000, skip: domFixture && "Requires a real MV3 worker",
}, async (t) => {
  const url = await serve(t, () => "<!doctype html><p>Work tab</p>");
  const { page, load, open, start, stop } = await fixture(t, url);
  await load();
  for (let cycle = 0; cycle <= 20; cycle += 1) {
    await start();
    await page.locator(cover).waitFor();
    await assertReviewCopy(page, cycle % 20);
    if (cycle < 2) {
      const second = await open();
      await second.locator(cover).waitFor();
      await assertReviewCopy(second, cycle);
      await second.reload();
      await second.locator(cover).waitFor();
      await assertReviewCopy(second, cycle);
      await second.close();
    }
    await stop();
  }
});

test("trusted keyboard and pointer activation open the official Store reviews during a break", {
  ...testOptions, skip: domFixture && "Requires a real MV3 worker",
}, async (t) => {
  const url = await serve(t, () => "<!doctype html><input value='draft'><button>Website button</button>");
  const { page, load, start } = await fixture(t, url);
  const context = page.context();
  await page.setViewportSize({ width: 360, height: 560 });
  await load();
  await start();
  await page.locator(cover).waitFor();
  const expected = new URL(REVIEW_URL);
  const itemRoute = expected.pathname.split("/").slice(-2).join("/");
  const isOfficialReview = (target) => {
    const segments = target.pathname.split("/").slice(1);
    return target.origin === expected.origin && segments[0] === "detail" &&
      (segments.length === 3 || (segments.length === 4 && segments[1] !== "")) &&
      segments.slice(-2).join("/") === itemRoute;
  };
  async function assertOpensReviews(activate) {
    const initialPageCount = context.pages().length;
    const opening = context.waitForEvent("page", { timeout: 8_000 });
    await activate();
    const reviews = await opening;
    await reviews.waitForURL(isOfficialReview, { waitUntil: "domcontentloaded", timeout: 12_000 });
    await reviews.waitForFunction(() => /Breaklock/i.test(document.title), undefined, { timeout: 6_000 });
    assert.ok(isOfficialReview(new URL(reviews.url())));
    assert.match(await reviews.title(), /Breaklock/i);
    assert.equal(await reviews.locator(cover).count(), 0);
    assert.equal(context.pages().length, initialPageCount + 1);
    assert.equal(await page.locator(cover).count(), 1);
    t.diagnostic(`Loaded live reviews page: ${reviews.url()}`);
    await reviews.close();
    await page.bringToFront();
  }
  const initialPageCount = context.pages().length;
  assert.ok(context.pages().every((tab) => !isOfficialReview(new URL(tab.url()))));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Alt+Shift+R");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "breaklock-lock-host");
  assert.equal(context.pages().length, initialPageCount);
  await assertOpensReviews(() => page.keyboard.press("Enter"));

  const cdp = await context.newCDPSession(page);
  try {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const link = nodes.find(({ role, name }) => role?.value === "link" && name?.value === "Rate Breaklock");
    assert.ok(link?.backendDOMNodeId);
    const { model: { border } } = await cdp.send("DOM.getBoxModel", { backendNodeId: link.backendDOMNodeId });
    // At 360 × 560 the focused footer link must be scrolled into the viewport.
    assert.ok(border[0] >= 0 && border[1] >= 0 && border[2] <= 360 && border[5] <= 560);
    await assertOpensReviews(() => page.mouse.click((border[0] + border[4]) / 2, (border[1] + border[5]) / 2));
  } finally {
    await cdp.detach();
  }
  assert.equal(await page.locator("input").inputValue(), "draft");
});

test("feedback stays hidden across tabs, reloads and breaks without weakening the cover", {
  ...testOptions, skip: domFixture && "Requires a real MV3 worker and local extension storage",
}, async (t) => {
  const url = await serve(t, () => "<!doctype html><input id='draft' value='draft'><button>Website button</button>");
  const { page, load, start, stop, open, tabs, closeTab } = await fixture(t, url);
  const context = page.context();
  await context.route("https://khomichenko.com/**", (route) => route.fulfill({
    contentType: "text/html",
    body: "<!doctype html><label>Contact message <input id='message'></label>",
  }));
  await page.setViewportSize({ width: 360, height: 640 });
  await load();
  await start();
  const second = await open();
  const cdp = await context.newCDPSession(page);
  t.after(() => cdp.detach().catch(() => undefined));
  const accessible = async (name) => {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    return nodes.some((node) => node.name?.value === name && !node.ignored);
  };
  await second.locator(cover).waitFor();
  await page.bringToFront();
  assert.ok(await accessible("Rate Breaklock"));
  assert.ok(await accessible("Contact the author"));
  const { nodes: feedbackNodes } = await cdp.send("Accessibility.getFullAXTree");
  const author = feedbackNodes.find((node) => node.name?.value === "Contact the author" && !node.ignored);
  const { object } = await cdp.send("DOM.resolveNode", { backendNodeId: author.backendDOMNodeId });
  const layout = async () => (await cdp.send("Runtime.callFunctionOn", {
    objectId: object.objectId,
    returnByValue: true,
    functionDeclaration: `function () {
      const screen = this.closest(".screen");
      return {
        width: screen.scrollWidth, visibleWidth: screen.clientWidth,
        height: screen.scrollHeight, visibleHeight: screen.clientHeight,
        main: screen.querySelector("main").getBoundingClientRect().width,
        footer: screen.querySelector("footer").getBoundingClientRect().bottom,
        link: this.getBoundingClientRect().bottom,
        top: screen.scrollTop,
      };
    }`,
  })).result.value;

  for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const sizes = await layout();
    assert.equal(sizes.width, sizes.visibleWidth, `horizontal overflow at ${width} × ${height}`);
    assert.equal(sizes.height, sizes.visibleHeight, `vertical overflow at ${width} × ${height}`);
    assert.ok(sizes.main <= 768 && sizes.footer <= height);
  }
  await page.setViewportSize({ width: 320, height: 480 });
  await page.mouse.move(160, 400);
  await page.mouse.wheel(0, 1000);
  let sizes = await layout();
  const scrollDeadline = Date.now() + 2500;
  while (sizes.top === 0 && Date.now() < scrollDeadline) {
    await delay(30);
    sizes = await layout();
  }
  assert.equal(sizes.width, sizes.visibleWidth);
  assert.ok(sizes.top > 0 && sizes.link <= 480);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const { nodes: focusedNodes } = await cdp.send("Accessibility.getFullAXTree");
  assert.ok(focusedNodes.some((node) => node.name?.value === "Contact the author" &&
    node.properties?.some((property) => property.name === "focused" && property.value?.value === true)));
  const previousTabs = new Set((await tabs()).map(({ id }) => id));
  await page.keyboard.press("Enter");
  // tabs.query reports the target while DNS is still pending. Test Chrome's
  // tab-opening behavior independently of the author's live server.
  let opened;
  const openingDeadline = Date.now() + 6000;
  do {
    opened = (await tabs()).find(({ id }) => !previousTabs.has(id));
    if (!opened) await delay(50);
  } while (!opened && Date.now() < openingDeadline);
  assert.equal(opened?.pendingUrl || opened?.url, AUTHOR_CONTACT_URL);
  assert.equal((await tabs()).filter(({ id }) => !previousTabs.has(id)).length, 1);
  await closeTab(opened.id);

  const contact = await context.newPage();
  await contact.goto(AUTHOR_CONTACT_URL);
  await contact.getByRole("textbox", { name: "Contact message" }).fill("A suggestion");
  assert.equal(await contact.locator(cover).count(), 0);
  await contact.close();
  await page.reload();
  await page.locator(cover).waitFor();
  await page.bringToFront();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  assert.ok(await accessible("Show feedback area"));
  assert.equal(await accessible("Rate Breaklock"), false);
  assert.equal(await accessible("Contact the author"), false);
  assert.equal(await page.locator("#draft").inputValue(), "draft");

  const secondAX = await context.newCDPSession(second);
  t.after(() => secondAX.detach().catch(() => undefined));
  async function secondHas(name) {
    const { nodes } = await secondAX.send("Accessibility.getFullAXTree");
    return nodes.some((node) => node.name?.value === name && !node.ignored);
  }
  const deadline = Date.now() + 5000;
  while (!(await secondHas("Show feedback area")) && Date.now() < deadline) await delay(50);
  assert.ok(await secondHas("Show feedback area"));
  await page.reload();
  await page.locator(cover).waitFor();
  assert.ok(await accessible("Show feedback area"));
  await stop();
  await start();
  await page.locator(cover).waitFor();
  assert.ok(await accessible("Show feedback area"));
  await page.bringToFront();
  await page.keyboard.press("Tab");
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const toggle = nodes.find((node) => node.name?.value === "Show feedback area" && !node.ignored);
  assert.ok(toggle?.backendDOMNodeId);
  const { model: { border } } = await cdp.send("DOM.getBoxModel", { backendNodeId: toggle.backendDOMNodeId });
  await page.mouse.click((border[0] + border[4]) / 2, (border[1] + border[5]) / 2);
  assert.ok(await accessible("Hide feedback area"));
  assert.ok(await accessible("Contact the author"));
  assert.equal(await page.locator(cover).count(), 1);
});

test("both author hosts stay usable during a break while unrelated pages and frames stay blocked", {
  ...testOptions, skip: domFixture && "Requires a real MV3 worker and native navigation",
}, async (t) => {
  const confirmation = "https://khomichenko.com/feedback-received/";
  const article = "https://www.khomichenko.com/articles/example/";
  const external = "https://khomichenko.com.example.test/";
  const subdomain = "https://other.khomichenko.com/";
  const url = await serve(t, () => "<!doctype html><title>Blocked tab</title>");
  const { page, load, start, readTimer } = await fixture(t, url);
  const context = page.context();
  await context.route(AUTHOR_CONTACT_URL, (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><form method="post" action="' + confirmation + '">' +
      '<label>Feedback <textarea name="message" required></textarea></label><button>Send feedback</button></form>' +
      '<iframe title="Author frame" src="/embedded/"></iframe><iframe title="External frame" src="' + external + '"></iframe>',
  }));
  await context.route("https://khomichenko.com/embedded/", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><label>Author field <input></label>",
  }));
  let submission;
  await context.route(confirmation, (route) => {
    submission = [route.request().method(), route.request().postData()];
    return route.fulfill({
      contentType: "text/html", body: '<!doctype html><p>Feedback received</p><a href="' + article + '">Author article</a>',
    });
  });
  await context.route(article, (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><a href="' + subdomain + '">Other subdomain</a><a href="' + external + '">External website</a>',
  }));
  for (const destination of [external, subdomain]) {
    await context.route(destination, (route) => route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><input id='field'><script>window.keys = 0; field.onkeydown = () => keys++;</script>",
    }));
  }

  const custom = ["one.test", "two.test", "three.test", "four.test", "five.test"];
  await load();
  await start(custom);
  const before = await readTimer();
  await page.locator(cover).waitFor();
  const author = await context.newPage();
  await author.goto(AUTHOR_CONTACT_URL);
  assert.equal(await author.locator(cover).count(), 0);
  const embedded = author.frameLocator('iframe[title="Author frame"]').getByRole("textbox", { name: "Author field" });
  await embedded.pressSequentially("usable");
  assert.equal(await embedded.inputValue(), "usable");
  const blockedFrame = author.frameLocator('iframe[title="External frame"]').locator("#field");
  await blockedFrame.press("Enter");
  assert.equal(await blockedFrame.evaluate(() => window.keys), 0);

  await author.getByRole("textbox", { name: "Feedback" }).fill("Fixture only");
  await author.getByRole("button", { name: "Send feedback" }).click();
  await author.getByText("Feedback received").waitFor();
  assert.deepEqual(submission, ["POST", "message=Fixture+only"]);
  assert.equal(await author.locator(cover).count(), 0);
  await author.getByRole("link", { name: "Author article" }).click();
  await author.waitForURL(article);
  assert.equal(await author.locator(cover).count(), 0);
  await author.getByRole("link", { name: "Other subdomain" }).click();
  await author.locator(cover).waitFor();
  await author.goBack();
  await author.locator(cover).waitFor({ state: "detached" });
  await author.getByRole("link", { name: "External website" }).click();
  await author.locator(cover).waitFor();
  assert.equal((await readTimer()).phase, "break");
  assert.equal((await readTimer()).endsAt, before.endsAt);
  assert.deepEqual((await readTimer()).allowHosts, custom);
  assert.equal(await page.locator(cover).count(), 1);
});

test("the cover stays up under Trusted Types and a replaced stylesheet list", testOptions, async (t) => {
  const url = await serve(t, (_req, res) => {
    res.setHeader("content-security-policy", "require-trusted-types-for 'script'; trusted-types; style-src 'none'");
    return `<!doctype html><button id="hit">page</button><script>
      window.hits = 0;
      hit.onclick = () => { window.hits += 1; };
      setInterval(() => { document.adoptedStyleSheets = []; }, 40);
    </script>`;
  });
  const { page, load, start, stop, failChromeApis } = await fixture(t, url);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await load();
  const box = await page.locator("#hit").boundingBox();
  await failChromeApis?.();
  await start();
  await page.locator(cover).waitFor();
  await page.waitForFunction(() => document.elementFromPoint(10, 10)?.id === "breaklock-lock-host");
  const covered = await page.evaluate(() => {
    const host = document.getElementById("breaklock-lock-host");
    const box = document.getElementById("hit").getBoundingClientRect();
    const style = getComputedStyle(host);
    return {
      position: style.position, pointerEvents: style.pointerEvents, zIndex: style.zIndex,
      blocked: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === host,
      styleTags: document.querySelectorAll("style").length,
      scripts: document.querySelectorAll("script").length,
    };
  });
  assert.deepEqual(covered, {
    position: "fixed", pointerEvents: "auto", zIndex: "2147483647", blocked: true, styleTags: 0, scripts: 1,
  });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(await page.evaluate(() => window.hits), 0);
  await stop();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(await page.evaluate(() => window.hits), 1);
  assert.deepEqual(errors, []);
});

test("nested modal and light-dismiss popover forms keep their data, focus and lifecycle", testOptions, async (t) => {
  const url = await serve(t, () => `<!doctype html>
    <dialog id="early" closedby="any"><form><input id="outerNote"></form>
      <dialog id="nested" closedby="any"><form><input id="modalNote"></form>
        <div id="pop" popover="auto"><form><input id="popNote"></form>
          <div id="inner" popover="auto"><form><input id="innerNote"></form><button id="hit">Click</button></div>
        </div>
      </dialog>
    </dialog>
    <dialog id="late">Later</dialog>
    <script>
      window.resets = [];
      window.hits = 0;
      window.keys = 0;
      window.blurs = 0;
      for (const [surface, input] of [[early, outerNote], [nested, modalNote], [pop, popNote], [inner, innerNote]]) {
        const reset = () => { window.resets.push(surface.id); input.form.reset(); };
        if (surface instanceof HTMLDialogElement) surface.addEventListener("close", reset);
        else surface.addEventListener("toggle", (event) => { if (event.newState === "closed") reset(); });
      }
      innerNote.addEventListener("blur", () => { window.blurs += 1; });
      innerNote.addEventListener("keydown", () => { window.keys += 1; });
      hit.onclick = () => { window.hits += 1; };
      window.nativeShowModal = HTMLDialogElement.prototype.showModal;
      window.nativeShowPopover = HTMLElement.prototype.showPopover;
    </script>`);
  const { page, load, start, stop } = await fixture(t, url);
  await load();
  await page.evaluate(() => {
    document.querySelector("#early").showModal();
    document.querySelector("#outerNote").value = "outer draft";
    document.querySelector("#nested").showModal();
    document.querySelector("#modalNote").value = "nested draft";
    document.querySelector("#pop").showPopover();
    document.querySelector("#popNote").value = "popover draft";
    document.querySelector("#inner").showPopover();
    const input = document.querySelector("#innerNote");
    input.value = "inner draft";
    input.focus();
  });
  const button = await page.locator("#hit").boundingBox();
  const snapshot = () => page.evaluate(() => ({
    modals: [...document.querySelectorAll("dialog:modal")].map((el) => el.id),
    popovers: [...document.querySelectorAll(":popover-open")].map((el) => el.id),
    drafts: [...document.querySelectorAll("input")].map((el) => el.value),
    focus: document.activeElement.id,
    resets: window.resets, blurs: window.blurs, hits: window.hits, keys: window.keys,
    nativeMethods: window.nativeShowModal === HTMLDialogElement.prototype.showModal &&
      window.nativeShowPopover === HTMLElement.prototype.showPopover,
  }));
  const baseline = {
    modals: ["early", "nested"], popovers: ["pop", "inner"],
    drafts: ["outer draft", "nested draft", "popover draft", "inner draft"],
    focus: "innerNote", resets: [], blurs: 0, hits: 0, keys: 0, nativeMethods: true,
  };
  assert.deepEqual(await snapshot(), baseline);
  await start();
  await page.locator(cover).waitFor();
  assert.equal(await page.evaluate(() => document.elementFromPoint(5, 5)?.id), "breaklock-lock-host");
  await page.mouse.click(5, 5);
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("x");
  assert.deepEqual(await snapshot(), baseline);
  await stop();
  assert.deepEqual(await snapshot(), baseline);
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  assert.equal(await page.locator("#innerNote").inputValue(), "inner draft!");
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  assert.equal(await page.evaluate(() => window.hits), 1);
  await page.evaluate(() => document.querySelector("#late").showModal());
  assert.equal(await page.locator("#late").evaluate((el) => el.matches(":modal")), true);
});

test("native outside clicks preserve separately mounted linked popover drafts during breaks", testOptions, async (t) => {
  const url = await serve(t, () => `<!doctype html>
    <div id="child" popover="auto"><form><input value="draft" id="note"></form></div>
    <div id="parent" popover="auto"><button id="source">Open</button></div>
    <script>
      window.resets = 0;
      window.hits = 0;
      child.addEventListener("toggle", (event) => {
        if (event.newState === "closed") { window.resets += 1; note.form.reset(); }
      });
      note.onclick = () => { window.hits += 1; };
    </script>`);
  const { page, load, start, stop } = await fixture(t, url);
  await load();
  await page.evaluate(() => {
    document.querySelector("#parent").showPopover();
    document.querySelector("#child").showPopover({ source: document.querySelector("#source") });
    document.querySelector("#note").value = "unsaved";
  });
  const child = page.locator("#child");
  const parent = page.locator("#parent");
  assert.equal(await child.evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await parent.evaluate((el) => el.matches(":popover-open")), true);
  const box = await page.locator("#note").boundingBox();

  await start();
  await page.locator(cover).waitFor();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(await child.evaluate((el) => el.matches(":popover-open")), true);
  await page.mouse.click(5, 5);
  assert.equal(await child.evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await parent.evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await page.locator("#note").inputValue(), "unsaved");
  await stop();
  assert.equal(await child.evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await parent.evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await page.locator("#note").inputValue(), "unsaved");
  assert.deepEqual(await page.evaluate(() => [window.resets, window.hits]), [0, 0]);
  // Before unlock an outside click was harmless. Afterwards the same click
  // must use the site's normal native dismissal and reset behavior.
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => window.resets === 1);
  assert.equal(await child.evaluate((el) => el.matches(":popover-open")), false);
  assert.equal(await page.locator("#note").inputValue(), "draft");
});

test("early Enter handlers and implicit form submission are blocked in existing and new tabs", testOptions, async (t) => {
  const url = await serve(t, () => `<!doctype html>
    <form id="form"><input id="note" value="unsaved" autofocus><button id="submit">Submit</button></form>
    <script>
      window.activity = { early: 0, submitted: 0 };
      window.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          window.activity.early += 1;
          form.requestSubmit();
          event.preventDefault();
        }
      }, true);
      form.onsubmit = (event) => { event.preventDefault(); window.activity.submitted += 1; };
    </script>`);
  const { page, load, open, start, stop } = await fixture(t, url);
  const activity = (tab) => tab.evaluate(() => window.activity);
  const pressEnter = async (tab) => {
    await tab.bringToFront();
    await tab.locator("#note").focus();
    await tab.keyboard.press("Enter");
    await tab.keyboard.press("Shift+Enter");
  };
  await load();
  await pressEnter(page);
  assert.deepEqual(await activity(page), { early: 1, submitted: 2 });
  for (let cycle = 0; cycle < 2; cycle += 1) {
    await start();
    await page.locator(cover).waitFor();
    const newTab = await open();
    await newTab.locator(cover).waitFor();
    await pressEnter(page);
    await pressEnter(newTab);
    assert.deepEqual(await activity(page), { early: cycle + 1, submitted: cycle + 2 });
    assert.deepEqual(await activity(newTab), { early: 0, submitted: 0 });
    await stop();
    await newTab.locator(cover).waitFor({ state: "detached" });
    await newTab.locator("#submit").click();
    await pressEnter(newTab);
    assert.deepEqual(await activity(newTab), { early: 1, submitted: 3 });
    await newTab.close();
    await page.bringToFront();
    await page.locator("#note").focus();
    await page.keyboard.press("Enter");
  }
  assert.deepEqual(await activity(page), { early: 3, submitted: 4 });
});

test("a modal opened during a break stays open and covered", testOptions, async (t) => {
  const url = await serve(t, () => `<!doctype html><dialog id="modal" closedby="any">
    <form><input id="note"><button type="button" id="hit">Click</button></form></dialog>
    <script>
      window.hits = 0;
      window.resets = 0;
      modal.addEventListener("close", () => { window.resets += 1; note.form.reset(); });
      hit.onclick = () => { window.hits += 1; };
    </script>`);
  const { page, load, start, stop } = await fixture(t, url);
  await load();
  await start();
  await page.locator(cover).waitFor();
  await page.evaluate(() => {
    document.querySelector("#modal").showModal();
    document.querySelector("#note").value = "unsaved";
  });
  await page.waitForFunction(() =>
    document.querySelector("#modal > #breaklock-lock-host") &&
    document.elementFromPoint(5, 5)?.id === "breaklock-lock-host",
  );
  await page.mouse.click(5, 5);
  await page.keyboard.press("Escape");
  await page.keyboard.type("X");
  const intact = () => page.evaluate(() => ({
    modal: document.querySelector("#modal").matches(":modal"),
    note: document.querySelector("#note").value,
    resets: window.resets, hits: window.hits,
  }));
  const expected = { modal: true, note: "unsaved", resets: 0, hits: 0 };
  assert.deepEqual(await intact(), expected);
  await stop();
  assert.deepEqual(await intact(), expected);
  await page.locator("#hit").click();
  assert.equal((await intact()).hits, 1);
});

test("a fullscreen document remains covered and usable after the break", testOptions, async (t) => {
  const url = await serve(t, () => `<!doctype html><button id="fs">Fullscreen</button><button id="hit">Click</button>
    <script>
      window.hits = 0;
      fs.onclick = () => { document.documentElement.requestFullscreen(); };
      hit.onclick = () => { window.hits += 1; };
    </script>`);
  const { page, load, start, stop } = await fixture(t, url);
  await load();
  await page.locator("#fs").click();
  await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
  const box = await page.locator("#hit").boundingBox();
  await start();
  await page.locator(cover).waitFor();
  assert.equal(await page.evaluate(() => document.fullscreenElement === document.documentElement), true);
  assert.equal(await page.evaluate(() => document.elementFromPoint(5, 5)?.id), "breaklock-lock-host");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(await page.evaluate(() => window.hits), 0);
  await stop();
  assert.equal(await page.evaluate(() => document.fullscreenElement === document.documentElement), true);
  await page.locator("#hit").click();
  assert.equal(await page.evaluate(() => window.hits), 1);
});

const frameMarkup = `<!doctype html><form id="frameForm"><input id="draft" value="iframe draft">
  <button type="submit">Submit</button></form><button id="hit">Click</button>
  <script>window.hits = 0; window.keys = 0; window.blurs = 0;
    hit.onclick = () => { window.hits += 1; };
    draft.onkeydown = () => { window.keys += 1; };
    draft.onblur = () => { window.blurs += 1; };
    window.submissions = 0;
    frameForm.onsubmit = (event) => { event.preventDefault(); window.submissions += 1; };
    window.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); frameForm.requestSubmit(); }
    }, true);
  </script>`;

for (const kind of ["same-origin", "cross-origin"]) {
  test(`an already focused ${kind} iframe is blocked until the deadline`, testOptions, async (t) => {
    const other = (await serve(t, () => frameMarkup)).replace("127.0.0.1", "localhost");
    const url = await serve(t, (req) => req.url === "/frame" ? frameMarkup :
      `<!doctype html><iframe id="frame" src="${kind === "same-origin" ? "/frame" : other}"></iframe>`);
    const { page, load, start, shorten } = await fixture(t, url);
    await load();
    const frame = page.frameLocator("#frame");
    const draft = frame.locator("#draft");
    const button = frame.locator("#hit");
    const box = await button.boundingBox();
    await draft.focus();
    assert.equal(await page.evaluate(() => document.activeElement.id), "frame");
    await start();
    await page.locator(cover).waitFor();
    await page.keyboard.press("End");
    await page.keyboard.type("X");
    await page.keyboard.insertText("Y");
    await page.keyboard.press("Enter");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const state = () => draft.evaluate((el) => ({
      value: el.value, focused: document.activeElement === el,
      hits: window.hits, keys: window.keys, blurs: window.blurs, submissions: window.submissions,
    }));
    assert.deepEqual(await state(), { value: "iframe draft", focused: true, hits: 0, keys: 0, blurs: 0, submissions: 0 });
    await shorten();
    await page.locator(cover).waitFor({ state: "detached" });
    await page.keyboard.press("End");
    await page.keyboard.type("Z");
    assert.equal(await draft.inputValue(), "iframe draftZ");
    await page.keyboard.press("Enter");
    assert.equal((await state()).submissions, 1);
    await button.click();
    assert.equal((await state()).hits, 1);
  });
}

test("cross-origin Enter cannot submit while a blocked frame awaits authorization", testOptions, async (t) => {
  const other = (await serve(t, () => frameMarkup)).replace("127.0.0.1", "localhost");
  const url = await serve(t, () => `<!doctype html><iframe id="frame" src="${other}"></iframe>`);
  let resolveRequest;
  const requested = new Promise((resolve) => { resolveRequest = resolve; });
  let authorize;
  const authorization = new Promise((resolve) => { authorize = resolve; });
  t.after(() => authorize({ url }));
  const { page, load, start, stop } = await fixture(t, url, () => {
    resolveRequest();
    return authorization;
  });
  await load();
  const frame = page.frameLocator("#frame");
  const draft = frame.locator("#draft");
  await draft.focus();
  await start();
  await page.locator(cover).waitFor();
  if (domFixture) await requested;
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.type("x");
  assert.equal(await draft.evaluate(() => window.submissions), 0);
  assert.equal(await draft.inputValue(), "iframe draft");
  authorize({ url });
  await page.keyboard.press("Enter");
  assert.equal(await draft.evaluate(() => window.submissions), 0);
  await stop();
  await page.keyboard.press("Enter");
  assert.equal(await draft.evaluate(() => window.submissions), 1);
});

test("dynamic about:blank and srcdoc frames respect breaks and the allowlist", testOptions, async (t) => {
  const url = await serve(t, () => "<!doctype html><main>Frame fixtures</main>");
  const { page, load, start, stop } = await fixture(t, url);
  await load();
  async function addFrames() {
    await page.evaluate(async () => {
      for (const kind of ["blank", "implicit", "srcdoc"]) {
        const frame = document.createElement("iframe");
        frame.id = kind;
        if (kind === "blank") frame.src = "about:blank";
        else if (kind === "srcdoc") frame.srcdoc = "<!doctype html><form><input value=draft></form>";
        const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
        document.querySelector("main").append(frame);
        await loaded;
        const doc = frame.contentDocument;
        if (kind !== "srcdoc") {
          const form = doc.createElement("form");
          const field = doc.createElement("input");
          field.value = "draft";
          form.append(field);
          doc.body.append(form);
        }
        doc.body.dataset.submissions = "0";
        const form = doc.querySelector("form");
        form.onsubmit = (event) => {
          event.preventDefault();
          doc.body.dataset.submissions = String(Number(doc.body.dataset.submissions) + 1);
        };
      }
    });
  }

  await start();
  await page.locator(cover).waitFor();
  await addFrames();
  for (const kind of ["blank", "implicit", "srcdoc"]) {
    const frame = page.frameLocator(`#${kind}`);
    const input = frame.getByRole("textbox");
    await input.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.type("x");
    assert.equal(await input.inputValue(), "draft");
    assert.equal(await frame.locator("body").getAttribute("data-submissions"), "0");
  }

  await stop();
  for (const kind of ["blank", "implicit", "srcdoc"]) {
    const frame = page.frameLocator(`#${kind}`);
    await frame.getByRole("textbox").focus();
    await page.keyboard.press("Enter");
    assert.equal(await frame.locator("body").getAttribute("data-submissions"), "1");
  }
  await page.evaluate(() => document.querySelector("main").replaceChildren());
  await start(["127.0.0.1"]);
  await addFrames();
  assert.equal(await page.locator(cover).count(), 0);
  for (const kind of ["blank", "implicit", "srcdoc"]) {
    const frame = page.frameLocator(`#${kind}`);
    await frame.getByRole("textbox").focus();
    await page.keyboard.press("Enter");
    assert.equal(await frame.locator("body").getAttribute("data-submissions"), "1");
  }
});

test("document-written about:blank editors preserve drafts and block input across breaks", testOptions, async (t) => {
  const url = await serve(t, () => "<!doctype html><main>Document-written editor fixtures</main>");
  const { page, load, start, stop } = await fixture(t, url);
  await load();

  async function writeEditor(id, immediate = false) {
    await page.evaluate(async ({ id, immediate }) => {
      let frame = document.getElementById(id);
      if (!frame) {
        frame = document.createElement("iframe");
        frame.id = id;
        if (!immediate) frame.src = "about:blank";
        const loaded = immediate ? null : new Promise((resolve) =>
          frame.addEventListener("load", resolve, { once: true }));
        document.querySelector("main").append(frame);
        if (loaded) await loaded;
      }
      const doc = frame.contentDocument;
      doc.open();
      doc.write('<!doctype html><form data-submissions="0" data-keys="0"><input value="draft"><button>Submit</button></form>');
      doc.close();
      const form = doc.querySelector("form");
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        form.dataset.submissions = String(Number(form.dataset.submissions) + 1);
      });
      form.addEventListener("keydown", () => {
        form.dataset.keys = String(Number(form.dataset.keys) + 1);
      });
    }, { id, immediate });
    return page.frameLocator(`#${id}`).getByRole("textbox");
  }

  async function checkEditor(input, locked) {
    await input.focus();
    await page.keyboard.press("End");
    await page.keyboard.type("x");
    await page.keyboard.insertText("y");
    await page.keyboard.press("Enter");
    const data = await input.evaluate((element) => ({
      value: element.value,
      focused: element === element.ownerDocument.activeElement,
      submissions: element.form.dataset.submissions,
      keys: element.form.dataset.keys,
    }));
    assert.deepEqual(data, { value: locked ? "draft" : "draftxy", focused: true,
      submissions: locked ? "0" : "1", keys: locked ? "0" : "3" });
  }

  const existing = await writeEditor("existing");
  await existing.focus();
  await start();
  await page.locator(cover).waitFor();
  await checkEditor(existing, true);
  await checkEditor(await writeEditor("new-frame"), true);
  await checkEditor(await writeEditor("immediate-frame", true), true);
  await checkEditor(await writeEditor("existing"), true);
  await stop();
  await checkEditor(existing, false);

  await start(["127.0.0.1"]);
  assert.equal(await page.locator(cover).count(), 0);
  await checkEditor(await writeEditor("allowed"), false);
});

async function openEditor(page, frame) {
  await page.waitForFunction(() => Boolean(globalThis.editorFixture));
  const input = page.frameLocator(frame).locator("body[contenteditable=true]");
  await input.focus();
  return () => page.evaluate(() => globalThis.editorFixture.snapshot());
}

async function tryEditorInput(page) {
  await page.keyboard.press("End");
  await page.keyboard.type("x");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.press("Control+Shift+s");
}

for (const [kind, name, frame] of [
  ["tinymce", "TinyMCE", "iframe.tox-edit-area__iframe"],
  ["ckeditor", "CKEditor 4", "iframe.cke_wysiwyg_frame"],
]) {
  test(`${name} blocks editor input and shortcuts while allowing background autosave`, {
    ...testOptions, skip: !editorFixtures && "Install isolated editors and set BREAKLOCK_REAL_EDITORS=1",
  }, async (t) => {
    const url = await serveEditor(t, kind);
    const { page, load, start, stop } = await fixture(t, url);
    await load();
    const snapshot = await openEditor(page, frame);
    const initial = await snapshot();
    assert.match(initial.draft, /Unsaved editor draft/);
    assert.equal(initial.manual, 0);

    await start();
    await page.locator(cover).waitFor();
    await tryEditorInput(page);
    assert.deepEqual(await snapshot(), initial);
    await page.evaluate(() => globalThis.editorFixture.autosave());
    const saved = { ...initial, autosave: 1, lastDraft: initial.draft };
    assert.deepEqual(await snapshot(), saved);

    await stop();
    assert.deepEqual(await snapshot(), saved);
    await page.keyboard.press("End");
    await page.keyboard.type(" unlocked");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Control+Shift+s");
    const unlocked = await snapshot();
    assert.match(unlocked.draft, /unlocked/);
    assert.equal(unlocked.manual, 2);
    assert.equal(unlocked.lastDraft, unlocked.draft);

    await start(["127.0.0.1"]);
    assert.equal(await page.locator(cover).count(), 0);
    await page.keyboard.type(" allowed");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Control+Shift+s");
    const allowed = await snapshot();
    assert.match(allowed.draft, /allowed/);
    assert.equal(allowed.manual, 4);
    assert.equal(allowed.lastDraft, allowed.draft);
  });

  test(`${name} opened during a break blocks input after a cold MV3 worker restart`, {
    ...testOptions, skip: domFixture ? "Requires a real MV3 worker" :
      !editorFixtures && "Install isolated editors and set BREAKLOCK_REAL_EDITORS=1",
  }, async (t) => {
    const url = await serveEditor(t, kind);
    const { start, openWithColdWorker } = await fixture(t, url);
    await start();
    const page = await openWithColdWorker();
    await page.bringToFront();
    await page.locator(cover).waitFor();
    const snapshot = await openEditor(page, frame);
    const initial = await snapshot();
    assert.match(initial.draft, /Unsaved editor draft/);
    assert.equal(initial.manual, 0);
    await tryEditorInput(page);
    assert.deepEqual(await snapshot(), initial);
  });
}

test("repeated breaks leave site overflow changes intact and exempt allowed and protected pages", testOptions, async (t) => {
  const url = await serve(t, () => `<!doctype html><button id="hit">Click</button><div style="height:300vh"></div>
    <script>window.hits = 0; hit.onclick = () => { window.hits += 1; };</script>`);
  const { page, load, start, stop } = await fixture(t, url);
  await load();
  const setOverflow = (cssText) => page.evaluate((style) => {
    document.documentElement.style.cssText = style;
    return document.documentElement.style.cssText;
  }, cssText);
  const readOverflow = () => page.evaluate(() => document.documentElement.style.cssText);
  for (const [before, during] of [
    ["overflow-x: scroll !important; overflow-y: visible", "overflow-x: clip; overflow-y: auto !important"],
    ["overflow: visible", "color: red"],
  ]) {
    const baseline = await setOverflow(before);
    await start();
    await page.locator(cover).waitFor();
    assert.equal(await readOverflow(), baseline);
    await page.mouse.move(200, 200);
    await page.mouse.wheel(0, 500);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => scrollY), 0);
    const changed = await setOverflow(during);
    await stop();
    assert.equal(await readOverflow(), changed);
  }
  const newTab = await page.context().newPage();
  await newTab.goto("chrome://version/");
  await start(["127.0.0.1"]);
  assert.equal(await page.locator(cover).count(), 0);
  await page.locator("#hit").click();
  assert.equal(await page.evaluate(() => window.hits), 1);
  assert.equal(newTab.url(), "chrome://version/");
  assert.equal(await newTab.locator(cover).count(), 0);
});
