# Shutdown persistence — delivery evidence (2026-10-08)

Closes the deferred shutdown-save finding in the
[phase 4 ledger](../../docs/superpowers/ledgers/2026-08-23-phase-4-pro-tool-ux.md).

Analysis edits remain dirty until storage acknowledges them. Native writes are
serialized; closing the window waits for all dirty revisions and prevents closing
if a save fails. On macOS, the application Quit menu and Command-Q request this
window-close path. Browser `beforeunload` and `pagehide` synchronously save pending
edits. Save status retains errors across multiple analyses, and importing a
same-ID replacement cannot be overwritten by edits queued during the import.

## Native verification

Built the debug macOS app with a temporary configuration using the isolated
`com.oxtara.shutdown-qa` data directory and updater artifact generation disabled.
Production bundle configuration and the user's normal data directory were unchanged.
The bundle used the existing ad-hoc signing identity; notarization was not configured.

Opened a copy of `pre-phase-3-project.json`, changed the first item's name to
`Telematics Control Unit — Quit persistence verified`, clicked Save and pressed
Command-Q in the same automation call. Save-to-Quit took **88 ms**, below the
**700 ms** autosave delay. The app exited, and the project's on-disk JSON contained
the new name.

## Automated verification

- `npm run test:run`: **122 files / 2,180 tests passed**, including 16 shutdown,
  write-ordering, import-race and failure-state regressions.
  The same suite also passed under **Node 20.20.2**, matching CI, after correcting
  the unload-failure fixture to model `BeforeUnloadEvent`'s writable `returnValue`
  rather than Node 20's generic read-only event property.
- `npm run test:saved-views-dom`: passed, including a mounted StrictMode state
  provider saving pending edits on both browser lifecycle events.
- `npx tsc --noEmit`, `npm run lint:styles`, `npm run build`: passed. The build
  retains its existing mixed-import and chunk-size warnings.
- `cargo check --manifest-path src-tauri/Cargo.toml --all-targets`: passed.
- `cargo test --manifest-path src-tauri/Cargo.toml`: **19 passed**, with the two
  opt-in live-service tests excluded from the default offline suite.
- `cargo test --manifest-path src-tauri/Cargo.toml live_ -- --ignored --nocapture --test-threads=1`:
  **2 passed**. Actual command transports returned **5 OSV advisories** for
  `pkg:npm/lodash@4.17.20` and **10 NVD advisories** for
  `cpe:2.3:a:apache:log4j:2.14.1:*:*:*:*:*:*:*` on this date.
- Follow-up code review found no remaining issues; `git diff --check` and
  `bash -n .agents/skills/run-app/driver.sh` passed.

## Repository reconciliation

The improvement phase table now records phases 5–9 as delivered. The platform
integration phase table records all four phases as delivered. The older canvas
Add/Edit label finding was already fixed by `8aa4081`, with its existing regression
passing. The macOS app driver and skill are now tracked at `.agents/skills/run-app/`;
the skill distinguishes normal Quit from its recovery-only process kill command.

Public release signing and notarization still require the credentials documented
in [the release guide](../../docs/release.md).
