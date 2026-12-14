import assert from "node:assert/strict";
import test from "node:test";
import { formatVerifiedTime, parseVerifiedBuild } from "../src/lib/verified-build.ts";
import { requiresVercelSignIn, verifiedDelivery } from "./deploy-verified-build.mjs";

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

test("connected delivery couples the archive metadata to the checked-out commit", () => {
  const args = ["abc123", build.commit, build.sha256, build.verifiedAt, "dev"];
  assert.deepEqual(verifiedDelivery(args, build.version, build.commit), build);
  assert.throws(() => verifiedDelivery(args, build.version, "c".repeat(40)), /checked-out commit/);
  assert.throws(() => verifiedDelivery(args.with(0, "bad.example"), build.version, build.commit), /protected archive/);
  assert.throws(() => verifiedDelivery(args.with(4, "unapproved"), build.version, build.commit), /Invalid/);
});

test("delivery accepts only access denial or the exact archive's Vercel sign-in redirect", () => {
  const redirect = (url) => new Response(null, { status: 302, headers: { location: url } });
  const login = new URL("https://vercel.com/sso-api");
  login.searchParams.set("url", build.archiveUrl);
  assert.equal(requiresVercelSignIn(redirect(login.href), build.archiveUrl), true);
  assert.equal(requiresVercelSignIn(new Response(null, { status: 401 }), build.archiveUrl), true);
  assert.equal(requiresVercelSignIn(new Response(null, { status: 200 }), build.archiveUrl), false);
  assert.equal(requiresVercelSignIn(redirect(login.href.replace("vercel.com", "vercel.com.example.net")), build.archiveUrl), false);
  assert.equal(requiresVercelSignIn(redirect(login.href), build.archiveUrl + ".other"), false);
});
