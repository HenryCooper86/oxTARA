# TARA Canvas Phase 2 — Final Automated Verification

Date: 2026-08-27 (Asia/Shanghai)

Final-review base commit: `db1ccb8ace7e9ceb8f1c3b01e7412b6361f03d36`

Frame-owner correction base commit: `6eed251fd7bc90b7d3ab280c30c5c7ea52db5a20`

Scope: Phase 2B final whole-branch review fix round 1, covering all five Important and both Minor findings plus the scoped initial-frame ownership correction. Native manual/accessibility and visual-comparison results are recorded in the companion evidence files.

## Final whole-branch review fix round 1

- Frame measurement now owns one stable `ResizeObserver`, calls the latest parent callback, emits only changed dimensions, equality-gates child and route state, retains initial/observer-absent measurement, and replays the recorded positive size after callback ownership changes. Mounted route/canvas coverage proves the committed owner receives the initial frame without observer churn while equal notifications remain gated and real changes propagate.
- Search ranking now includes stable human kind terms and non-`none` validation severity while retaining label-first and empty-query order. Real tests cover `data flow`, `info`, `warning`, `error`, and the non-positive `none` case.
- The live region derives single/multi and hidden counts from authoritative deduplicated selection refs plus effective layers and collapsed groups. Tests cover elements, flows, trust boundaries, analyst groups, collapsed members/internal flows, deduplication, and visibility-only transitions.
- Canvas Mod+F still yields completely for editable targets; an owning modal/overlay stops Shell replacement without suppressing default behavior; the unblocked canvas prevents default, stops immediately, and opens local search.
- Captured pointer-up now uses the authoritative unmoved background-pan draft for inactive empty-canvas clear as well as active placement. Browser behavior covers active add, inactive clear, moved pan, and non-pan drafts.
- Minimap click, drag, and Arrow paths start history only after an effective viewport change. Focused tests cover current-viewport click, no-move drag, edge-clamped Arrow, and one-entry real drag.
- Persisted `savedViews` remains the active valid System rail; truly invalid tabs continue to sanitize.

Fresh focused verification passed 13 files and 289 tests in 1.67s. The expanded real-browser harness passed the actual mounted-route initial deferred Fit, frame-observer stability/fallback, captured pointer behavior, saved-view lifecycle, route ownership, shortcut, and Modal interactions.

### Initial committed-frame ownership correction

- RED: `npm run test:saved-views-dom` exited 1 because a real mounted route's passive `fit-model` action remained deferred after the canvas recorded its first 640 x 360 frame; `initialDeferredFitApplied` was `false` before any observer emit or manually invoked callback. The same output retained one observer subscription, gated equal 640 x 360 notifications, and propagated a real 648 x 360 change, isolating callback ownership as the break.
- Root cause: the child canvas layout effect recorded and published 640 x 360 before the parent route layout effect committed that callback owner. The route correctly rejected it, ownership advanced, and the observer's identical delivery was correctly suppressed against the child's recorded size, leaving the committed owner with a zero frame.
- Fix: when the parent callback identity changes, a passive effect replays only the latest finite positive recorded size. It does not resubscribe the observer or change the child equality gate; the route's mounted/project/owner/token guards and parent equality retention remain authoritative.
- GREEN: correction-focused ownership/navigation suites passed 3 files and 184 tests; the real browser harness passed with initial deferred Fit completing before any observer delta or callback injection.

## Review-fix round 1 — click-to-place native pointer closure

- RED: focused `ArchitectureCanvas.test.tsx` ran 102 tests with 1 failure and 101 passes because the newly required `canvasActivatedPlacementRequest` did not exist.
- Root cause: the canvas captured an empty-background pointer as a pan draft, which retargeted pointer-up to the root. The route had HTML5 drop and double-click add paths, but no native single-click completion for an active Add-rail stencil.
- Fix: parent state now identifies active placement; only an active, unmoved background pan draft maps its pointer-up coordinate to the existing typed `add-at` request. Inactive clicks, moved pans, and non-pan drafts remain on their existing paths.
- GREEN: focused `ArchitectureCanvas.test.tsx` passed 102/102. The rebuilt signed native app then proved `Steering ECU` placement from Design 4 to 5, selected inspector/status, and Undo to 4.

## Ledgered minor closures

### Task 1 — invalid viewport dimensions

- Added direct, table-driven coverage for negative and non-finite canvas origins and dimensions in `src/lib/canvas-viewport.test.ts`.
- Focused verification: `npm run test:run -- src/lib/canvas-viewport.test.ts`
- Result: passed, 1 test file and 40 tests.

### Task 6 — browser harness portability, timeout, and modal focus restoration

- Expanded Chrome discovery across macOS, Linux, and Windows paths using executable-access checks.
- Added a configurable 30-second browser-process timeout with `SIGTERM` and delayed `SIGKILL` fallback plus timer cleanup and captured stderr.
- Added a real shared `Modal` DOM harness in React `StrictMode` covering close button, Escape, backdrop, parent-controlled closure, and `restoreFocusOnClose={false}`.
- Normal verification: `npm run test:saved-views-dom`
- Result: passed with `Saved-view and Architecture route browser DOM interactions passed.`
- Forced-timeout verification: `TARA_BROWSER_TIMEOUT_MS=1 npm run test:saved-views-dom`
- Result: expected exit 1 with `Chrome timed out after 1ms`; the temporary `.tara-saved-view-dom-*` directory was removed.

### Task 7 — StrictMode atomic owner initialization

- Wrapped the mounted `ArchitectureRoute` browser harness in React `StrictMode`.
- Initialized callback ownership and the first owner atomically from one lazy state value, and retained atomic owner replacement.
- Focused verification: deferred-frame tests plus `Architecture.test.tsx`
- Result: passed, 74 tests.

### Inherited Phase 2A — unpositioned-boundary Add label

- Added a route-level regression for a legacy derived trust boundary containing unpositioned elements.
- RED evidence: the new test failed because the route displayed `Edit trust boundary` and emitted `geometry updated` where `Add trust boundary` was required.
- Root cause: route-local `positionsOf` used `initialPosition(index)` while command comparison used the shared `positionsFor`, producing different derived rectangles.
- Fix: route `positionsOf` now delegates to shared `positionsFor`.
- GREEN verification: `Architecture.test.tsx` passed all 69 tests.

## Complete JavaScript, style, build, Rust, package, and signature gates

All gates below ran after the final code/style change.

| Gate | Result | Exact count or output |
| --- | --- | --- |
| focused final-review suites | passed | 13 test files; 289 tests; 0 failed; 1.67s |
| `npm run test:run` | passed | 79 test files; 1,626 tests; 0 failed; 4.36s |
| `npm run test:saved-views-dom` | passed | `Saved-view and Architecture route browser DOM interactions passed.` |
| `npm run lint:styles` | passed | `Styles OK.` |
| `npm run build` | passed | Vite 7.3.6; 4,688 modules transformed; built in 1.42s |
| `cargo test --manifest-path src-tauri/Cargo.toml` | passed | 13 Rust tests passed; 0 failed; main/doc targets contained 0 tests |
| `npm run tauri -- build` | passed first attempt | Release bundle produced the macOS app and arm64 DMG |
| `codesign --verify --deep --strict --verbose=2 src-tauri/target/release/bundle/macos/oxTARA.app` | passed | `valid on disk`; `satisfies its Designated Requirement` |

The frontend build emitted two existing non-blocking warnings:

- `@tauri-apps/api/core` is both dynamically and statically imported, so the dynamic import does not move it to another chunk.
- The main JavaScript chunk exceeds the 500 kB warning threshold (`index-BWE8xkGT.js`: 912.59 kB, gzip 259.85 kB).

Package preflight found no stale mounted image and no running rebuilt bundle. The unchanged package command completed on its first attempt, so no corrective action or packaging-configuration change was needed. The package build used the repository's existing ad-hoc signing setup. Notarization was skipped because Apple signing credentials are not configured; this is an accepted packaging-environment limitation, not a product defect.

## Native artifacts

### macOS application

- Path: `src-tauri/target/release/bundle/macos/oxTARA.app`
- Bundle identifier: `com.oxtara.taraagent`
- Display/name: `oxTARA`
- Bundle version: `0.1.0`
- Executable: `tara-agent`
- Architecture: arm64
- Minimum macOS: 10.13
- High-resolution capable: true
- Signature: ad hoc with hardened runtime
- CDHash: `14c8b1796cda6a5f25413b442e493c0e47b91a9a`
- Full SHA-256 code-directory hash: `14c8b1796cda6a5f25413b442e493c0e47b91a9ace5ab74efba87bcd792fb020`
- Executable SHA-256: `11e63882e7a530040d1e8c60360e5d42bff777d308c5e02b3cff2ddac2b9e9c0`
- Executable size: 15,109,136 bytes

### Disk image

- Path: `src-tauri/target/release/bundle/dmg/oxTARA_0.1.0_aarch64.dmg`
- SHA-256: `88df204447fbe257f7705a6b794f390cbb60edf1af1161ac61648ecafeaa3551`
- File size: 5,537,027 bytes
- Image format: UDZO, read-only zlib-compressed HFS+

## Source references reserved for visual comparison

- Selected Phase 2 design reference: `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png`
  - SHA-256: `9e1623238983c9a233dea86d28f0394bb1e31baa7fcd47a8c2c742529fbed236`
- Accepted Phase 2A evidence: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/combined-source-vs-native-1319x768.png`
  - SHA-256: `e16f273344652d67153ea3107d761152b7ad2f7532f6db0bbfda90575f564bfd`

## Integrated result

Native manual/accessibility verification, real restart persistence, the Phase 2A regression matrix, wide and exact configured 1080-min responsive inspection, and the unchanged combined visual comparison all passed. From a cold exact-bundle relaunch and before any resize, route-owned Fit changed zoom from 100% to 70%, widened the minimap viewport from 95 to 136, and enabled Back; Mod+F then found, selected, and framed `Central gateway`. The exact rebuilt signed bundle also returned three `data flow` results in diagram order and one `warning` result; proved unblocked local versus modal-owned Mod+F; announced one retained selected object as hidden while the Elements layer was off and restored its named announcement when visible; suppressed no-move/current-viewport and edge-clamped-Arrow history while a real drag produced exactly one Back/Forward step; cleared inactive selection on captured empty-canvas click; placed and undid `Steering ECU`; and retained the Saved views rail across route and real quit/relaunch round-trips. The reference project finished at Design 4, four elements, three flows, one warning, zero groups, zero locked positions, all changes saved, with `Task 8 Review` applied. See `manual-qa.md`, `evidence-manifest.md`, and the root `design-qa.md`.
