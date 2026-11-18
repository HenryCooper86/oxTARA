# Desktop persistence validation

The desktop smoke suite runs the real React provider, Tauri IPC, and native filesystem commands in an instrumented executable on macOS and Windows. It uses a separate application identity and a runner-created temporary directory. It never attaches to the installed oxTARA application.

## Build and run

```sh
npm ci
npm run tauri -- build --debug --features desktop-tests --config src-tauri/tauri.desktop-tests.conf.json --no-bundle
npm run test:desktop
```

Run this only in an authorized desktop test environment. The CI matrix in `ci-jobs.yml` runs the same commands on macOS and Windows. The runner launches and terminates the test executable, creates its own storage, and writes `artifacts/desktop-tests/results.json` plus process logs. It removes synthetic storage after the process exits. It preserves storage if process termination fails.

## Coverage and limits

The scenarios cover creating a populated training assessment, editing, saving, closing and reopening; JSON export/import and Word file creation; application-level cancellation and replacement decisions; a real filesystem write obstruction and retry; recoverable Trash and post-restore editing; a fresh process reopening persisted work; and corruption of a primary file with recovery from its valid backup. The native close scenario changes a feasibility factor while another remains unrated, checks that the edit is still pending on disk, and sends a window-close request. A fresh process resumes the assessment through Home and checks the value and keyboard focus.

Native storage is not mocked. File selection is injected at the existing import/export boundary: these scenarios test the application decisions and actual file I/O, **not native picker interaction**. The Word check verifies a nonempty ZIP-format output, not visual report fidelity.

This is an instrumented debug executable with bundled frontend assets. It does not establish release-installer correctness, code-signing/notarization, OS shutdown, crash or power-loss recovery, multiple-process coordination, native dialog cancellation, or accessibility with a real screen reader. Those remain acceptance checks.

## Isolation

- Normal builds omit the embedded driver, native test command, data-root override, and frontend test bridge. CI inspects the production JavaScript output for the bridge markers.
- The explicit `desktop-tests` Cargo feature requires `com.oxtara.taraagent.desktop-tests`, an absolute temporary root whose name starts with `oxtara-desktop-tests-`, and the exact marker `.oxtara-test-root`. Startup rejects missing, incorrectly named, or symlinked roots/markers before starting the driver; storage access rechecks the marker.
- The embedded HTTP driver listens on loopback. The runner chooses a fresh port and verifies the native identity and canonical data directory before touching project files.
- Test builds disable OS credential storage. This suite runs offline and is not provider authentication or keychain integration evidence.
- The runner uses only Node built-ins. The optional Rust driver is pinned; no browser-automation npm dependencies are added.

## Evidence status

On 2026-11-18 all seven native scenarios passed locally on macOS 27.2.1 (arm64) using the instrumented build. The first native close test exposed a missing main-window permission. The save completed, but the WebView could not finish closing the window. The test build now inherits the production main-window permissions. After the fix, a failed write kept the window open, a successful pending edit reached disk before process exit, and Home reopened the correct path with focus on its remaining unrated factor. The test sends the native close request through the desktop driver. Menu interaction, Windows, and release-installer behavior still require separate verification.

The local frontend regression suite and native unit tests are distinct from desktop runtime acceptance. At implementation time, GitHub Actions could not start jobs because of an account billing/spending-limit restriction. The account owner intends to restore Actions. Hosted macOS and Windows runs remain outstanding.

Local implementation checks: 149 frontend test files / 2,583 tests, five dependency-free client tests, the existing isolated browser DOM harness, normal production build/typecheck, isolated native executable build, and 57 feature-enabled native tests passed (two existing live-service tests ignored). Production bundle inspection found no test bridge. ESLint reported zero errors and 178 existing warnings; the npm high-severity audit gate passed with nine existing moderate development-tool advisories. Independent review found Windows verbatim-path concatenation in the test bridge; a failing regression reproduced it, native path joining fixed it, and the frontend suite passed again. The final fix was not independently re-reviewed.

For release acceptance, record the commit, OS version, installer and signature, tester, and observations for: install/launch, create/edit/save/restart, real import/export dialogs including cancel, recovery/error messaging, close during pending save, keyboard-only operation, enlarged text, and VoiceOver/NVDA. Store findings without real project or credential content.
