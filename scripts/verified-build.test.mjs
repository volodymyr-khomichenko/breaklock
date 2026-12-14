import assert from "node:assert/strict";
import test from "node:test";
import { formatVerifiedTime, parseVerifiedBuild } from "../src/lib/verified-build.ts";

const build = {
  version: "1.4.0",
  commit: "a".repeat(40),
  sha256: "b".repeat(64),
  verifiedAt: "2026-12-14T13:42:18.000Z",
  status: "Development Build",
  archiveUrl: "https://breaklock-abc123-volodymyrkhomichenko.vercel.app/__breaklock_technical/breaklock-1.4.0-cws.zip",
};

test("verified build metadata accepts only immutable protected archive references", () => {
  assert.deepEqual(parseVerifiedBuild(JSON.stringify(build)), build);
  for (const invalid of [
    { archiveUrl: "https://breaklock-two.vercel.app/__breaklock_technical/breaklock-1.4.0-cws.zip" },
    { archiveUrl: build.archiveUrl + "?protection-bypass=private" },
    { version: "1.3.24" },
    { commit: "aaaaaaa" },
    { sha256: "" },
    { verifiedAt: "2026-12-14T13:42:18" },
    { status: "unverified" },
  ]) {
    assert.equal(parseVerifiedBuild(JSON.stringify({ ...build, ...invalid })), null);
  }
  assert.equal(parseVerifiedBuild(undefined), null);
});

test("formatting uses the recorded instant with seconds across local date boundaries", () => {
  assert.equal(formatVerifiedTime(build.verifiedAt, "Europe/Kyiv"), "December 14, 2026 — 15:42:18");
  assert.equal(formatVerifiedTime(build.verifiedAt, "Pacific/Auckland"), "December 15, 2026 — 02:42:18");
});
