import assert from "node:assert/strict";
import test from "node:test";
import { replaceVerifiedAlias, requireProtected, verifyPreview } from "./verified-preview-check.mjs";

function fixture({ invalid, stale, failsAfterMove } = {}) {
  let active = "previous";
  const writes = [];
  return {
    writes,
    active: () => active,
    checks: {
      verifyDeployment() { assert.ok(!invalid, "Invalid staged deployment"); },
      beforeMove() { assert.ok(!stale, "Newer source is pending"); },
      currentAlias: () => active,
      assign(id) { writes.push(id); active = id; },
      verifyAlias(id) { assert.equal(active, id); },
      afterMove() { assert.ok(!failsAfterMove, "Stable alias verification failed"); },
    },
  };
}

test("a failed staging check or stale SHA leaves the stable alias alone", async () => {
  for (const options of [{ invalid: true }, { stale: true }]) {
    const state = fixture(options);
    await assert.rejects(replaceVerifiedAlias("next", "previous", state.checks));
    assert.deepEqual(state.writes, []);
    assert.equal(state.active(), "previous");
  }
});

test("a failed stable-URL check restores the previous whole deployment", async () => {
  const state = fixture({ failsAfterMove: true });
  await assert.rejects(replaceVerifiedAlias("next", "previous", state.checks));
  assert.deepEqual(state.writes, ["next", "previous"]);
});

test("moving the alias to an older verified deployment restores website and download together", async () => {
  const state = fixture();
  await replaceVerifiedAlias("earlier-immutable-deployment", "previous", state.checks);
  assert.equal(state.active(), "earlier-immutable-deployment");
  assert.deepEqual(state.writes, ["earlier-immutable-deployment"]);
});

test("anonymous access rejects both exposed downloads and arbitrary redirect destinations", async () => {
  const origin = "https://private-preview.vercel.app";
  const denied = () => new Response("Authentication required", { status: 401 });
  await requireProtected(origin, ["/", "/test.zip"], denied);
  await assert.rejects(requireProtected(origin, ["/test.zip"], () => new Response("zip", { status: 200 })));
  await assert.rejects(requireProtected(origin, ["/"], () =>
    new Response(null, { status: 302, headers: { location: "https://outside.example/" } })));
});

test("a corrupt archive cannot pass Preview verification", async () => {
  const commit = "a".repeat(40);
  const metadata = {
    commit, version: "1.3.24", updatedAt: "2026-12-07T00:00:00Z",
    archive: `breaklock-1.3.24-test-${commit.slice(0, 12)}.zip`, sha256: "0".repeat(64), bytes: 3, files: 1,
  };
  const html = `<aside data-preview-commit="${metadata.commit}" data-preview-version="${metadata.version}" data-preview-sha256="${metadata.sha256}">
    <a href="/__breaklock_preview/${metadata.archive}">Download Test Build</a><a href="/?app=1">Open Web App</a></aside>`;
  await assert.rejects(verifyPreview("https://preview.vercel.app", metadata, {
    requireHeaders: false,
    request: (url) => String(url).endsWith("metadata.json") ? Response.json(metadata) :
      new Response(String(url).endsWith(".zip") ? "zip" : html),
  }), /Expected values to be strictly equal/);
});
