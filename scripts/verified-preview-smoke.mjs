import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";
import { assetPrefix, verifyPreview } from "./verified-preview-check.mjs";

const metadata = JSON.parse(await readFile("artifacts/verified-preview/metadata.json", "utf8"));
const config = JSON.parse(await readFile(".vercel/output/config.json", "utf8"));
const archiveRule = config.routes.find((route) => route.src === `${assetPrefix}(.*)` && route.headers);
assert.match(archiveRule.headers["Cache-Control"], /\bno-store\b/);
assert.match(config.routes.find((route) => route.src === "/(.*)" && route.headers).headers["X-Robots-Tag"], /\bnoindex\b/);
assert.ok(config.routes.some((route) => route.status === 404 && route.has?.some((rule) =>
  rule.type === "host" && rule.value === "breaklock-two.vercel.app")));

const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const origin = `http://127.0.0.1:${site.httpServer.address().port}`;
let browser;
try {
  // Vite Preview does not apply Vercel's edge response rules. The staging
  // verifier requires these headers in real HTTP responses.
  await verifyPreview(origin, metadata, { requireHeaders: false });
  browser = await chromium.launch({
    channel: "chromium", executablePath: process.env.BREAKLOCK_CHROMIUM_PATH || undefined,
  });
  const page = await browser.newPage();
  await page.goto(origin);
  const banner = page.getByRole("complementary", { name: "Preview test build" });
  assert.equal(await banner.getByRole("link", { name: "Download Test Build" }).getAttribute("href"),
    assetPrefix + metadata.archive);
  await banner.getByRole("link", { name: "Open Web App" }).click();
  await page.waitForURL((url) => url.origin === origin && url.searchParams.has("app"));
  await banner.waitFor();
  await page.getByText("Connect the extension to start a session.").waitFor();
  await page.goto(origin);
  await page.getByText("Extension not connected. Website blocking is not active.").waitFor();
  await page.getByRole("button", { name: "Start session" }).click();
  const time = await page.locator(".timer.live .time").innerText();
  await page.waitForFunction((previous) => {
    const current = document.querySelector(".timer.live .time")?.textContent;
    return current && current !== previous;
  }, time, { timeout: 8_000 });
  console.log(`Preview landing page, countdown and companion verified at ${metadata.commit}`);
  console.log(`Verified test archive ${metadata.archive} (${metadata.files} files, ${metadata.bytes} bytes), SHA-256 ${metadata.sha256}`);
} finally {
  await browser?.close();
  site.httpServer.closeAllConnections();
  await new Promise((done) => site.httpServer.close(done));
}
