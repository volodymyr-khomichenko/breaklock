# Breaklock 1.3.23 release candidate

Developer handoff for GPT QA Lead. Codex (GPT-6) verified the 1.3.22 baseline at `c43aaf1a331b05b354cdf8797c7650121b1d4e2b` against GitHub before making the changes. The candidate is on `release/1.3.23-release-blockers`. Release remains on hold.

## Blocker status

| Finding | Result |
| --- | --- |
| D2-R, High / P1 | Guard restoration implemented. The reproduced typing and default-submit failure now passes against scripts from the exact Store ZIP in Chromium fixture mode. Native MV3 and the synchronous Window-handler case still gate closure. |
| SEC-01, High | Remote Grok JavaScript removed from generated production HTML. Extension messaging still trusts the same two HTTPS origins and the same timer command set. Live deployment verification is pending. |
| D5, Medium | Fixed in automated worker tests. Open App recognizes both `app=1` and the router’s `app=%221%22` form. Reuse is covered for rapid clicks, committed and pending URLs, additional query parameters, and fragments. Native window behavior is not tested here. |
| D3 / R-1, Medium | Open. The exact candidate reproduced one early submission from a blocked opaque frame under a simulated delayed worker reply. |
| Better Auth | Current Critical and High advisories require features absent from the verified build. Hosted configuration is not tested. No dependency versions changed. |

D2-R restores Breaklock’s own input listeners when an inherited `about:blank` or `about:srcdoc` document replaces its root. The observer watches direct document children and leaves editor content, focus, selection and site methods alone. The regression uses an already focused editor populated before a break, a new frame written after its load event, an initial empty frame written immediately after insertion, and an existing editor rewritten during the break. It checks typed text, direct text insertion, Enter, focus, submissions, unlock, and an allowlisted page. On 1.3.22 the first editor received three keydowns, changed its draft to `draftxy`, and submitted once. On 1.3.23 the blocked fixture kept `draft` and recorded zero keydowns and submissions.

**D2-R capture-order limitation.** A separate Chromium fixture registered a capturing `window` keydown handler synchronously after `document.open()` / `write()` / `close()`. During a break, typing left the draft intact, but that handler ran first and caused one disposable submission on Enter. Chrome removes the original listeners when the site opens the document. Restoration after the DOM change cannot put those listeners ahead of callbacks registered in the same task. No safe minimal fix for this ordering was verified. The native audit must include this handler case. Keep D2-R open until the release gate is resolved.

SEC-01 leaves PWA metadata and the development Grok integration in place. Both production rendering paths omit the remote script, including when `VITE_GROK_EXTENSIONS=1`. A direct test of the generated Nitro handler verified both manifest origins on the landing page, companion route, Privacy Policy, support page and install tutorial. It also checked that no document included a remote script tag when given a different forwarded host. The Privacy Policy now describes the production script setup.

## Developer verification

| Check | Result |
| --- | --- |
| Extension tests, including Chromium DOM fixtures with scripts extracted from the Store ZIP | 64 passed |
| Web and popup browser fixtures and generated production handler | 4 passed |
| TypeScript tests | 59 passed |
| Template and build-tool tests | 197 passed, 4 skipped |
| Production build, typecheck, Store ZIP integrity | Passed |
| Lint | 0 errors, 1 existing `react-hooks/exhaustive-deps` warning in `src/routes/index.tsx` |
| Native Chrome, real MV3 service worker, install and update | **NOT TESTED** |

The four skipped checks require Grok skill documents absent from this checkout. The build used no external database. Managed Chromium 156.0.8078.79 blocked the unpacked worker when the exact Store ZIP was tried. The native regression stopped at worker startup. Browser policy was left in place.

[Store ZIP](public/breaklock-1.3.23-cws.zip) · 43,423 bytes · 31 files · SHA-256 `6f84662556a705ad1c59d52ef06ebdb28c70437cdc8adaeee5670519e3abaca5`. The root MV3 manifest omits the development key. Extension, host and external messaging permissions match 1.3.22.

## D3 / R-1 evidence and risk treatment

With an active break and `localhost` on the allowlist, the fixture served a sandboxed top-level page from blocked `127.0.0.1` and allowed `localhost`, each with the same child form on a separate port. `Content-Security-Policy: sandbox allow-scripts allow-forms` and the iframe’s `referrerpolicy="no-referrer"` gave both frames `ancestorOrigins` of `["null"]` and an empty referrer. Before the simulated frame-context reply, Enter submitted once on both pages. After authorization, another Enter produced zero additional submissions on the blocked page and one on the allowed page. The local handler counted each submission without sending a request.

An opaque frame cannot distinguish these top-level pages while waiting. Blocking both would disrupt the allowlisted page. Existing preauthorization still helps frames known during focus. Native Chrome frequency and delay remain **NOT TESTED**. Keep Medium severity and the Product Owner decision open. Retest new and navigated frames with an idle service worker. A real site's submit handler can commit or clear a draft. [HTML standard for ancestor origins](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-location-ancestororigins-dev)

## Production dependencies

- **Better Auth.** The production audit reported one Critical and two Low affected packages. Better Auth’s package finding includes the individual High OAuth Proxy and device authorization advisories. Magic Link, OAuth Proxy, device authorization and the affected Drizzle adapter are absent from the checked server configuration. Both generated production hosts returned HTTP 404 for `/api/auth/get-session`. Confirm that the hosted artifact exposes the same routes and plugins. The template uses Generic OAuth and bearer, and the earlier compatible-upgrade review found a changed Generic OAuth API in 1.7.7. Preserve the current lockfile until a compatible update is warranted by exposure or approved as separate maintenance. [Magic Link](https://github.com/advisories/GHSA-965c-763c-88jm) · [OAuth Proxy](https://github.com/advisories/GHSA-r4xp-prcw-77qf) · [Device authorization](https://github.com/advisories/GHSA-q84f-53jg-9ppm) · [Drizzle adapter](https://github.com/advisories/GHSA-44jh-23m7-hpcf)
- **Store identity and hosted integration.** The confirmed Store-assigned ID is required for the production `VITE_BREAKLOCK_EXTENSION_ID`. It must contain exactly 32 letters in the lowercase `a`–`p` range. Live HTTPS script delivery, connected Start, repeated Open App and bidirectional settings sync remain **NOT TESTED** against that identity.

## Native Chrome acceptance checklist

Use an approved desktop Chrome profile that allows unpacked MV3 extensions. Confirm that the checkout matches the handoff SHA and verify the ZIP hash before extraction. In `chrome://extensions`, enable Developer mode, **Load unpacked** from the extracted directory, and confirm version 1.3.23 and service worker startup.

For automation, use an approved Chrome for Testing or Chromium binary that supports unpacked extensions. From the exact checkout, run:

```sh
npm ci
sha256sum public/breaklock-1.3.23-cws.zip
STORE_FOLDER=$(mktemp -d)
unzip -q public/breaklock-1.3.23-cws.zip -d "$STORE_FOLDER"
env -u BREAKLOCK_DOM_FIXTURE \
  BREAKLOCK_EXTENSION_DIR="$STORE_FOLDER" \
  BREAKLOCK_CHROMIUM_PATH=/path/to/approved/browser \
  npm test
```

1. Run the `document-written about:blank` regression with real MV3. Use only disposable forms. Repeat before and during a break, with an immediate write and with a rewrite of an already populated frame. Confirm focus, draft, keydown and submission counts. Test ordinary editing and Enter after unlock and on allowlisted pages. Repeat with `about:srcdoc` and protected pages. Add the synchronous Window capture handler described above and record whether it submits.
2. Repeat the opaque cross-origin case on blocked and allowlisted pages with new and navigated frames. Record any native input or submission and how long authorization takes. Keep the D3 risk decision pending.
3. Verify repeated **Open App** clicks during initial navigation, after the router emits `app=%221%22`, and with extra parameters and fragments. Confirm that existing matching windows are reused and unrelated pages stay unaffected.
4. Test install and update with disposable tabs already open. Use the same extraction directory for the old and new unpacked ZIPs if testing an update. Save work before any manual reload. Confirm acknowledgment is required once per version and does not itself reload tabs or verify reloads. Recheck modal and popover drafts, early Enter on normally loaded pages, CSP and Trusted Types, stylesheet replacement, deadline unlock, and API failure recovery.
5. Verify the generated HTML on both approved deployment origins when deployed with authorization. With the Product Owner-confirmed Store ID, verify popup and companion setup acknowledgment, Start confirmation, synchronization, and Open App end to end.

Independent verification must use the exact candidate commit. The release remains on hold for the native findings, D3 decision, production integration and explicit Product Owner approval.
