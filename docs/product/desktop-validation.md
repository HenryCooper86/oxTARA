# Desktop persistence validation

The desktop smoke suite runs the real React provider, Tauri IPC, and native filesystem commands in an instrumented executable on macOS and Windows. It uses a separate application identity and a runner-created temporary directory. It never attaches to the installed oxTARA application.

## Build and run

```sh
npm ci
npm run tauri -- build --debug --features desktop-tests --config src-tauri/tauri.desktop-tests.conf.json --no-bundle
npm run test:desktop
```

Run this only in an authorized desktop test environment. The CI matrix in `ci-jobs.yml` runs the same commands on macOS and Windows. The runner launches and terminates the test executable, creates its own storage, and writes `artifacts/desktop-tests/results.json` plus process logs. It removes synthetic storage after the process exits. It preserves storage if process termination fails.

For the operator-assisted review handoff on macOS, build the isolated application bundle and run the suite with the picker check enabled.

```sh
npm run tauri -- build --debug --features desktop-tests --config src-tauri/tauri.desktop-tests.conf.json --bundles app
npm run test:desktop -- --review-picker
```

The runner prints the path to a synthetic `review-response.json`. In the Open dialog, press Command-Shift-G, enter that path, then choose Open. The suite checks the selected decisions and source ratings after restarting. The default suite runs unattended.

For the filtered risk register export, run `npm run test:desktop -- --register-picker` with the same bundle. Cancel the first Save dialog. On retry, keep the suggested filename and save in the temporary folder printed by the runner. The check reads the CSV from disk and verifies the selected row, search text, keyboard focus, and assessment contents.

## Coverage and limits

The scenarios cover creating a populated training assessment, editing, saving, closing and reopening; JSON export/import and Word file creation; application-level cancellation and replacement decisions; a real filesystem write obstruction and retry; recoverable Trash and post-restore editing; a fresh process reopening persisted work; and corruption of a primary file with recovery from its valid backup. The native close scenario changes a feasibility factor while another remains unrated, checks that the edit is still pending on disk, and sends a window-close request. A fresh process resumes the assessment through Home and checks the value and keyboard focus.

The working-copy exchange check removes a cited damage scenario from a synthetic package, imports the package, and restarts the desktop application. It checks the stored and reopened event against the original event, including the missing evidence ID.

The save and reopen check reads the native backup after saving an unchanged assessment. It verifies the previous description is still recoverable and exercises Undo and Redo across repeated opens of the same project. Closing the project ends that edit history.

The Home recovery check also opens a portfolio containing a newer-format assessment with an older, readable backup. It checks the update instruction in **Storage details** and compares both files byte for byte after attempts to save and move the assessment to Trash. It then removes the synthetic primary and uses **Retry loading analyses** to recover the backup-only assessment.

All scenarios use native storage. The unattended project import and export checks inject file selection at the existing import/export boundary. The optional review handoff uses the operating system’s Open dialog and reads the selected file through Tauri. The Word check verifies a nonempty ZIP-format output, not visual report fidelity.

This is an instrumented debug executable with bundled frontend assets. It does not establish release-installer correctness, code-signing/notarization, OS shutdown, crash or power-loss recovery, multiple-process coordination, or accessibility with a real screen reader. Those remain acceptance checks.

On 2026-11-18, a keyboard walkthrough in the isolated macOS desktop bundle followed two same-named hazardous events that shared two same-named damage records. From both the TARA interface and the hazardous-event editor, the reviewer opened the second event’s second damage link. Tab reached the return button and Enter restored focus to that exact link. The saved assessment matched its contents before the walkthrough.

On 2026-11-18, the macOS desktop test bundle opened a synthetic UTF-16 tab-separated register through the native Open dialog. The preview showed the original spreadsheet row and its multiline Unicode rationale. After import, save, quit and relaunch, the rationale matched the source text, all five feasibility factors were unrated, and the record had no treatment decision. This pilot used isolated storage on macOS. Windows file-picker acceptance remains open.

## Isolation

- Normal builds omit the embedded driver, native test command, data-root override, and frontend test bridge. CI inspects the production JavaScript output for the bridge markers.
- The explicit `desktop-tests` Cargo feature requires `com.oxtara.taraagent.desktop-tests`, an absolute temporary root whose name starts with `oxtara-desktop-tests-`, and the exact marker `.oxtara-test-root`. Startup rejects missing, incorrectly named, or symlinked roots/markers before starting the driver; storage access rechecks the marker.
- The embedded HTTP driver listens on loopback. The runner chooses a fresh port and verifies the native identity and canonical data directory before touching project files.
- Test builds disable OS credential storage. This suite runs offline and is not provider authentication or keychain integration evidence.
- The runner uses only Node built-ins. The optional Rust driver is pinned; no browser-automation npm dependencies are added.

## Evidence status

On 2026-11-19 the current working copy passed all eight unattended desktop checks on macOS 27.2.1 (arm64). In a separate rehearsal using the isolated test bundle, the operator sealed a failed P2 bench result against two of 56 scenarios from the Controls register and merged the cited control into a survivor with a different owner. After a native window close, the test compared the entire evidence record on disk with the record returned at seal time. A fresh app process showed both selected scenarios, the P2-27 artifact reference, the recorded control ID and the surviving control’s owner. The record and its digest matched across the restart.

On 2026-11-18 all seven unattended scenarios and the optional review handoff passed locally on macOS 27.2.1 (arm64) using the instrumented build. The first native close test exposed a missing main-window permission. The save completed, but the WebView could not finish closing the window. The test build now inherits the production main-window permissions. After the fix, a failed write kept the window open, a successful pending edit reached disk before process exit, and Home reopened the correct path with focus on its remaining unrated factor. The test sends the native close request through the desktop driver. Menu interaction, Windows, and release-installer behavior still require separate verification.

In the macOS review handoff, the operator selected a synthetic returned file in the native picker. The register left both proposals unchecked. One supplied a residual rating while changing a source feasibility factor. Its preview showed **Needs assessment** because the open project still had an unrated factor. The other omitted recorded residual feasibility and showed **Current Low (2) · If adopted Not rated**. The runner selected only the first proposal, opened its source, and returned to the same focused row with the selection intact. After adoption and a native window close, it compared all path fields on disk and reopened the assessment in a fresh process. Only the selected treatment changed. The source equipment factor remained unrated.

On 2026-11-18 the eight unattended scenarios and the filtered CSV export passed on macOS. In a separate Controls register session, a search for the historical build `P1 bench sample` found one control. Both Cancel and Save returned focus to **Export visible Excel** and preserved the search. The workbook contained that control, its owner, and the latest failed test on `R2 candidate 7`. The evidence ID and tested build matched the saved test record. Reopening the assessment preserved its controls.

The local frontend regression suite and native unit tests are distinct from desktop runtime acceptance. At implementation time, GitHub Actions could not start jobs because of an account billing/spending-limit restriction. The account owner intends to restore Actions. Hosted macOS and Windows runs remain outstanding.

Local implementation checks: 149 frontend test files / 2,583 tests, five dependency-free client tests, the existing isolated browser DOM harness, normal production build/typecheck, isolated native executable build, and 57 feature-enabled native tests passed (two existing live-service tests ignored). Production bundle inspection found no test bridge. ESLint reported zero errors and 178 existing warnings; the npm high-severity audit gate passed with nine existing moderate development-tool advisories. Independent review found Windows verbatim-path concatenation in the test bridge; a failing regression reproduced it, native path joining fixed it, and the frontend suite passed again. The final fix was not independently re-reviewed.

For release acceptance, record the commit, OS version, installer and signature, tester, and observations for: install/launch, create/edit/save/restart, real import/export dialogs including cancel, recovery/error messaging, close during pending save, keyboard-only operation, enlarged text, and VoiceOver/NVDA. Store findings without real project or credential content.
