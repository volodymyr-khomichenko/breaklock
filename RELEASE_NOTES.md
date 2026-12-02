# Breaklock 1.3.20 release candidate

## Changes

- A frame can use Chromium's outermost document origin to apply the current break and allow-list policy before the worker replies. For an identifiable blocked HTTP(S) top-level page, normal keyboard input stays blocked during that wait. The guard leaves drafts, focus, and website form handlers in place. The worker still checks the live tab. Known pending navigations, allowlisted sites, protected URLs, and unlock deadlines retain their exemptions.
- The companion starts its countdown from confirmed extension state. It stays idle while Start is pending or the worker rejects the request. Losing a connection no longer starts a local timer. The disconnected landing-page demo still runs locally and identifies that website blocking is inactive.
- The popup and connected companion now explain when manual reload is required and that Breaklock cannot verify which tabs were reloaded. The installed-version acknowledgment remains required before the first new session. Breaklock never reloads tabs automatically.

## Remaining limits

The origin-based guard needs the active break state from Chrome storage and an unambiguous browser-provided top-level origin. If Chrome withholds the origin, blocks scripting, or only exposes an origin for a path-sensitive page such as the legacy Chrome Web Store, the worker must settle eligibility. In those cases input can still reach a focused frame while eligibility is unknown. A pre-install or pre-update document can also retain earlier page handlers until the user manually reloads it. The automated browser runs exercise mocked Chrome APIs and do not establish native MV3 behavior.

## Independent native Chrome acceptance

1. Extract `public/breaklock-1.3.20-cws.zip` and use **Load unpacked** in a disposable native Chrome profile. Test both a fresh install and an unpacked update. Keep a harmless fixture tab open across each. Verify the setup copy in the popup and a connected companion with a matching extension identity. Save the fixture draft, reload the tab manually, acknowledge, and click Start separately. Check that acknowledgment persists for this version and that nothing reloads automatically. The Store ZIP omits the development key, so the Store-assigned ID and production Open App still need separate verification.
2. Focus a form in a cross-origin iframe beneath a blocked top-level page. Use a disposable form that counts submissions locally. Pause the worker before it replies with frame context. Press Enter and verify the counter and draft are unchanged, then resume the worker and repeat. Repeat with a newly loaded frame during a break and an allowlisted top-level page. Verify ordinary input works on the allowlisted page and after unlock. Record any case where Chrome masks the top-level origin or restricts frame scripting.
3. In the connected companion, cover an initial delayed connection, a delayed Start reply, a rejected Start, and a dropped connection. Verify the app stays idle until the worker confirms an active session. Verify a successful reply starts the countdown and the public demo still works without an extension.
4. Recheck linked and nested popover drafts, strict CSP and Trusted Types, site-owned overflow, protected pages, and deadline unlock. Run the web regressions after the production build with `node --test scripts/web-release.test.mjs`. Run the extension suite with `npm test` in a Chromium profile that permits unpacked extensions. `BREAKLOCK_CHROMIUM_PATH` selects a compatible browser in either suite.

Keep the release on hold until a separate QA audit and explicit Product Owner approval.
