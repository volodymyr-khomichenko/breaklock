import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";

async function openBrowser(t, liveUrl) {
  let url = liveUrl;
  if (!url) {
    const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
    t.after(() => new Promise((resolve) => site.httpServer.close(resolve)));
    url = `http://127.0.0.1:${site.httpServer.address().port}/`;
  }
  const browser = await chromium.launch({
    channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined,
  });
  t.after(() => browser.close());
  return { browser, url };
}

test("the standalone demo adds five minutes once, persists on reload, and reaches the new break", {
  timeout: 30_000,
}, async (t) => {
  const { browser, url } = await openBrowser(t, process.env.BREAKLOCK_DEMO_ORIGIN);
  const page = await browser.newPage({ viewport: { width: 360, height: 670 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(url);
  assert.equal(response.status(), 200);
  await page.getByRole("link", { name: "Try Breaklock" }).click();
  await page.waitForURL((current) => current.searchParams.has("demo"));
  const button = page.getByRole("button", { name: "+5 min", exact: true });
  assert.equal(await button.isVisible(), false);
  await page.getByRole("button", { name: "Start session" }).click();
  await button.waitFor();
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("breaklock")));
  const original = await read();
  await button.click();
  await button.waitFor({ state: "hidden" });
  const extended = await read();
  assert.equal(extended.endsAt, original.endsAt + 300_000);
  assert.equal(extended.workMinutes, original.workMinutes);
  assert.equal(extended.breakMinutes, original.breakMinutes);
  assert.equal(extended.focusExtended, true);
  await page.reload();
  await page.getByText("Focus session", { exact: true }).waitFor();
  assert.equal(await button.isVisible(), false);
  assert.equal((await read()).endsAt, extended.endsAt);
  await page.clock.setSystemTime(extended.endsAt + 10);
  await page.getByText("TIME TO RECHARGE", { exact: true }).waitFor();
  assert.equal(await button.isVisible(), false);
  assert.deepEqual(errors, []);
});

test("the connected demo only updates after the worker confirms the requested deadline", {
  timeout: 25_000, skip: Boolean(process.env.BREAKLOCK_DEMO_ORIGIN),
}, async (t) => {
  const { browser, url } = await openBrowser(t);
  const page = await browser.newPage();
  const original = Date.now() + 20 * 60_000;
  let remote = { enabled: true, phase: "work", endsAt: original, workMinutes: 20, breakMinutes: 8 };
  const requests = [];
  let confirmExtension;
  await page.exposeBinding("focusTestReply", (_source, command) => {
    if (command.type === "get") return remote;
    requests.push(command);
    return new Promise((resolve) => { confirmExtension = resolve; });
  });
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.chrome, "runtime", { value: {
      sendMessage(_id, command, callback) {
        void globalThis.focusTestReply(command).then(callback);
      },
    } });
  });
  await page.goto(new URL("?app=1", url).href);
  const extend = page.getByRole("button", { name: "+5 min", exact: true });
  await extend.click();
  assert.equal(await extend.isDisabled(), true);
  assert.match(await page.locator(".time").innerText(), /^(19|20):/);
  while (!confirmExtension) await new Promise(setImmediate);
  assert.deepEqual(requests, [{ type: "extend-focus", endsAt: original }]);
  remote = { ...remote, focusExtended: true, endsAt: original + 300_000 };
  confirmExtension(remote);
  await extend.waitFor({ state: "hidden" });
  assert.match(await page.locator(".time").innerText(), /^(24|25):/);
});
