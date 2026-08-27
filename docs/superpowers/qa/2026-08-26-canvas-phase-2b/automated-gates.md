# TARA Canvas Phase 2 — Final Automated Verification

Date: 2026-08-27 (Asia/Shanghai)

Final-review base commit: `db1ccb8ace7e9ceb8f1c3b01e7412b6361f03d36`

Scope: Phase 2B final whole-branch review fix round 1, covering all five Important and both Minor findings. Native manual/accessibility and visual-comparison results are recorded in the companion evidence files.

## Final whole-branch review fix round 1

- Frame measurement now owns one stable `ResizeObserver`, calls the latest parent callback, emits only changed dimensions, equality-gates child and route state, and retains initial/observer-absent measurement. Mounted route/canvas coverage and the browser harness prove equal notifications do not create effective updates or subscription loops while real changes do.
- Search ranking now includes stable human kind terms and non-`none` validation severity while retaining label-first and empty-query order. Real tests cover `data flow`, `info`, `warning`, `error`, and the non-positive `none` case.
- The live region derives single/multi and hidden counts from authoritative deduplicated selection refs plus effective layers and collapsed groups. Tests cover elements, flows, trust boundaries, analyst groups, collapsed members/internal flows, deduplication, and visibility-only transitions.
- Canvas Mod+F still yields completely for editable targets; an owning modal/overlay stops Shell replacement without suppressing default behavior; the unblocked canvas prevents default, stops immediately, and opens local search.
- Captured pointer-up now uses the authoritative unmoved background-pan draft for inactive empty-canvas clear as well as active placement. Browser behavior covers active add, inactive clear, moved pan, and non-pan drafts.
- Minimap click, drag, and Arrow paths start history only after an effective viewport change. Focused tests cover current-viewport click, no-move drag, edge-clamped Arrow, and one-entry real drag.
- Persisted `savedViews` remains the active valid System rail; truly invalid tabs continue to sanitize.

Fresh focused verification passed 13 files and 289 tests. The expanded real-browser harness passed frame-observer stability/fallback, captured pointer behavior, saved-view lifecycle, route ownership, shortcut, and Modal interactions.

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
| focused final-review suites | passed | 13 test files; 289 tests; 0 failed; 1.50s |
| `npm run test:run` | passed | 79 test files; 1,626 tests; 0 failed; 4.30s |
| `npm run test:saved-views-dom` | passed | `Saved-view and Architecture route browser DOM interactions passed.` |
| `npm run lint:styles` | passed | `Styles OK.` |
| `npm run build` | passed | Vite 7.3.6; 4,688 modules transformed; built in 1.35s |
| `cargo test --manifest-path src-tauri/Cargo.toml` | passed | 13 Rust tests passed; 0 failed; main/doc targets contained 0 tests |
| `npm run tauri -- build --verbose` | passed after environmental retry | Release bundle produced the macOS app and arm64 DMG |
| `codesign --verify --deep --strict --verbose=2 src-tauri/target/release/bundle/macos/oxTARA.app` | passed | `valid on disk`; `satisfies its Designated Requirement` |

The frontend build emitted two existing non-blocking warnings:

- `@tauri-apps/api/core` is both dynamically and statically imported, so the dynamic import does not move it to another chunk.
- The main JavaScript chunk exceeds the 500 kB warning threshold (`index-CZFBJXNn.js`: 912.46 kB, gzip 259.81 kB).

The first package command compiled and signed the app but exited 1 when the generated `bundle_dmg.sh` failed and left its read/write interstitial mounted at `/dev/disk4`. Detaching that exact stale interstitial and rerunning the identical generated package command succeeded. The unchanged command/configuration, mounted interstitial, and successful retry identify transient macOS `create-dmg`/Finder/`hdiutil` state rather than a branch defect; no tracked packaging configuration changed. The package build used the repository's existing ad-hoc signing setup. Notarization was skipped because Apple signing credentials are not configured; this is an accepted packaging-environment limitation, not a product defect.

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
- CDHash: `c7768c22da503657969cb4c859213e568a9f4dc3`
- Full SHA-256 code-directory hash: `c7768c22da503657969cb4c859213e568a9f4dc3054b144c2ac616ed0dfc8504`
- Executable SHA-256: `c6455fc711e07c24e4e514075c47fcbc5efded3ad3835337e4edc5e01499754a`
- Executable size: 15,109,136 bytes

### Disk image

- Path: `src-tauri/target/release/bundle/dmg/oxTARA_0.1.0_aarch64.dmg`
- SHA-256: `4a66bc88ce08b49a23935b21d106fccae355bf36de43ea82a478fc3762a2279a`
- File size: 5,537,046 bytes
- Image format: UDZO, read-only zlib-compressed HFS+

## Source references reserved for visual comparison

- Selected Phase 2 design reference: `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png`
  - SHA-256: `9e1623238983c9a233dea86d28f0394bb1e31baa7fcd47a8c2c742529fbed236`
- Accepted Phase 2A evidence: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/combined-source-vs-native-1319x768.png`
  - SHA-256: `e16f273344652d67153ea3107d761152b7ad2f7532f6db0bbfda90575f564bfd`

## Integrated result

Native manual/accessibility verification, real restart persistence, the Phase 2A regression matrix, wide and exact configured 1080-min responsive inspection, and the unchanged combined visual comparison all passed. The exact rebuilt signed bundle returned three `data flow` results in diagram order and one `warning` result; proved unblocked local versus modal-owned Mod+F; announced one retained selected object as hidden while the Elements layer was off and restored its named announcement when visible; suppressed no-move/current-viewport and edge-clamped-Arrow history while a real drag produced exactly one Back/Forward step; cleared inactive selection on captured empty-canvas click; placed and undid `Steering ECU`; and retained the Saved views rail across route and real quit/relaunch round-trips. The reference project finished at Design 4, four elements, three flows, one warning, zero groups, zero locked positions, all changes saved, with `Task 8 Review` applied. See `manual-qa.md`, `evidence-manifest.md`, and the root `design-qa.md`.
