# Breaklock 1.3.22 release candidate

## Primary QA — FAIL, release on hold

Codex (GPT-6) checked out and verified the 1.3.21 baseline at `957135f77a7b15446ee1d9c3f94eb0a0e9a5a289`. Version 1.3.22 updates the Privacy Policy to describe tab address checks, local setup acknowledgment, companion messaging, and hosted scripts. It makes the template tests portable and adds a browser test for the new policy. Extension runtime code and permissions match the baseline. The manifest version advances for the new candidate.

| Check | Result |
| --- | --- |
| Extension tests, including Chromium DOM fixtures | 63 passed |
| Web and popup browser tests with mocked extension messaging | 3 passed |
| TypeScript tests | 59 passed |
| Template and build-tool tests | 196 passed, 4 skipped |
| Build, typecheck and ZIP integrity | Passed |
| Lint | 0 errors, 1 existing `react-hooks/exhaustive-deps` warning in `src/routes/index.tsx` |
| Native Chrome with the exact Store ZIP | **NOT TESTED** |

Four of the eight inherited failures now pass with isolated application environment fixtures. The other four require Grok skill documents missing from this checkout. Their assertions remain active when those documents are present. Assertions against the tracked `AGENTS.md` ran and passed.

The local production build returned HTTP 200 for all 40 measured requests across the landing page, companion, Privacy Policy and support page. The slowest warm route median was 7.5 ms. These loopback measurements cover server response only. Native extension timing and hosted performance are **NOT TESTED**. The local migration step skipped because no external database was configured.

**Store package** [breaklock-1.3.22-cws.zip](public/breaklock-1.3.22-cws.zip) · 43,315 bytes · 31 files. SHA-256 `2d4019e180082efdb033f502504c43657ab5e79895f26832c2706899ab9537ad`. The ZIP passed CRC checks, contains the root MV3 manifest without the development key, and matches the extension source and the production build copy. The development ZIP retains its development key.

## Product fixes inherited from 1.3.21

- **Allowlist.** The popup, companion, worker, and frame policy share hostname normalization. IPv4, bracketed and bare IPv6, localhost, single-label names, and Unicode domains are supported. Unicode domains are stored in their canonical ASCII form. A malformed entry stays visible with feedback and the previous allowlist remains saved until a valid edit is submitted. The original native IPv4 and protected-page regression assertions are intact. A formerly invalid test sample was replaced with a truly invalid hostname because single-label names are now valid.
- **Inherited frames.** Chrome's origin fallback extends the existing content script to dynamically created `about:blank` and `about:srcdoc` frames below eligible HTTP(S) documents. Breaklock runs its input guard only in HTTP(S) documents and those two inherited frame types. The test creates both frames after the break starts and checks input, form submissions, draft preservation, unlock, and the top-level allowlist. Manifest permission and host permission lists are unchanged. [Chrome content script matching](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#inject-in-to-related-frames)
- **Open App.** The worker serializes Open App requests and reuses the companion route on an existing Breaklock origin, with query order, unrelated parameters, and fragments handled consistently. An immediate second request also reuses a window that is still loading.

## External production dependencies

Set the build-time `VITE_BREAKLOCK_EXTENSION_ID` to the Product Owner–confirmed Store-assigned ID before final production configuration. It must contain 32 lowercase letters in the `a`–`p` range. The existing development ID is available for development and loopback previews. A public production build with a missing or malformed ID leaves the companion disconnected. The Store ZIP omits the development key.

With the confirmed identity, verify that the companion connects to the installed package, both surfaces show the setup requirement once per version, acknowledging in one surface updates the other, Start shows a countdown only after the worker confirms it, and repeated Open App actions reuse the same window. Verify timer and settings sync in both directions. Store identity and production integration approval are pending.

**High — Remote script trust on connected origins.** The production preview includes the unpinned `https://grok.com/grok-app-builder/extensions.js` script on the companion, landing page, Privacy Policy and support page. To verify exposure, inspect the built companion HTML for the script and compare the hosting origin against `externally_connectable` in the manifest. Once the website is configured with a working extension identity, a script executing in that origin can use its Chrome messaging access to read timer and allowlist data and send supported commands. The script can change independently of this release. The current script body was unavailable for review (HTTP 403). Runtime third-party behavior and the live hosting configuration are **NOT TESTED**. No data disclosure was observed. Before deploying the connected companion, confirm the hosted script configuration and resolve the trust exposure through an approved hosting change or documented security review. [Chrome external messaging](https://developer.chrome.com/docs/extensions/develop/concepts/messaging#external-webpage)

## Production dependency review

- **Zod and Seroval.** Updated Zod to 4.6.6 and constrained Seroval to 1.6.11 in the production lockfile. The inspected public route search and preview message schemas showed no direct use of the affected Zod constrained collections. Seroval is in the framework's serialization path, so its compatible update also removes the transitive advisories from the lockfile. [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) · [Seroval constructor advisory](https://github.com/advisories/GHSA-f86p-h4j2-7qgj) · [Seroval RegExp advisory](https://github.com/advisories/GHSA-9wx9-5pv9-3349)
- **Better Auth.** The scanner still reports a critical Magic Link advisory, high OAuth Proxy and device authorization advisories, and a low Drizzle adapter advisory propagated through the adapter dependencies. The affected plugins and Drizzle adapter are absent from the checked configuration. The checkout exposes no public Better Auth route. Its template uses Generic OAuth, bearer authentication, and a Postgres or Kysely path. Better Auth 1.7.7 cleared the scanner but removed the prior Generic OAuth client API and changed the callback contract, so it was incompatible with the existing template. No applicable critical advisory was identified in the checked build. Confirm the actual deployment configuration has the same route and plugin surface before deployment. Enabling an affected feature requires a compatible upgrade and auth retest. [OAuth Proxy advisory](https://github.com/advisories/GHSA-r4xp-prcw-77qf) · [Magic Link advisory](https://github.com/advisories/GHSA-965c-763c-88jm) · [Device authorization advisory](https://github.com/advisories/GHSA-q84f-53jg-9ppm) · [Drizzle advisory](https://github.com/advisories/GHSA-44jh-23m7-hpcf)

The 1.3.22 production lockfile scan returned 1 Critical and 2 Low package findings. The Better Auth package finding also lists both High advisories individually. The built `/api/auth/get-session` route returned HTTP 404. No dependency versions changed in this candidate.

## D3 / R-1 — Medium, open

**Evidence.** Chromium 156.0.8078.79 ran the content scripts extracted from the exact 1.3.21 Store ZIP with mocked extension messaging. Those two scripts are unchanged in 1.3.22. Two loopback origins served the same focused cross-origin iframe with a prefilled disposable form. A top-level `Content-Security-Policy: sandbox allow-scripts allow-forms` made the browser report `location.ancestorOrigins` as `["null"]`. The iframe used `referrerpolicy="no-referrer"` and exposed an empty `document.referrer` in both cases.

**Reproduction.** Start with an active break and an allowlist containing `localhost`. Open the same sandboxed parent under `127.0.0.1` and `localhost`, with the child served on a separate loopback port. Pause each frame-context reply after the content script reads break state. Focus the form input and press Enter before and after returning the top-level URL. Count submissions with a form handler that prevents network delivery.

| Top-level page | Submission count after Enter while pending | Total after Enter following authorization |
| --- | --- | --- |
| Blocked `127.0.0.1` | 1 | 1 |
| Allowlisted `localhost` | 1 | 2 |

An ordinary Enter key can submit a form in a newly loaded or invalidated opaque frame before Chrome supplies the top-level URL. The fixture preserved its draft and sent no request. A real site's submit handler can commit or clear a draft. The fixture controls response timing. Native Chrome frequency and duration are **NOT TESTED**.

The child sees the same information for the two pages before the reply. Blocking unknown frames immediately would also block legitimate input on allowlisted pages. Existing work-phase preauthorization helps frames known in advance. Navigation, a new frame, or a path-sensitive eligibility decision can still require a fresh response. No safe complete fix was found under the current constraints. Product Owner decision is pending after the native retest. Explicitly accept the bounded behavior or keep the release on hold pending an approved non-destructive alternative. [HTML standard for ancestor origins](https://html.spec.whatwg.org/multipage/nav-history-apis.html#dom-location-ancestororigins-dev)

## Native Chrome acceptance and release gates

Managed Chromium blocked the unpacked MV3 worker for both exact ZIPs. A request to the official Chrome for Testing distribution index returned HTTP 403. Run the following in an approved desktop Google Chrome environment that permits unpacked extensions. Save any work before manual reloads and use disposable forms only.

1. Check the ZIP SHA-256, extract it to a fresh directory, and use **Load unpacked** in `chrome://extensions` with Developer mode enabled on a disposable Chrome profile. Confirm version 1.3.22 and verify the service worker starts. Run `npm test` at the candidate commit without `BREAKLOCK_DOM_FIXTURE`, with `BREAKLOCK_EXTENSION_DIR` set to the extracted ZIP directory and `BREAKLOCK_CHROMIUM_PATH` set to an automation-capable Chromium or Chrome for Testing binary that permits unpacked extensions. Repeat a break with IPv4, IPv6, localhost, single-label and Unicode allowlist entries. Check invalid entry feedback, repeated cycles, site overflow preservation, and protected pages.
2. During a break, create an `about:blank` frame and a `srcdoc` frame with disposable forms. Focus already-inserted input, press Enter and type, and verify no submission or draft change. Repeat after unlock and under an allowlisted top-level page.
3. Test a real install and update with already-open disposable tabs, before and after manually reloading them. Check version-specific acknowledgment, Start gating, draft preservation in linked and nested popovers and modal forms, mouse and touch light-dismiss, early Enter, CSP and Trusted Types, stylesheet replacement, deadline unlock, and API failure recovery. Confirm there is no automatic reload. Acknowledgment records the user's confirmation and cannot verify reloads.
4. Repeat the opaque-frame case during a break with blocked and allowlisted parents, including new frames and a cold service worker. Record whether any native submissions occur and the conditions under which they occur.
5. Verify repeated Open App clicks during navigation and after query or fragment changes. Complete the production Start, Open App and synchronization checks with the confirmed Store-assigned ID.

The release remains on hold. Native results, the D3 / R-1 Product Owner decision, focused independent audits of the exact commit, and explicit release approval are pending. No independent audit has been initiated.
