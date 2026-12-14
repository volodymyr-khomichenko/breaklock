# Breaklock

Deep Work. Real Breaks.

Breaklock – Pomodoro & Deep Work Timer. A free Pomodoro timer with a default 30-minute work block and a required 15-minute break. During the break, sites stay closed except the ones you allow.

The Chrome extension is in `extension/`. The site in this repository is the same timer, used to try the rhythm before installing. The public landing page is the one search engines should index. `/?app=1` is the timer window and is not indexed.

Brand rules live in `BRAND.md`. Do not redraw the files in `public/brand/`.

### Verified technical downloads

The development delivery workflow packages and tests the extension from the
delivery commit. It creates an immutable archive deployment under Vercel
Authentication, checks its SHA-256 and anonymous access, then builds and verifies
the companion for that commit before promoting it. The dashboard uses the UTC
verification timestamp captured by the workflow and formats it in the browser's
time zone. Previous archive deployments and their URLs are retained.

Configure `VERCEL_TOKEN` and `VERCEL_AUTOMATION_BYPASS_SECRET` in GitHub Actions
for the authorized Breaklock delivery branch. The bypass is used only by the
workflow's private smoke requests. The public dashboard links to the normal
Vercel Authentication URL. The default label is Development Build. After formal
approval, `BREAKLOCK_APPROVED_BUILD` may specify the full approved commit SHA
followed by `:Release Candidate` or `:Released`.
