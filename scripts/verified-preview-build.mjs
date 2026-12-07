import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const directory = "artifacts/verified-preview";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
assert.equal(git("status", "--porcelain"), "", "Preview requires a clean checkout");
const commit = git("rev-parse", "HEAD");
const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
assert.match(manifest.version, /^\d+\.\d+\.\d+(?:\.\d+)?$/);
assert.equal(manifest.manifest_version, 3);

if (process.argv[2] === "package") {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  execFileSync("python3", ["scripts/verified-preview-archive.py", directory, manifest.version, commit], {
    stdio: "inherit",
  });
} else if (process.argv[2] === "build") {
  const metadata = JSON.parse(readFileSync(join(directory, "metadata.json"), "utf8"));
  assert.equal(metadata.commit, commit);
  assert.equal(metadata.version, manifest.version);
  assert.equal(metadata.archive, `breaklock-${manifest.version}-test-${commit.slice(0, 12)}.zip`);
  const archive = join(directory, metadata.archive);
  const bytes = readFileSync(archive);
  assert.equal(bytes.length, metadata.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), metadata.sha256);
  // Use a literal allowlist for build inputs. No production .env pull, database
  // migration or production extension identity is part of this job.
  execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--mode", "verified-preview"], {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      CI: process.env.CI,
      NODE_ENV: "production",
      VITE_AUTH_ENABLED: "false",
      VITE_GROK_EXTENSIONS: "0",
      VITE_BREAKLOCK_EXTENSION_ID: "",
      VITE_BREAKLOCK_VERIFIED_PREVIEW: JSON.stringify(metadata),
    },
  });
  const output = ".vercel/output";
  const files = readdirSync(join(output, "static"), { recursive: true });
  const downloads = files.filter((path) => path.endsWith(".zip")).sort();
  assert.deepEqual(downloads, ["breaklock-1.3.16-cws.zip", "breaklock.zip"], "Unexpected public archive inventory");
  for (const [name, sha] of [
    ["breaklock-1.3.16-cws.zip", "be4feb31a2f01a26b8b693a79c02edb41b8db6151897f30fe304a8794188c898"],
    ["breaklock.zip", "173d2ce226047cabf29b91baba51903efb00fec6b5d0245804b405ede9d15677"],
  ]) {
    assert.equal(createHash("sha256").update(readFileSync(join(output, "static", name))).digest("hex"), sha);
  }
  const destination = join(output, "static", "__breaklock_preview");
  mkdirSync(destination);
  copyFileSync(archive, join(destination, metadata.archive));
  copyFileSync(join(directory, "metadata.json"), join(destination, "metadata.json"));

  const configPath = join(output, "config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  config.routes.unshift(
    ...["breaklock-two.vercel.app", "breaklock-volodymyrkhomichenko.vercel.app",
      "breaklock-git-main-volodymyrkhomichenko.vercel.app"].map((host) => ({
      src: "/__breaklock_preview/(.*)", has: [{ type: "host", value: host }], status: 404,
    })),
    {
      src: "/__breaklock_preview/(.*)",
      headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" },
      continue: true,
    },
    {
      src: "/(.*)",
      headers: { "X-Robots-Tag": "noindex, nofollow, noarchive" },
      continue: true,
    },
  );
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
} else {
  throw new Error("Use verified-preview-build.mjs package or build");
}
