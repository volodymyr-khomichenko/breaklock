import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseVerifiedBuild } from "../src/lib/verified-build.ts";

const teamId = "team_OAyyQZjfoKbIu1xUP8fPI2sq";
const project = "prj_jGpO1cJCqO9nmqIHQB9alLIhFtrB";
const branch = "release/1.4.0-find-your-rhythm";
const origin = "https://breaklock-two.vercel.app";
const commit = process.env.GITHUB_SHA;
const token = process.env.VERCEL_TOKEN;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

if (!token || !bypass) throw new Error("Verified delivery requires Vercel deployment and smoke-test credentials.");
if (!/^[a-f0-9]{40}$/.test(commit ?? "") || process.env.GITHUB_REF_NAME !== branch) {
  throw new Error("Verified delivery requires an immutable commit on the development delivery branch.");
}

async function api(path, method = "GET", body) {
  const response = await fetch(`https://api.vercel.com${path}${path.includes("?") ? "&" : "?"}teamId=${teamId}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body && { "content-type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Vercel ${method} ${path} returned HTTP ${response.status}.`);
  if (method === "POST" && path.includes("/promote/")) return;
  return response.json();
}

async function ready(id) {
  for (let i = 0; i < 60; i++) {
    const deployment = await api(`/v13/deployments/${id}`);
    if (deployment.readyState === "READY") return deployment;
    if (["ERROR", "CANCELED"].includes(deployment.readyState)) break;
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  throw new Error(`Deployment ${id} did not become ready.`);
}

async function site(url, authenticated = false) {
  return fetch(url, {
    redirect: "manual",
    headers: authenticated ? { "x-vercel-protection-bypass": bypass } : {},
    signal: AbortSignal.timeout(30_000),
  });
}

function digest(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

async function verifyDemo(base, build, authenticated) {
  const [dashboard, demo, publicZip] = await Promise.all([
    site(base, authenticated),
    site(`${base}/?demo=1`, authenticated),
    site(`${base}${new URL(build.archiveUrl).pathname}`, authenticated),
  ]);
  const html = await dashboard.text();
  if (!dashboard.ok || !html.includes(build.archiveUrl) || !html.includes(build.verifiedAt)
      || !html.includes(build.commit) || !html.includes(build.status)
      || !demo.ok || !(await demo.text()).includes("Start session") || publicZip.status !== 404) {
    throw new Error("Deployment smoke check failed. Verify the dashboard, demo and archive isolation.");
  }
}

const config = await api(`/v9/projects/${project}`);
if (!config.ssoProtection?.enabled || !["all", "all_except_custom_domains", "preview"].includes(config.ssoProtection.deploymentType)) {
  throw new Error("Archive upload requires Vercel Authentication on deployment URLs.");
}

const { version } = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url), "utf8"));
const file = join(process.env.RUNNER_TEMP, "breaklock", `breaklock-${version}-cws.zip`);
const zip = await readFile(file);
const sha256 = digest(zip);
const verifiedAt = new Date().toISOString();
const archivePath = `/__breaklock_technical/${basename(file)}`;
const archiveDeployment = await api("/v13/deployments", "POST", {
  name: "breaklock",
  project,
  target: "staging",
  autoAssignCustomDomains: false,
  files: [{ file: `public${archivePath}`, data: zip.toString("base64"), encoding: "base64" }],
  projectSettings: { framework: null, installCommand: "", buildCommand: "", outputDirectory: "public" },
  meta: { breaklockCommit: commit, breaklockArchiveSha256: sha256 },
});
const archive = await ready(archiveDeployment.id);
if (archive.target === "production" || archive.alias?.length) {
  throw new Error("Unexpected archive domain assignment. The public demo was not updated.");
}
const archiveUrl = `https://${archive.url}${archivePath}`;
const approvedStatus = (process.env.BREAKLOCK_APPROVED_BUILD ?? "").split(":");
const status = approvedStatus[0] === commit && ["Release Candidate", "Released"].includes(approvedStatus[1])
  ? approvedStatus[1] : "Development Build";
const build = { version, commit, sha256, verifiedAt, status, archiveUrl };
if (!parseVerifiedBuild(JSON.stringify(build))) throw new Error("Invalid verified archive metadata.");

const [anonymous, authorized] = await Promise.all([site(archiveUrl), site(archiveUrl, true)]);
const login = anonymous.headers.get("location") ?? "";
const protectedDownload = [401, 403].includes(anonymous.status)
  || (anonymous.status === 302 && login.startsWith("https://vercel.com/sso-api?"));
if (!protectedDownload || !authorized.ok || digest(Buffer.from(await authorized.arrayBuffer())) !== sha256) {
  throw new Error("The archive did not pass access protection and byte-integrity checks.");
}

const previous = await api(`/v13/deployments/${new URL(origin).hostname}`);
const staged = await api("/v13/deployments", "POST", {
  name: "breaklock",
  project,
  target: "production",
  autoAssignCustomDomains: false,
  gitSource: { type: "github", repoId: 1474485231, ref: branch, sha: commit },
  build: { env: { VITE_BREAKLOCK_VERIFIED_BUILD: JSON.stringify(build) } },
  meta: { breaklockCommit: commit, breaklockArchiveSha256: sha256 },
});
const deployment = await ready(staged.id);
if (deployment.meta?.githubCommitSha !== commit) throw new Error("The built demo commit does not match the archive.");
await verifyDemo(`https://${deployment.url}`, build, true);
const promote = (deploymentId) => api(`/v10/projects/${project}/promote/${deploymentId}`, "POST", {});
try {
  await promote(deployment.id);
  for (let i = 0; i < 15; i++) {
    const active = await api(`/v13/deployments/${new URL(origin).hostname}`);
    if (active.id === deployment.id) break;
    if (i === 14) throw new Error("Production alias did not switch to the verified demo.");
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  await verifyDemo(origin, build, false);
} catch (error) {
  const active = await api(`/v13/deployments/${new URL(origin).hostname}`);
  if (active.id === deployment.id) await promote(previous.id);
  throw error;
}
console.log(`Verified Breaklock ${version} — ${commit} — ${verifiedAt} — SHA-256 ${sha256}`);
