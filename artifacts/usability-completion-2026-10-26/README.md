# oxTARA usability completion — 26 October 2026

All six actionable product findings from the [initial audit](../usability-review-2026-10-26/README.md) have code changes. Engineering verification passed. Real user validation and the permission-blocked browser creation/download checks are still outstanding.

Work is uncommitted on `usability/engineer-workflow` in the original checkout; base `4b56271f2cecc4d90b8e4e7ceb10edae8b9e6f73`. No merge or deployment.

## Audit closure

| Finding | Implemented | Evidence |
| --- | --- | --- |
| Misleading Home all-clear | Project-specific threshold and outstanding decision counts; missing metadata gets a neutral status | Dashboard regression tests and first-pass screenshot |
| Treatment loses the journey | Exact path opens inside Analysis, retains five stages and returns to its asset/register; report blockers use the same editor | TARAView interaction tests; live report-to-treatment navigation |
| Competing progress numbers | Five stages versus seven analysis checks are named separately; task counts lead; report preview shows passed-check counts rather than a weighted percentage | GuidedJourney, Dashboard and ReportDocument tests |
| Residual guidance contradicts the register | Both blank means unassessed; one explicit dimension retains the other's initial value; a complete saved decision is required | TreatmentPanel tests and full engineering workflow test |
| Dense treatment/report layout | Full feasibility labels; exact path heading; approval tasks and reviewer fields lead; claims and full preview expand on demand | Report tests and screenshots below |
| Unversioned learning example | New separate gateway training v1 with explicit synthetic provenance, coherent references, explained ratings, a treatment decision and sealed synthetic evidence | training-example tests, import validation, Markdown/DOCX labels, report fingerprint |
| Accessibility follow-up | Fieldset/legend for grouped decisions; individually named radios; one group tab stop and arrow/Home/End navigation | Radio tests; live Avoid name, Right-arrow selection and focus |

## Verification

- `npm test -- --run`: **138 files, 2,448 tests passed**.
- `cargo test --lib --locked` in `src-tauri`: **19 passed, 2 ignored** (live NVD/OSV network tests). Includes native persistence, recovery and binary file tests.
- `npm run build`: passed. Existing mixed static/dynamic Tauri import and large bundle warnings remain.
- `npm run lint:styles`: passed.
- `git diff --check`: passed.
- Independent read-only review: one Important native-print regression found and fixed. A failing-then-passing test proves a closed preview opens on `beforeprint` and restores its state on `afterprint`. No other findings; no deferred code-review issues.
- Fresh-analysis integration test follows empty project → boundary → asset → damage → threat → path → control → treatment → report checks → draft text/package export and re-import. It confirms that a saved decision does not mean residual risk was assessed or accepted.
- Training tests verify separate IDs, refusal to overwrite populated projects, linked damage/control/evidence, sealed evidence validity, importable provenance, report labels and fingerprint changes when provenance changes.
- Six creation tests exercise the actual provider callbacks with in-memory browser persistence and a mocked native command boundary: complete first save, reopening, preservation of existing projects, independent real-project defaults and save-failure recovery. They do not exercise React effects, real browser storage or real native user files.
- A second independent review of the three-role increment found no Critical or Important issues. One Minor instruction that implied direct test-to-threat linking was corrected to match the evidence form's control links. Its five focused suites passed 37 tests.

## All three engineering roles

The user confirmed cybersecurity/TARA, ECU software and functional safety are all in scope. Guidance now explains each role's starting point and handoff, with direct workspace actions and a shared report-review action. No organisational risk policy was supplied or invented.

- The separate gateway training example includes a linked, explicitly synthetic hazardous-event draft. Severity, exposure and controllability are unset; classification remains pending and publication remains blocked. No safety goal or ASIL approval is fabricated.
- Product assurance uses the clearer Components and Vulnerabilities tab labels. Evidence recording explains the required project role. Functional safety starts at Hazardous events and an unrated event no longer shows a QM-specific safety-goal placeholder.
- Grouped evidence checkboxes, attack-feasibility choices, security properties, trust zones and settings fields have appropriate group/input names. Regression tests reproduced the evidence and tag-entry naming issues before the fixes.

![Guidance for cybersecurity, ECU software and functional safety](05-role-guidance.jpg)

## Live preview observations

Used the already-authorized `http://127.0.0.1:1420/` preview with an existing assessment. No assessment decision or reviewer value was saved. A temporary keyboard-test choice was discarded.

- **Assign reviewer** focuses the actual Reviewer input.
- **Inspect Treatment-decision completeness** opens the referenced attack path inside Analysis.
- Avoid, Reduce, Share and Retain have their own accessible names. Right Arrow moves selection and focus from Reduce to Share.
- At **1024 × 768**, report content reflows with no document/main horizontal overflow (1024px page; 956px main width and scrollWidth).
- At **864 × 498**, reviewer focus scrolls the field into view with a visible outline. This checks reduced CSS viewport space, not actual browser 200% zoom.
- Key report explanation text measured `rgb(92,87,79)` at 12px on white: contrast **7.16:1**. This is a spot check in the light theme, not an accessibility certification.
- Temporary viewport override was reset before browser access ended.
- Existing-preview access resumed for the final role checks. Guidance routes reached Product assurance and Functional safety; its no-project action returned Home. The evidence form's first checkbox now announces only its own control, and the recording-permission explanation is visible. No project records were created, edited or deleted during these checks; the six-project portfolio was preserved.

The four screenshots below capture the task-first layout before a final CSS cleanup made the collapsed preview disclosure span the full row. The functional controls and task order are unchanged. The role-guidance screenshot above reflects the final copy.

![Report tasks and document control](01-report-review.jpg)

![Treatment controls at 1024 pixels](02-treatment-1024.jpg)

![Report tasks at 1024 pixels](03-report-1024.jpg)

![Reviewer reached at reduced viewport size](04-reviewer-reflow.jpg)

## Verification limits

The browser permission gate declined opening `http://localhost:1420` for an isolated test portfolio. It also declined downloading the draft Markdown export from the existing preview. Neither action was bypassed or retried. Browser access was later restored for read-only checks in the already-authorized `127.0.0.1` preview; this does not clear either declined action.

Consequently, fresh browser creation and real download completion are **not verified**. Export structures, text, package round trips and native-print event behavior passed automated tests. Native Tauri file dialogs/printing, Windows behavior, actual zoom, dark-theme contrast, complete keyboard-only operation, screen readers and formal organisational acceptance remain outside the verified scope.

The [engineer quick start and pilot script](../../docs/product/engineer-pilot.md) provides the next validation steps. Confirm the pilot organisation's actual operating context, approved risk policy, approval responsibilities and supplier exchange formats with the team before claiming organization fit.
