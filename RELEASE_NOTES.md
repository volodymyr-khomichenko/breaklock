# Breaklock 1.3.17 release candidate

Breaklock blocks input during a break without closing, hiding, or reopening website dialogs and popovers. The cover belongs to the extension and sits inside the active website modal or light-dismiss popover when Chromium makes that relationship available. Breaklock leaves website form values, focus, fullscreen state, and overflow styles in place. The Clean Focus interface, Manifest V3 permissions, and dependencies are unchanged.

Keyboard and pointer guards run in accessible frames while their top-level tab is locked. The existing top-level allow list and protected Chrome pages still apply. Guards stop blocking at the locally known deadline. Chrome API failures from the badge and notification paths do not prevent the transition.

## Verification

- Run `npm ci`, `npx playwright install chromium`, and `npm test` to exercise the unpacked extension and its actual service worker in a Chromium profile that permits unpacked extensions. Set `BREAKLOCK_CHROMIUM_PATH` to use an existing compatible Chromium executable.
- Managed Chromium in the development environment blocked the unpacked-extension fixture. The opt-in `BREAKLOCK_DOM_FIXTURE=1` mode exercises the same content script in Chromium with mocked extension APIs. Worker unit tests separately cover frame injection, fallback, protected and allowed tabs, and API failure recovery.
- The inherited Grok script suite had eight failures on both 1.3.16 and 1.3.17. These tests expect Grok-specific branding and auth fixture files absent from the Git checkout. The production build, typecheck, and committed ZIP validation are separate checks.

## Remaining limits and QA handoff

- An already-focused frame that Chrome refuses to script may keep receiving keyboard input. The top-level cover still blocks ordinary pointer interaction where it can receive hit tests. Newly created or navigated frames may wait for the next injection pass.
- Chromium can light-dismiss separately mounted popovers if it cannot expose their stack order to Breaklock. The cover preserves native hit targets in the ambiguous case. Browser-owned UI, inaccessible shadow trees, and specialized fullscreen surfaces may also limit coverage. Website-initiated state changes remain under the website's control.
- In an independent native Chrome profile, load `public/breaklock-1.3.17-cws.zip` after extracting it. Verify nested dialog and popover drafts with reset handlers, focused same-origin and cross-site iframes, scroll and overflow across repeated breaks, strict CSP and Trusted Types, and deadline unlock. Check allowed sites and protected Chrome pages in the same session.
- Independent native Chrome verification and explicit Product Owner acceptance of the remaining limits are required before release.
