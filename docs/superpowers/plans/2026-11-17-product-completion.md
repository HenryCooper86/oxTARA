# Remaining product improvements

User instruction: continue through every remaining priority, committing and pushing each completed increment before starting the next. Keep unresolved verification explicit; do not equate code or mocks with real-user, platform or identity-provider acceptance.

## Requirements and evidence

| Increment | Required outcome | Completion evidence |
| --- | --- | --- |
| 1. Recoverable deletion | Durable Trash, restore without overwrite, explicit permanent removal, no expiry, unchanged assessment content, safe failures and autosave ordering | Native filesystem tests, browser storage fault tests, real provider and DOM workflow tests, review, commit, remote SHA |
| 2. Desktop reliability | Repeatable save/reopen/import/export/recovery checks on macOS and Windows, including failures and cancellation | Native test harness, platform CI results, packaged-app smoke evidence; mocks alone are insufficient |
| 3. Beginner/accessibility validation | Task-based first-assessment checks; keyboard, screen-reader and enlarged-text coverage; real beginner observations | Automated interaction/accessibility checks, actual assistive-technology evidence and pilot observations; an unrun study is not completion |
| 4. Large-project performance | Reproducible representative workloads, measured startup/edit/search/save behavior and fixes for measured bottlenecks | Benchmark fixtures/results with hardware/workload sizes and regression limits, functional tests after optimization |
| 5. Authenticated approvals | Real authenticated identity and authorization for shared approval, not a locally selected name | Configured identity/service boundary, authenticated denial/success/tamper tests and actual deployment integration evidence |

## Increment 1 design

Trash is storage metadata, separate from project content. Each deletion creates an independently identified archive with a deletion timestamp and the complete project. No automatic expiry. Persist the archive before removing the active primary/backup; restore writes the active project before removing the archive. Any partial failure favors duplicate recoverable copies over losing the only copy. Restore refuses an existing active identity, including a native backup. Permanent removal requires a distinct explicit confirmation in Trash.

The Home entry opens a modal listing deleted names/timestamps, Restore and Delete permanently. A busy row prevents repeated actions; failed reads remain visible with Retry. Current-project edits are frozen during the move; pending edits must save successfully before archiving. Failed moves retain the current project and report failure. Restoring an ID removes the autosave deletion guard so subsequent edits persist.

Native implementation: dedicated app-data directory, versioned archive JSON, validated IDs and paths, existing atomic storage helpers, serialization under the storage lock. Browser implementation: separate localStorage archive array, archive-first/restore-first write ordering, corrupted storage never silently cleared. Existing legacy projects remain intact.

Assumptions: retain local/offline assessments, do not auto-delete archives, do not overwrite active IDs on restore, keep the current project open when restoring another project. These are implementation decisions within the user's authorized scope.

## Progress

- Increment 1: implemented. Native/browser/provider/DOM checks pass; independent review findings
  (in-flight import versus move, malformed browser container before flush) reproduced and fixed.
  Final checks: 148 frontend files / 2,581 tests; 50 Rust tests passed with 2 existing live-service
  tests ignored; production build/typecheck, DOM harness, Rust formatting and strict Clippy passed.
  Desktop packaging/power-loss and multi-process validation belong to Increment 2.
- Increment 2: isolated desktop runtime harness and macOS/Windows CI matrix implemented.
  Normal builds exclude instrumentation; test builds use a separate identity, checked
  temporary storage and disabled credential access. Actual platform runtime results,
  native picker/close behavior and release-installer acceptance remain pending.
  Actions run 44034060543 could not start because of account billing/spending restrictions;
  the account owner has said they will restore Actions availability.
- Increment 3: automated accessibility baseline implemented. A disposable browser
  profile runs 24 real-component/stylesheet scans across light and dark themes, and
  records both violations and incomplete review items. Caption styles overriding
  status pills and visible/accessibility-name mismatches were reproduced and fixed.
  Follow-up target scans resolve clipped Settings fields and reproduce/fix the
  light safety-count contrast defect (4.22:1 to 5.06:1). Thirty-eight card targets
  still require contrast review; full keyboard/screen-reader/enlarged-text checks and
  real beginner observations remain pending; automated checks do not establish acceptance.
  Narrow-layout checks now pass 48 screen/theme scans at 540 and 1080 CSS pixels after
  fixing Report tabs and asset-card overflow. Seven shared tab groups now have named
  tab/panel links and tested keyboard navigation (82 trusted browser key events).
  The three Canvas tab groups are now aligned as well; the extended browser fixture
  covers all ten groups and rail collapse/reopen with 113 trusted key events.
  Added Canvas Design/Analyze/collapsed-tools scans reproduce and fix zoom-readout
  and high-risk badge contrast plus three naming mismatches. The expanded baseline
  passes 30 screen/theme scans and 60 narrow-layout scans; 80 contrast targets
  remain unresolved after targeted review (38 original card targets plus 42 Canvas targets).
  A full-App browser keyboard journey now covers creation, boundary editing, asset entry,
  actual Markdown/JSON downloads, Trash cancellation/restoration and reopening. It reproduced
  lost focus after form submissions; Modal now falls back to the nearest surviving workspace
  region. Reopening from Home also recovers removed-control focus into the workspace
  while retaining focus on surviving sidebar buttons. Ten checkpoints pass with 144
  trusted key events and eight trusted text inputs.
  Browser confirm dialogs are handled separately through the protocol, not counted as
  native or keyboard confirmation evidence. A follow-up extends this to risk rating,
  treatment drafts/saving and practice completion (16 checkpoints, 570 trusted keys,
  12 trusted inputs). It reproduces/fixes focus loss when Finish/Restart/Previous
  removes a practice button. Other dialog/error paths and human/native acceptance remain.
  Review of unresolved Canvas colors identified a light blue boundary-label palette at
  4.22:1. Darkening the light/system-light information foreground raises it to 5.48:1.
  The browser fixture now checks all three training boundary palettes in each Canvas
  state/theme. Palette evidence does not resolve overlap/clipping findings: all 80
  unresolved contrast targets remain explicitly tracked.
- Increment 4: deterministic 100/1,000/5,000-threat benchmarks and regression gates
  implemented. Measured search bottlenecks addressed through equivalent fuzzy scoring
  and 200-option result pages, with keyboard/focus/disabled-result regression checks.
  Local core context-query median at 5,000 threats fell from 139.7 to 34.5 ms.
  See docs/product/performance-validation.md for workload, hardware, measurements and
  scope. Native startup/filesystem, lower-spec hardware and real-project acceptance
  remain pending; browser/localStorage measurements do not satisfy those checks.
  Browser workloads now discard one warm-up and collect 20 trials each, preserving raw
  timings and median/p95/maximum summaries. Each persistence trial verifies its own latest
  edit after save/reopen; each search trial verifies paging/focus/far-record selection.
  Regression gates check p95 and reject incomplete trials or summaries inconsistent with
  raw timings. Local repeated browser measurements pass; these are warm-runtime synthetic
  samples, not cold launch, lower-spec hardware or real-project acceptance.
- Increment 5: user selected GitHub sign-in. Build authenticated GitHub identity with
  server-side authorization; keep local/offline assessments available. Deployment and
  OAuth application registration remain necessary for real integration evidence.
  The separate sign-in/session service foundation is implemented and independently
  reviewed: 12 real-HTTP/SQLite tests pass, with fake upstream GitHub transport.
  Optional signed snapshot review APIs are implemented with three-account separation,
  transactional decisions and receipt integrity verification. Independent review found
  deployment dependencies leaking into the validator bundle and canonical snapshot size
  expansion; both were reproduced and fixed with regression coverage. The themed browser
  portal now supports explicit upload, complete evidence inspection and decisions, with
  12 passing accessibility scans and browser failure/navigation regressions. Desktop
  trust settings, snapshot export and receipt verification/import are implemented;
  browser tests cover revalidation, persistence and async races. Native WebView/picker
  validation, live OAuth registration and production multi-account acceptance remain.

## Implementation decisions

- The desktop client uses Node built-ins with an optional embedded Rust WebDriver plugin.
  The full npm automation stack introduced high-severity dependency audit findings, so it
  was removed before commit. The dependency audit gate remains intact.
- Runtime smoke uses an explicitly instrumented debug executable with bundled frontend
  assets. It is not release-installer, native picker, assistive-technology or real-user evidence.
- Local installed-app access was previously denied; no local desktop application is launched
  for this increment. Compile and unit checks proceed locally, runtime checks run on CI.
- Desktop review: fixed the Important Windows verbatim-path export/import finding using
  native path joining. Windows-shaped regression failed before the fix and passed after;
  full frontend suite 149 files / 2,583 tests passed. No other material findings were reported.
  Native picker, installer/signing, assistive technology, power-loss and authentication
  integration were outside this harness review and remain separate acceptance requirements.
- Accessibility review: the reviewer graded missing fixture/readiness assertions as Minor;
  regraded as required because a passing loading screen would invalidate claimed coverage.
  Added state/content assertions, verified the harness fails with a deliberately missing
  project, then restored the real fixture. No other findings were reported.
