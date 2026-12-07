import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const assetPrefix = "/__breaklock_preview/";
export const metadataPath = assetPrefix + "metadata.json";

export function checkMetadata(metadata) {
  assert.match(metadata.commit, /^[a-f0-9]{40}$/);
  assert.match(metadata.version, /^\d+\.\d+\.\d+(?:\.\d+)?$/);
  assert.match(metadata.sha256, /^[a-f0-9]{64}$/);
  assert.equal(metadata.archive, `breaklock-${metadata.version}-test-${metadata.commit.slice(0, 12)}.zip`);
  assert.ok(Number.isSafeInteger(metadata.bytes) && metadata.bytes > 0);
  assert.ok(Number.isSafeInteger(metadata.files) && metadata.files > 0);
  assert.ok(Number.isFinite(Date.parse(metadata.updatedAt)));
  return metadata;
}

export async function requireProtected(origin, paths, request = fetch) {
  for (const path of paths) {
    const response = await request(origin + path, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    const location = response.headers.get("location");
    const login = response.status >= 300 && response.status < 400 && location &&
      new URL(location, origin).origin === "https://vercel.com";
    assert.ok(response.status === 401 || response.status === 403 || login,
      `Anonymous ${origin}${path} must require Vercel authentication. HTTP ${response.status}`);
    await response.body?.cancel();
  }
}

export async function verifyPreview(origin, expected, { bypass, requireHeaders = true, request = fetch } = {}) {
  async function get(path, redirectAllowed = false) {
    let url = new URL(path, origin);
    const headers = bypass ? { "x-vercel-protection-bypass": bypass } : {};
    for (let hop = 0; hop < 3; hop += 1) {
      const response = await request(url, { headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
      if (redirectAllowed && [301, 302, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get("location");
        assert.ok(location, "Redirect has no location");
        url = new URL(location, url);
        assert.equal(url.origin, origin, "Refusing to forward a protection credential to another origin");
        continue;
      }
      assert.equal(response.status, 200, `${url.href} HTTP ${response.status}`);
      if (requireHeaders) assert.match(response.headers.get("x-robots-tag") ?? "", /\bnoindex\b/i);
      return response;
    }
    throw new Error("Preview redirect limit exceeded");
  }

  const metadata = checkMetadata(await (await get(metadataPath)).json());
  if (expected) assert.deepEqual(metadata, expected);
  const downloadPath = assetPrefix + metadata.archive;
  for (const path of ["/", "/?app=1"]) {
    const html = await (await get(path, true)).text();
    for (const [key, value] of [
      ["commit", metadata.commit], ["version", metadata.version], ["sha256", metadata.sha256],
    ]) assert.ok(html.includes(`data-preview-${key}="${value}"`), `Missing Preview ${key} at ${path}`);
    assert.ok(html.includes(`href="${downloadPath}"`), `Missing matching test archive at ${path}`);
    assert.ok(html.includes('href="/?app=1"'), `Missing web app link at ${path}`);
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\//i);
  }
  const archive = await get(downloadPath);
  if (requireHeaders) assert.match(archive.headers.get("cache-control") ?? "", /\bno-store\b/i);
  const bytes = Buffer.from(await archive.arrayBuffer());
  assert.equal(bytes.length, metadata.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), metadata.sha256);
  return metadata;
}

// The alias is the single switch for the web application, metadata and ZIP.
export async function replaceVerifiedAlias(deployment, previous, checks) {
  await checks.verifyDeployment(deployment);
  await checks.beforeMove();
  assert.equal(await checks.currentAlias(), previous, "Preview alias changed during staging");
  try {
    await checks.assign(deployment);
    await checks.verifyAlias(deployment);
    await checks.afterMove();
  } catch (cause) {
    // A competing operator can move the alias. Restore only our own update.
    try {
      if (await checks.currentAlias() === deployment) {
        await checks.assign(previous);
        await checks.verifyAlias(previous);
      }
    } catch (rollback) {
      throw new AggregateError([cause, rollback], "Preview verification failed and rollback could not be verified");
    }
    throw cause;
  }
}
