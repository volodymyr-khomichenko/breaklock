import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { APP_ORIGINS, APP_URL, EXTENSION_ID } from "./link.js";

test("the published site can talk to this extension id", () => {
  const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  const digest = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex").slice(0, 32);
  const id = [...digest].map((char) => String.fromCharCode("a".charCodeAt(0) + Number.parseInt(char, 16))).join("");
  assert.equal(id, EXTENSION_ID);
  assert.deepEqual(manifest.externally_connectable.matches, APP_ORIGINS);
  assert.equal(APP_URL, "https://breaklock-two.vercel.app/?app=1");
  assert.equal(APP_ORIGINS.some((origin) => APP_URL.startsWith(origin.replace("*", ""))), true);
});
