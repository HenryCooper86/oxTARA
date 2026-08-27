# TARA Canvas Phase 2 — Final Automated Verification

Date: 2026-08-27 (Asia/Shanghai)

Base commit: `fb49060922d1aa83fcce0ccc8355069aabb8fa8b`

Scope: Phase 2B Task 8 integrated verification plus failure-driven closure of the four ledgered minors. Native manual/accessibility and visual-comparison results are recorded in the companion evidence files.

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
| `npm run test:run` | passed | 79 test files; 1,611 tests; 0 failed; 4.67s |
| `npm run test:saved-views-dom` | passed | `Saved-view and Architecture route browser DOM interactions passed.` |
| `npm run lint:styles` | passed | `Styles OK.` |
| `npm run build` | passed | Vite 7.3.6; 4,688 modules transformed; built in 1.35s |
| `cargo test --manifest-path src-tauri/Cargo.toml` | passed | 13 Rust tests passed; 0 failed; main/doc targets contained 0 tests |
| `npm run tauri -- build` | passed | Release bundle produced the macOS app and arm64 DMG |
| `codesign --verify --deep --strict --verbose=2 src-tauri/target/release/bundle/macos/oxTARA.app` | passed | `valid on disk`; `satisfies its Designated Requirement` |

The frontend build emitted two existing non-blocking warnings:

- `@tauri-apps/api/core` is both dynamically and statically imported, so the dynamic import does not move it to another chunk.
- The main JavaScript chunk exceeds the 500 kB warning threshold (`index-CFAnXPR8.js`: 910.69 kB, gzip 259.29 kB).

The package build used the repository's existing ad-hoc signing setup. Notarization was skipped because Apple signing credentials are not configured; this is an accepted packaging-environment limitation, not a product defect.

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
- CDHash: `b0f7628e8e18cd96bfb85c870267aef5b2a76cfe`
- Full SHA-256 code-directory hash: `b0f7628e8e18cd96bfb85c870267aef5b2a76cfe25a5fb89d43bd63968d39192`
- Executable SHA-256: `c1815f4f255365adf49ef8105251fcc76f8b47e9f95e2f171cc045823f1f9545`
- Executable size: 15,109,136 bytes

### Disk image

- Path: `src-tauri/target/release/bundle/dmg/oxTARA_0.1.0_aarch64.dmg`
- SHA-256: `5a7abbf2b6c7f260097228589b053f1c8c5dae4747cb7650cd1202981ab8814c`
- File size: 5,536,742 bytes
- Image format: UDZO, read-only zlib-compressed HFS+

## Source references reserved for visual comparison

- Selected Phase 2 design reference: `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png`
  - SHA-256: `9e1623238983c9a233dea86d28f0394bb1e31baa7fcd47a8c2c742529fbed236`
- Accepted Phase 2A evidence: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/combined-source-vs-native-1319x768.png`
  - SHA-256: `e16f273344652d67153ea3107d761152b7ad2f7532f6db0bbfda90575f564bfd`

## Integrated result

Native manual/accessibility verification, real restart persistence, the Phase 2A regression matrix, wide and exact configured 1080-min responsive inspection, and the combined visual comparison all passed. After the final package rebuild, the exact app bundle was relaunched, the reference project reopened, and the accessibility tree reconfirmed Design 4, four elements, three flows, one warning, zero groups, zero locked positions, all changes saved, and persisted saved view `Task 8 Review`. See `manual-qa.md`, `evidence-manifest.md`, and the root `design-qa.md`.
