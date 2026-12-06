# Breaklock 1.3.24 release candidate

**Shared GPT QA Lead handoff · 6 December 2026 · Codex (GPT-6).** This candidate starts from the audited 1.3.23 commit `d5c478c604f36454a4b26928fbda20f1da4c0cd4` on `release/1.3.24-final`. The release remains on hold.

## Changes and package

- **UI-01.** The initial acknowledgment state uses tighter spacing and a smaller countdown. Its text, settings and controls stay visible at the default fixture dimensions. The acknowledgment button keeps a 44 px minimum height and can grow with wrapped text. No content is removed and the confirmation logic is unchanged.
- **Editor regressions.** Disposable loopback fixtures pin TinyMCE 8.11.1 and CKEditor 4.22.1 in a separate test install. They cover ordinary typing, default Enter, formatting, a shortcut registered on the editor content window at initialization, a save shortcut registered through the editor API, background autosave, unlock, and allowlisted editing. The cold-worker cases explicitly require a real MV3 service worker. These libraries and tests are excluded from the production build and Store ZIP.
- **Package isolation.** The Store ZIP is handed to QA outside the website's `public/` directory. This branch restores the website download inventory from GitHub `main` at `d11101437c0e1d267ee4746fc4cea8baa63c3aea`, and the download label matches those bytes. Both the held 1.3.23 and 1.3.24 packages are excluded from the generated website. The live download inventory remains unverified. The branch-specific Vercel opt-out disables Git deployments for this release branch.

The Store ZIP is `breaklock-1.3.24-cws.zip`, **43,600 bytes**, **31 files**, SHA-256 `c43e6c00e9ab6c8faa54e56e127193c526f00a9b93424336ff20069a8979367b`. Compared with the exact 1.3.23 Store package, the only changed entries are `popup.css` and the manifest version. Permissions, external messaging trust, enforcement code, timer behavior and package inventory compare equal. The Store manifest omits the development key.

## Known limitations

The Product Owner approved the following as **Low / P3 residual risks** for this self-discipline tool. The browser behavior remains reproducible in the specialized conditions below. These are accepted limitations, not engineering fixes or release approval.

| ID | Specialized conditions and effects |
| --- | --- |
| **D2-R** | A site rewrites an inherited frame with `document.open()`, `document.write()`, and `document.close()`, then registers a capturing Window keyboard listener in the same task. Chrome clears the existing listeners at open. The site can register ahead of Breaklock's restored listener and act on a later key during the break. In the prior synthetic diagnostic, Enter submitted in 25/25 designated trials and a site handler modified the draft in 10/10 designated trials. The prior isolated developer probes also reproduced one submission in each of four rewrite timings. Ordinary typing and default Enter were blocked in the matching control. This pattern was not observed in the tested editors or their ordinary initialization-callback shortcuts. |
| **D3 / R-1** | A CSP-sandboxed opaque top-level page contains a new or navigated cross-origin frame, and the child receives a key before the worker can return the top-level eligibility. An early key can reach the child and Enter can submit an existing form. The 1.3.23 diagnostic reported an approximately 18–70 ms early window in its setup. In the paired local reproduction, the blocked page submitted once while pending and zero additional times after authorization. An allowlisted page legitimately accepted both keys. A cold worker alone did not cause leakage in the ordinary editor runs. |
| **D2-b — Low / P3, Product Owner accepted** | A page creates and focuses a `blob:` document in an iframe outside Breaklock's supported frame policy. In the 1.3.23 native Chrome diagnostic (native-F D2-3), input reached the editor during an active break, modified the draft, and triggered one form submission. None of the real editors in the practical impact assessment created a `blob:` editor iframe. The residual risk remains accepted, and the behavior remains unresolved. |

The supplied **Final Practical Impact Assessment** used native Google Chrome on exact 1.3.23 with TinyMCE **8.11.1**, CKEditor **4.22.1**, and Quill **2.0.3**. It reported:

- **55 real-editor break runs** with no unintended submissions or draft modifications.
- **45/45 ordinary-usage runs** preserved drafts after unlock.
- **15/15 cold-worker editor scenarios** successfully blocked interaction.
- **10/10 editor integration-shortcut scenarios** successfully blocked interaction.

These are supplied 1.3.23 results from disposable local editors. Real-world prevalence of the specialized browser architectures remains **unverified**. The source evidence is preserved in the audited baseline notes, the supplied report `IMPACT-1.3.23.docx` (SHA-256 `716ec7370c2d3b2ccc31841e9bdd6bba3bc36ee55360fa27580ac700e546bbd3`) and `evidence-impact-1.3.23.zip` (SHA-256 `fe8f0f0ce53f8cc0acde906fb6680a1269fb21e2fed9094f12c539a239b24669`). The report cites the original diagnostic IDs S7/S8, R-1 and D2-3. [Audited baseline release notes](https://github.com/volodymyr-khomichenko/breaklock/blob/d5c478c604f36454a4b26928fbda20f1da4c0cd4/RELEASE_NOTES.md)

## Developer verification

| Check | Result |
| --- | --- |
| Extension tests with exact ZIP content in Chromium fixture mode | 66 passed, 2 real MV3 cold-worker cases skipped |
| Website, popup, generated HTML and public asset inventory | 6 passed |
| TypeScript tests | 59 passed |
| Template and build-tool tests | 197 passed, 4 skipped for unavailable Grok skill files |
| Build, typecheck, manifest, Store ZIP and baseline comparison | Passed |
| Lint | Zero errors, one existing React Hook dependency warning |
| Real native Chrome, cold MV3 worker, native popup sizing and browser zoom | **NOT TESTED** |

The local 320 × 600 Chromium fixture changed from 707 px document height with 107 px overflow to a 600 px document with no overflow at default scale. At 200% CSS zoom, vertical scrolling remained available and the acknowledgment control could be focused and activated using Enter. This is a layout and keyboard fixture. Native browser zoom is still a separate acceptance check.

The generated website contained no unpinned remote Grok JavaScript on both expected companion origins even with `VITE_GROK_EXTENSIONS=1`. The local build passed the public ZIP inventory checks. The production npm audit reported the existing Better Auth package and adapter advisories. The affected features were absent from the tested application and the generated auth endpoint returned 404. The editor fixture audit flagged one Moderate advisory in the deliberately pinned CKEditor 4 test version. It remains isolated from production and is served only on loopback for disposable tests.

## Reproduction commands

Use the exact handed-off Store ZIP and verify the checksum before extracting it. Set `BREAKLOCK_CHROMIUM_PATH` to an approved Chromium binary. Set `QA_DIR` to a writable path outside `public/` if capturing screenshots or preparing a private repack.

```sh
npm ci
npm ci --prefix tests/editor-fixture --ignore-scripts
VITE_GROK_EXTENSIONS=1 npm run build
npm run typecheck
npm run lint

STORE_DIR=$(mktemp -d)
unzip -q /path/to/breaklock-1.3.24-cws.zip -d "$STORE_DIR"
export BREAKLOCK_CHROMIUM_PATH=/path/to/approved/chromium
export BREAKLOCK_EXTENSION_DIR="$STORE_DIR"
export BREAKLOCK_REAL_EDITORS=1
BREAKLOCK_DOM_FIXTURE=1 node --test --test-isolation=none extension/*.test.mjs
VITE_GROK_EXTENSIONS=1 BREAKLOCK_UI_CAPTURE_DIR="$QA_DIR" \
  node --test --test-isolation=none scripts/web-release.test.mjs
node --test --test-isolation=none $(rg --files src -g '*.test.ts')
node --test --test-isolation=none $(rg --files scripts -g '*.test.mjs' | rg -v 'scripts/web-release.test.mjs')
```

Packaging defaults to the ignored `artifacts/` directory. For another private output directory use `BREAKLOCK_PACKAGE_DIR="$QA_DIR" npm run pack:extension`. Leave the handed-off ZIP intact for audit. The npm audit command is `npm audit --omit=dev`.

## Remaining release gates

1. Independent QA of the exact 1.3.24 commit and Store ZIP. On an approved Chrome for Testing or Chromium environment allowing unpacked MV3, run `env -u BREAKLOCK_DOM_FIXTURE npm test` with the above editor and browser variables. Confirm both cold-worker cases, real install/update, one-time acknowledgment in a native popup, all controls at default and increased browser zoom, and manual reload behavior. The managed browser attempt here stopped before the extension worker loaded.
2. **D4.** Confirm the Product Owner-approved Chrome Web Store ID, production companion pairing and end-to-end Start, sync and Open App. The development identity is not the Store identity.
3. **SEC-01 live and public downloads.** Verify the actual production deployment's script removal and approved downloads on both origins. The separate hotfix was left unchanged. Managed HTTPS access to the live origins was denied, so the live exclusion of held ZIPs remains unverified.
4. Explicit Product Owner release authorization after independent QA and verified production gates.
