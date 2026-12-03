import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { APP_ORIGINS, APP_URL, EXTENSION_ID, isAppUrl } from "./link.js";

test("the published site can talk to this extension id", () => {
  const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  const digest = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex").slice(0, 32);
  const id = [...digest].map((char) => String.fromCharCode("a".charCodeAt(0) + Number.parseInt(char, 16))).join("");
  assert.equal(id, EXTENSION_ID);
  assert.deepEqual(manifest.externally_connectable.matches, APP_ORIGINS);
  assert.equal(APP_URL, "https://breaklock-two.vercel.app/?app=1");
  assert.equal(APP_ORIGINS.some((origin) => APP_URL.startsWith(origin.replace("*", ""))), true);
});

test("Open App matches the companion route independently of other query parameters", () => {
  for (const url of [
    APP_URL, "https://breaklock-two.vercel.app?source=popup&app=%31#session",
    "https://breaklock-volodymyrkhomichenko.vercel.app/?app=1&utm_medium=test",
    "https://breaklock-volodymyrkhomichenko.vercel.app/?source=popup&app=%221%22#session",
  ]) assert.equal(isAppUrl(url), true, url);
  for (const url of [
    "https://breaklock-two.vercel.app/", "https://breaklock-two.vercel.app/support?app=1",
    "https://breaklock-two.vercel.app/?app=1&app=2", "https://breaklock-two.vercel.app.fake/?app=1",
    "https://breaklock-two.vercel.app/?app=%221%22&app=1", "https://breaklock-two.vercel.app/?app=%222%22",
    "http://breaklock-two.vercel.app/?app=1", "about:blank",
  ]) assert.equal(isAppUrl(url), false, url);
});
