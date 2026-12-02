# Breaklock 1.3.19 release candidate

## One-time setup

The popup and connected app show the save-and-reload notice when the timer is idle after an install or update. The extension worker gates the first new session from either entry point until it receives an explicit acknowledgment for the installed version. It stores that version in local extension storage. A subsequent update requires a new acknowledgment. It leaves any running focus or break session in place and never reloads a tab automatically.

The acknowledgment records the user's confirmation. Breaklock does not technically verify that each open tab was reloaded. An older document can still have a page handler registered before Breaklock's late guard. Save work and manually reload the tabs that need protection before acknowledging.

## Frame authorization

Eligible frames request their top-level tab context during work as well as during breaks. A result belongs to its frame document. Navigation notices and back-forward cache restores trigger a fresh lookup, and a new session following the off phase starts with an empty cache. Replies from invalidated requests cannot reactivate old authorization. The frame checks the latest allow list and deadline against the top-level URL and any pending navigation it was given. The worker checks the live tab and excludes protected contexts.

This reduces the first-break gap for frames that completed authorization during work. A newly loaded frame, an immediate break, or a delayed worker can leave authorization pending while the break cover is already visible. A focused frame in that state can receive Enter, and a page handler can submit a form. Unknown context leaves normal input available because Breaklock cannot safely determine whether the tab is allowed or protected. Keyboard protection is also limited where Chrome prevents frame scripting. These limits remain open for independent native Chrome QA and explicit Product Owner approval.

The Clean Focus screen, permissions, and dependencies are unchanged.

## Independent native Chrome handoff

1. Extract `public/breaklock-1.3.19-cws.zip` and use **Load unpacked** in a disposable native Chrome profile. Leave a harmless form fixture open before a fresh install and before a separate upgrade.
2. Verify the popup and a matching connected-app build show the setup notice and cannot start a new session before acknowledgment. Save the fixture draft and manually reload it. Acknowledge, then verify Start works, the confirmation survives a browser restart, and a subsequent version update requires another confirmation. Verify upgrading with a session already in progress keeps that session running. The Store ZIP omits the dev key, so an unpacked test does not verify Store-assigned identity or production Open App integration.
3. Focus a cross-origin frame during work. Verify the work-phase lookup leaves typing and Enter available, then verify a preauthorized frame blocks Enter during the break and resumes normal input after unlock. Repeat with a new frame and an immediate break, a top-level navigation, and an allowlisted top-level page. For deterministic delay, pause the worker before returning frame context and exercise Enter against a form that counts submissions locally. Record pending and authorized behavior separately.
4. Recheck linked and nested popover drafts, both early and late Enter ordering, strict CSP and Trusted Types, stylesheet replacement, overflow, protected pages, and deadline unlock. Running the automated suite with `BREAKLOCK_DOM_FIXTURE=1` uses mocked Chrome APIs. Native unpacked verification and Product Owner release approval are still required.
