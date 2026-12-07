import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assetPrefix, checkMetadata, metadataPath, replaceVerifiedAlias, requireProtected, verifyPreview } from "./verified-preview-check.mjs";

const projectId = "prj_jGpO1cJCqO9nmqIHQB9alLIhFtrB";
const teamId = "team_OAyyQZjfoKbIu1xUP8fPI2sq";
const alias = "breaklock-verified-preview-volodymyrkhomichenko.vercel.app";
const production = "breaklock-two.vercel.app";
const previewRef = "refs/heads/preview/verified";
const publicHosts = new Set([production, "breaklock-volodymyrkhomichenko.vercel.app",
  "breaklock-git-main-volodymyrkhomichenko.vercel.app"]);
const token = process.env.VERCEL_TOKEN;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const [mode, rollbackId] = process.argv.slice(2);
assert.ok(token && bypass, "The protected verified-preview environment needs both Vercel credentials");
assert.ok(mode === "publish" || mode === "rollback", "Use publish or rollback <deployment-id>");
if (mode === "publish") {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.GITHUB_REPOSITORY, "volodymyr-khomichenko/breaklock");
  assert.equal(process.env.GITHUB_REF, previewRef);
} else {
  assert.match(rollbackId ?? "", /^dpl_[A-Za-z0-9]+$/);
}

async function api(path, body, missing = false) {
  const url = new URL(path, "https://api.vercel.com");
  url.searchParams.set("teamId", teamId);
  const response = await fetch(url, {
    redirect: "error",
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (missing && response.status === 404) return null;
  assert.ok(response.ok, `Vercel ${path} HTTP ${response.status}`);
  return response.json();
}

const getDeployment = (id) => api(`/v13/deployments/${encodeURIComponent(id)}`);
async function currentAlias() {
  const value = await api(`/v4/aliases/${alias}`, undefined, true);
  if (!value) return null;
  const id = value.deployment?.id ?? value.deploymentId;
  assert.match(id, /^dpl_[A-Za-z0-9]+$/, "Cannot determine the current Preview deployment");
  return id;
}

async function requirePreviewDeployment(id) {
  const value = await getDeployment(id);
  assert.equal(value.projectId ?? value.project?.id, projectId);
  assert.ok(value.target === null || value.target === "preview", "Deployment must be a Preview");
  assert.equal(value.readyState, "READY");
  assert.match(value.url, /^breaklock-[a-z0-9-]+\.vercel\.app$/);
  assert.ok(!publicHosts.has(value.url) && !value.alias?.some((host) => publicHosts.has(host)));
  return value;
}

async function requireProjectProtection() {
  const project = await api(`/v9/projects/${projectId}`);
  assert.equal(project.id, projectId);
  assert.equal(project.accountId, teamId);
  assert.ok(["all", "all_except_custom_domains"].includes(project.ssoProtection?.deploymentType) &&
    project.ssoProtection?.enabled !== false, "The existing project must protect its deployment URLs with Vercel Authentication");
  if (project.ssoProtection.deploymentType !== "all") {
    const domain = await api(`/v9/projects/${projectId}/domains/${alias}`, undefined, true);
    assert.equal(domain, null, "The stable alias must not be a project custom domain exempt from protection");
  }
}

async function requirePreviewEnvironmentIsolation() {
  // Read environment metadata only. The unprivileged build uses no project
  // environment pull. Fail if Vercel could inject shared production secrets.
  const { envs } = await api(`/v9/projects/${projectId}/env?decrypt=false`);
  assert.ok(Array.isArray(envs), "Preview environment metadata is unavailable");
  for (const item of envs) {
    const targets = Array.isArray(item.target) ? item.target : [item.target];
    if (!targets.includes("preview")) continue;
    const publicSetting = ["VITE_AUTH_ENABLED", "VITE_GROK_EXTENSIONS", "VITE_PROJECT_ID"].includes(item.key);
    assert.ok(publicSetting || !targets.includes("production"),
      `Preview may not receive a shared Production environment variable (${item.key})`);
    assert.ok(!/DATABASE|POSTGRES|PGHOST|PGPASSWORD|PGLITE_DATA_DIR/i.test(item.key),
      `Preview may not receive a database binding (${item.key})`);
  }
}

async function assign(id) {
  await requirePreviewDeployment(id);
  await api(`/v2/deployments/${id}/aliases`, { alias });
}

async function checkSeed(host) {
  await requireProtected(`https://${host}`, ["/", metadataPath]);
  const result = await fetch(`https://${host}/`, {
    headers: { "x-vercel-protection-bypass": bypass }, redirect: "manual", signal: AbortSignal.timeout(20_000),
  });
  assert.equal(result.status, 200);
  assert.match(await result.text(), /Breaklock Preview is waiting for its first verified build/);
}

async function verifySite(host, deployment, expected) {
  if (deployment.meta?.breaklockVerifiedPreviewSeed === "1") {
    assert.equal(expected, undefined);
    return checkSeed(host);
  }
  const origin = `https://${host}`;
  assert.match(deployment.meta?.breaklockVerifiedPreviewCommit ?? "", /^[a-f0-9]{40}$/);
  await requireProtected(origin, ["/", metadataPath]);
  const metadata = await verifyPreview(origin, expected, { bypass });
  assert.equal(metadata.commit, deployment.meta.breaklockVerifiedPreviewCommit);
  await requireProtected(origin, [assetPrefix + metadata.archive]);
  return metadata;
}

function stage(directory, meta) {
  const config = join(directory, ".vercel");
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, "project.json"), JSON.stringify({ projectId, orgId: teamId, projectName: "breaklock" }));
  const args = ["--yes", "vercel@68.6.0", "deploy", "--prebuilt", "--environment", "preview", "--yes",
    "--project", projectId, "--scope", teamId];
  for (const entry of Object.entries(meta)) args.push("--meta", entry.join("="));
  const env = { ...process.env };
  delete env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const output = execFileSync("npx", args, { cwd: directory, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  const url = output.trim().split("\n").at(-1);
  assert.match(url, /^https:\/\/breaklock-[a-z0-9-]+\.vercel\.app$/);
  return new URL(url).hostname;
}

function requireLatest() {
  if (mode === "rollback") return;
  const current = execFileSync("git", ["ls-remote", "--exit-code", "origin", previewRef], { encoding: "utf8" }).split(/\s+/)[0];
  assert.equal(current, process.env.GITHUB_SHA, "A newer Preview revision has been pushed");
}

await requireProjectProtection();
await requirePreviewEnvironmentIsolation();
const productionId = (await getDeployment(production)).id;
let previous = await currentAlias();
if (!previous) {
  assert.equal(mode, "publish", "No stable Preview exists to roll back");
  // First use: prove alias protection with an asset-free deployment before
  // staging a package. A failed bootstrap has no downloadable test bytes.
  requireLatest();
  const seed = "artifacts/verified-preview/seed";
  const output = join(seed, ".vercel/output");
  mkdirSync(join(output, "static"), { recursive: true });
  writeFileSync(join(output, "config.json"), '{"version":3}');
  writeFileSync(join(output, "static/index.html"),
    '<!doctype html><meta name="robots" content="noindex,nofollow"><title>Breaklock Preview</title><p>Breaklock Preview is waiting for its first verified build.</p>');
  const seedHost = stage(seed, { breaklockVerifiedPreviewSeed: "1" });
  const deployment = await requirePreviewDeployment(seedHost);
  await checkSeed(seedHost);
  assert.equal(await currentAlias(), null);
  await assign(deployment.id);
  await checkSeed(alias);
  previous = deployment.id;
}

const prior = await requirePreviewDeployment(previous);
const priorMetadata = await verifySite(prior.url, prior);
await verifySite(alias, prior, priorMetadata);
const metadata = mode === "publish"
  ? checkMetadata(JSON.parse(readFileSync("artifacts/verified-preview/metadata.json", "utf8")))
  : undefined;
if (metadata) assert.equal(metadata.commit, process.env.GITHUB_SHA);
requireLatest();
await requireProjectProtection();
await requirePreviewEnvironmentIsolation();
const next = await requirePreviewDeployment(metadata ? stage(".", {
  breaklockVerifiedPreviewCommit: metadata.commit,
  githubCommitRef: `verified-stage-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
}) : rollbackId);
assert.ok(!next.meta?.breaklockVerifiedPreviewSeed, "Select a previously verified build, not the bootstrap seed");
let verifiedMetadata;
await replaceVerifiedAlias(next.id, previous, {
  async verifyDeployment() { verifiedMetadata = await verifySite(next.url, next, metadata); },
  async beforeMove() {
    requireLatest();
    await requireProjectProtection();
    assert.equal((await getDeployment(production)).id, productionId, "Production changed during Preview verification");
  },
  currentAlias,
  assign,
  verifyAlias: async (id) => verifySite(alias, id === next.id ? next : prior,
    id === next.id ? verifiedMetadata : priorMetadata),
  async afterMove() {
    requireLatest();
    assert.equal((await getDeployment(production)).id, productionId, "Production changed during Preview verification");
  },
});
console.log(`Verified Preview https://${alias} deployment ${next.id}, previous ${previous}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import("node:fs");
  const { archive, version, commit, sha256 } = verifiedMetadata;
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    `## [Verified Preview](https://${alias}/)`,
    ``,
    `- Version \`${version}\``,
    `- Commit \`${commit}\``,
    `- [Protected test archive](https://${alias}${assetPrefix}${archive})`,
    `- Archive SHA-256 \`${sha256}\``,
    `- Deployment \`${next.id}\`, previous \`${previous}\``,
    ``,
  ].join("\n"));
}
