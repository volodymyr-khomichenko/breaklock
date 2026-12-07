# Breaklock

Deep Work. Real Breaks.

Breaklock – Pomodoro & Deep Work Timer. A free Pomodoro timer with a default 30-minute work block and a required 15-minute break. During the break, sites stay closed except the ones you allow.

The Chrome extension is in `extension/`. The site in this repository is the same timer, used to try the rhythm before installing. The public landing page is the one search engines should index. `/?app=1` is the timer window and is not indexed.

Brand rules live in `BRAND.md`. Do not redraw the files in `public/brand/`.

## Verified development Preview

- **Production** [breaklock-two.vercel.app](https://breaklock-two.vercel.app/). Production continues to serve the last approved release.
- **Permanent Preview hostname** `breaklock-verified-preview-volodymyrkhomichenko.vercel.app` on the existing `breaklock` Vercel project. Use it after the first successful activation. Sign in with a Vercel account that has access to the project's team. The hostname remains fixed when the verified deployment changes.
- **Development branch** `preview/verified`. Push only authorized and locally verified development work to this branch. The held 1.3.24 release branch and SEC-01 hotfix stay separate. Git-triggered Vercel deployments are disabled for commits containing this configuration. GitHub Actions owns Preview updates.

### Build and verification

The [Verified Breaklock Preview workflow](.github/workflows/verified-preview.yml) runs the standard build, typecheck, lint, tests, and web regressions. It then creates and checks the exact keyless test ZIP and requires real MV3 installation and extension tests in Playwright's Chromium on the approved GitHub-hosted runner. A browser that cannot load the extension fails the mandatory gate. The DOM fixture is not a substitute for this step.

These are routine development gates. Each Preview update can proceed once they pass. Formal release QA and branded Chrome acceptance follow the separate release process. The cold-editor checks verify worker shutdown and restart through Chromium before checking that the editor's draft and submission count remain intact.

The same committed source builds the Preview landing page and web app. The workflow builds with auth disabled, without pulling any Vercel production environment and without invoking database migrations. Preview displays the manifest version, full Git SHA, build date in UTC, download button, and installation instructions. The test artifact is `breaklock-<version>-test-<short SHA>.zip`, with a root `breaklock/` directory for Load unpacked. The Store workflow remains separate. The archive and its metadata are private Preview assets on the immutable deployment. They are excluded from the Git repository, the public website's downloads and public GitHub Actions artifacts.

After local smoke tests the job stages an immutable Vercel **Preview**. It checks project identity, SSO, direct anonymous access, authenticated page and ZIP content, no-index headers, and the actual archive digest. It moves the stable alias only after those checks and a fresh GitHub head check. The job verifies the alias again and restores the previous deployment on failure when it still owns the alias. Jobs are serialized, and a superseded commit cannot replace a newer successful build. On first use an asset-free seed verifies alias protection before any ZIP is staged.

The **Open Web App** link opens the Preview timer interface. The Preview hostname is outside the extension's existing `externally_connectable` allowlist, so the Preview companion shows the disconnected state. The standalone demonstration still works. Test real companion pairing on an approved origin with an approved identity. Preview-specific pairing would require a separately approved dev-only manifest and worker configuration. This workflow does not alter the release extension's trust boundary.

### One-time activation

The protected GitHub environment `verified-preview` must restrict execution to `preview/verified` and hold:

- `VERCEL_TOKEN` scoped to the team that owns the existing `breaklock` project, with Preview deployment and alias access.
- `VERCEL_AUTOMATION_BYPASS_SECRET` for that existing project's deployment protection. Keep this value in the protected environment and never put it in URLs or build inputs.

The project must protect deployment URLs through Vercel Authentication. The stable alias must be a protected Vercel hostname, with no custom-domain exemption or shareable bypass. The job fails closed if any origin test fails. The first authorized push after activation performs the rollout. Do not activate it on a runner where browser policy blocks unpacked extensions. No Secrets or bypass links are part of the test ZIP.

### Rollback

Keep the immutable deployments shown in the successful workflow run summaries. Select the previous deployment ID from a successful Preview run. With the release workflow idle, an authorized operator can run `node scripts/verified-preview-deploy.mjs rollback dpl_<id>` from the verified checkout with the same protected credentials available. Where GitHub workflow dispatch is enabled for this workflow, the `rollback_deployment` input uses the same concurrency group. GitHub requires a workflow on the default branch for manual dispatch, so use the operator command until the workflow is approved there. The rollback rechecks the protected pages, commit, version and archive SHA-256, then points the alias at the previous deployment as a unit. No rebuild is needed. Keep the previous deployment and its files available in Vercel.

### Production release gate

Production publication, public download changes and Store submission require **QA PASS, Product Lead GO, and explicit Product Owner authorization**. The Preview workflow has no production deployment or promotion path. Before changing the existing production branch or Vercel Git settings, verify that unapproved pushes cannot auto-deploy. Keep public landing labels and existing archives aligned with the approved release. Activate a Store link only when the approved listing is public. Handle SEC-01 on its separate production security track.
