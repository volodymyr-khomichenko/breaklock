/* global chrome */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const extension = fileURLToPath(new URL(".", import.meta.url));
const cover = "#breaklock-lock-host";
const testOptions = { timeout: 40_000 };
const domFixture = process.env.BREAKLOCK_DOM_FIXTURE === "1";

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

async function fixture(t, url) {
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
  if (domFixture) return createDomFixture(context, url);

  const worker = context.serviceWorkers()[0] ??
    await context.waitForEvent("serviceworker", { timeout: 8_000 }).catch((cause) => {
      throw new Error("Browser fixture loaded no Breaklock service worker. Use Chromium with unpacked extensions enabled.", { cause });
    });
  const commands = await context.newPage();
  await commands.goto(new URL("popup.html", worker.url()).href);
  const page = await context.newPage();

  return {
    page,
    async load() {
      await page.goto(url);
      await page.bringToFront();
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
async function createDomFixture(context, url) {
  const page = await context.newPage();
  const [policy, content] = await Promise.all(
    ["overlay-policy.js", "content.js"].map((name) => readFile(new URL(name, import.meta.url), "utf8")),
  );
  await page.addInitScript({ content: `
    (() => {
      let state = {};
      const listeners = [];
      Object.defineProperties(chrome, {
        runtime: { value: {
          sendMessage: async () => ({ url: ${JSON.stringify(url)} }),
          onMessage: { addListener() {} },
        } },
        storage: { value: {
          local: { get(_keys, callback) { callback(state); } },
          onChanged: { addListener(callback) { listeners.push(callback); } },
        } },
      });
      globalThis.breaklockFixtureState = (next) => {
        state = { ...state, ...next };
        for (const listener of listeners) listener(next, "local");
      };
    })();
    ${policy}
    ${content}
  ` });
  async function update(next) {
    await Promise.all(page.frames().map((frame) => frame.evaluate((state) => {
      globalThis.breaklockFixtureState(state);
    }, next)));
  }
  return {
    page,
    async load() {
      await page.goto(url);
      await page.bringToFront();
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

test("separately mounted linked popovers keep their native click target", testOptions, async (t) => {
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
  await stop();
  assert.equal(await child.evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await parent.evaluate((el) => el.matches(":popover-open")), true);
  assert.equal(await page.locator("#note").inputValue(), "unsaved");
  assert.deepEqual(await page.evaluate(() => [window.resets, window.hits]), [0, 0]);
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

const frameMarkup = `<!doctype html><input id="draft" value="iframe draft"><button id="hit">Click</button>
  <script>window.hits = 0; window.keys = 0; window.blurs = 0;
    hit.onclick = () => { window.hits += 1; };
    draft.onkeydown = () => { window.keys += 1; };
    draft.onblur = () => { window.blurs += 1; };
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
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const state = () => draft.evaluate((el) => ({
      value: el.value, focused: document.activeElement === el,
      hits: window.hits, keys: window.keys, blurs: window.blurs,
    }));
    assert.deepEqual(await state(), { value: "iframe draft", focused: true, hits: 0, keys: 0, blurs: 0 });
    await shorten();
    await page.locator(cover).waitFor({ state: "detached" });
    await page.keyboard.press("End");
    await page.keyboard.type("Z");
    assert.equal(await draft.inputValue(), "iframe draftZ");
    await button.click();
    assert.equal((await state()).hits, 1);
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
