# Breaklock

Deep Work. Real Breaks.

Breaklock – Pomodoro & Deep Work Timer. A free Pomodoro timer with a default 30-minute work block and a required 15-minute break. During the break, sites stay closed except the ones you allow.

The Chrome extension is in `extension/`. The site in this repository is the same timer, used to try the rhythm before installing. The public landing page is the one search engines should index. `/?app=1` is the timer window and is not indexed.

Brand rules live in `BRAND.md`. Do not redraw the files in `public/brand/`.

### Verified technical downloads

GitHub Actions tests the exact release-branch commit, packages the extension,
and checks the ZIP digest before and after testing. The ZIP stays out of Git,
public deployment files, and GitHub Actions artifacts.

After a successful development iteration, the Developer uses the connected
Vercel account to deliver the verified commit:

1. Wait for the exact commit's GitHub Actions run to pass. Rebuild the ZIP,
   check its integrity, and match its SHA-256 to the CI log.
2. Check Vercel Authentication before uploading. Give new archive bytes an
   immutable protected deployment URL without a public domain. Reuse an existing
   protected archive if its bytes match the verified digest. Verify the
   authenticated download and retain previous archives.
3. Deploy the exact Git SHA with the per-deployment build command
   `node scripts/deploy-verified-build.mjs <archive-id> <commit> <sha256> <verified-at-UTC> dev`.
   The archive ID is the unique segment in the protected Vercel hostname. Use
   the successful verification time in ISO UTC and use `rc` or `released` only
   after the corresponding approval. The build checks the checkout and archive
   protection before building the demo with the supplied metadata. GitHub
   Actions credentials and Vercel project-level metadata are unnecessary.
4. Verify the production alias, dashboard fields, ZIP isolation and demo. Abort
   on any failed gate and recover the previous verified deployment if a
   post-deployment smoke check fails.

The dashboard formats the recorded verification instant in the browser's time
zone with seconds. An archive's public-facing link uses normal Vercel sign-in.
