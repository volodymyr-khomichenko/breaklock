import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";
import { APP_ORIGINS } from "../extension/link.js";

const remoteScript = /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\//i;
const grokScript = /\/grok-app-builder\/extensions\.js/i;
const publicPages = ["/", "/?app=1", "/?app=%221%22", "/privacy", "/support", "/?install=1&platform=ios"];

test("the generated production handler excludes remote scripts from companion pages on both trusted origins", async () => {
  const output = new URL("../.vercel/output/functions/__server.func/index.mjs", import.meta.url);
  const { default: handler } = await import(output.href);
  for (const pattern of APP_ORIGINS) {
    const origin = new URL(pattern).origin;
    for (const path of publicPages) {
      const url = origin + path;
      const response = await handler.fetch(new Request(url, {
        headers: { accept: "text/html", "x-forwarded-host": "breaklock-preview.grok.me" },
      }), {});
      const html = await response.text();
      assert.doesNotMatch(html, remoteScript, url);
      assert.doesNotMatch(html, grokScript, url);
      if (path === "/?app=1") {
        assert.equal(response.status, 307, url);
        assert.equal(response.headers.get("location"), "/?app=%221%22", url);
        continue;
      }
      assert.equal(response.status, 200, url);
      if (!path.includes("install=")) assert.match(html, /rel="manifest"/, url);
      if (path === "/privacy") assert.match(html, /serves its JavaScript from its own origin/);
    }
    const auth = await handler.fetch(new Request(origin + "/api/auth/get-session"), {});
    assert.equal(auth.status, 404, origin);
  }
});

test("the production preview loads its timer and serves no remote scripts to the browser", { timeout: 20_000 }, async (t) => {
  const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => new Promise((resolve) => site.httpServer.close(resolve)));
  const browser = await chromium.launch({
    executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined,
    channel: "chromium",
  });
  t.after(() => browser.close());
  const origin = `http://127.0.0.1:${site.httpServer.address().port}`;
  const page = await browser.newPage();
  const remoteScripts = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script" && !request.url().startsWith(origin + "/")) {
      remoteScripts.push(request.url());
    }
  });
  await page.goto(origin + "/?app=1");
  await page.getByRole("button", { name: "Start session" }).waitFor();
  await page.goto(origin + "/privacy");
  await page.getByRole("heading", { name: "Privacy policy" }).waitFor();
  assert.deepEqual(remoteScripts, []);
});
