import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseVerifiedBuild } from "../src/lib/verified-build.ts";
import { exitStatusFromChild, isMainModule, projectRoot } from "./with-app-env.mjs";

const statuses = { dev: "Development Build", rc: "Release Candidate", released: "Released" };

export function verifiedDelivery([archive, commit, sha256, verifiedAt, status], version, checkout) {
  if (commit !== checkout || !/^[a-z0-9]+$/.test(archive ?? "")) {
    throw new Error("Delivery must match the checked-out commit and a protected archive deployment.");
  }
  const archiveUrl = `https://breaklock-${archive}-volodymyrkhomichenko.vercel.app/__breaklock_technical/breaklock-${version}-cws.zip`;
  const build = parseVerifiedBuild(JSON.stringify({ version, commit, sha256, verifiedAt, status: statuses[status], archiveUrl }));
  if (!build) throw new Error("Invalid verified delivery metadata.");
  return build;
}

export function requiresVercelSignIn(response, archiveUrl) {
  if ([401, 403].includes(response.status)) return true;
  if (response.status !== 302) return false;
  const location = response.headers.get("location");
  if (!location) return false;
  try {
    const url = new URL(location);
    return url.origin === "https://vercel.com" && url.pathname === "/sso-api"
      && url.searchParams.get("url") === archiveUrl;
  } catch {
    return false;
  }
}

if (isMainModule(import.meta.url)) {
  const root = projectRoot();
  const { version } = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));
  const checkout = process.env.VERCEL_GIT_COMMIT_SHA
    || spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout?.trim();
  const build = verifiedDelivery(process.argv.slice(2), version, checkout);
  const response = await fetch(build.archiveUrl, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
  if (!requiresVercelSignIn(response, build.archiveUrl)) {
    throw new Error("Archive protection check failed. Delivery stopped before the web build.");
  }
  console.log(`Protected archive verified for ${build.commit} (HTTP ${response.status}).`);
  const result = spawnSync("npm", ["run", "build"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, VITE_BREAKLOCK_DELIVERY: JSON.stringify(build) },
  });
  if (result.error) throw result.error;
  process.exitCode = exitStatusFromChild(result.status, result.signal);
}
