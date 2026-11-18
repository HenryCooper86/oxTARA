# Product direction: daily automotive TARA engineering

Audience confirmed by the user: automotive security engineers doing daily TARA work.

## Category evidence

The next improvements should reduce the time between finding an assessment gap and recording a defensible engineering decision.

- [itemis SECURE's TARA guide](https://www.itemis.com/en/products/itemis-secure/documentation/user-guide/tara?hsLang=en) describes both model navigation and a table projection of security-analysis content. A project-wide register is a useful baseline capability for reviewing multiple assets.
- [THREATGET](https://www.threatget.com/) emphasizes reusable analysis and traceable mitigations/design decisions. The relevant outcome for oxTARA is evidence reuse that preserves context and provenance.
- [itemis lifecycle integration](https://www.itemis.com/en/products/itemis-secure/lifecycle-integration/) positions TARA within the wider engineering lifecycle. Integration and change review should build on oxTARA's existing assurance modules rather than create a parallel analysis model.

These are public vendor descriptions, not independent product evaluations. The priorities below are our assessment of this repository and its current workflow.

## First increment: project-wide risk register

Implemented on `feat/risk-register`, based on the published polish checkpoint `49a6e8f`.

Engineers can open **Analysis → Risk register**, search across assets/threats/paths/record IDs, combine initial-risk and review-state filters, and export precisely the visible rows to CSV. Rows link to their source editor. Paths above the existing acceptance threshold link directly to their treatment decision form.

The register uses existing risk and treatment calculations. It does not modify project data or change the risk matrix. Missing paths, missing/broken damage links, or invalid initial ratings are marked unassessed. A recorded decision is not presented as acceptance or verified risk reduction. Residual risk requires explicit recorded ratings; invalid residual inputs are labeled for review.

The CSV includes model IDs, impact basis, and feasibility method. User-authored formula prefixes are neutralized for spreadsheet use. Native export follows the existing save-dialog/write-file flow; browser export uses a CSV download.

## Priority status

1. **Consistent assessment quality across product surfaces — delivered.** Calculation model v2 and compatibility coverage are described below. Independent methodology-table validation is delivered: the CAL table was verified against ISO/SAE 21434:2021 Annex E, Table E.1 (see "CAL table verified" below).
2. **Context-correct threat reuse — delivered.** Template matching now respects whole terms and asset identity. Gateway and charging regressions are covered.
3. **Change-focused daily review — delivered as baseline comparison.** Engineers can identify changed assessment records and potentially stale decisions using existing sealed baselines, with direct navigation into the existing editors and lifecycle workbench.

Measure success with realistic multi-asset tasks: time to find incomplete paths, clicks to record a decision, consistency of risk/unknown states across views, and export traceability back to source records. Avoid feature-count targets.

## Assessment consistency delivered

Calculation model v2 now propagates unassessed risk through editors, portfolio metadata, analysis summaries, architecture overlays and report projections. Missing paths/damage, broken links and invalid ratings block report approval. A partially assessed threat remains unassessed overall; its valid individual paths remain actionable in the register and treatment workbench. Persisted residual results require explicit valid ratings and a complete decision; malformed residual drafts no longer crash the preview.

Raw project records and the existing valid-input matrix are preserved. Report exports carry `assessmentModelVersion: 2`; report fingerprints deliberately change, requiring a new review of previously approved baselines. CAL verification remains outstanding because the table has not been compared with the licensed standard text.

## Context-correct reuse delivered

Template matching now uses complete words/phrases and ranks specific terms ahead of broad interface keywords. A recognized asset name takes precedence over neighboring systems in the description; opaque names fall back to description evidence. Charging-interface terms no longer select the BMS template. The reference gateway now produces gateway firewall/firmware scenarios and three gateway attack paths.

Validation: ten new selection regressions; full suite 83 files / 1,690 tests passed; production build and style checks passed. Production-browser regeneration confirmed the gateway paths. No template ratings or existing saved assessments were rewritten.

## Change-focused daily review delivered

**Analysis → Risk register → Changes since baseline** compares the current engineering records with an existing sealed governance baseline. It lists added, changed and removed scope/threat/path records, identifies changed evidence groups and prioritizes unchanged treatment decisions whose supporting assessment changed. Engineers can filter those decisions and open the exact source path or treatment form. Deleted records retain their baseline identity without a broken live link.

The comparison verifies baseline integrity and project identity, ignores save timestamps/report workflow/canvas layout, and follows linked damage and attributed architecture. It never marks a decision approved or rewrites review history. Existing open lifecycle change assessments are linked to their workbench. A baseline is an explicit checkpoint, not a claim about an individual's last review.

Validation: nine comparison tests plus browser checks for baseline choice, filtering, source/decision navigation, removed records and the no-baseline state. Full suite: 84 files / 1,699 tests. Screenshots and limits are recorded in `artifacts/daily-review-2026-09-07/README.md`.

## Field-level review and native packaging delivered

Baseline review now includes expandable before/after fields. Engineers can inspect the exact feasibility, linked impact, architecture and treatment values that changed without leaving the comparison. Record identity preserves correct pairing when damage or architecture lists are reordered. Added and removed records show their own fields, while multiline decision text remains readable and missing values remain distinct from blank strings.

Validation: 1,704 frontend tests and 13 Rust tests passed; production build, browser checks and macOS app/DMG packaging passed. The locally built app passes strict code-signature verification with the existing ad-hoc identity; it is not notarized. Evidence and package paths are recorded in `artifacts/field-comparison-2026-09-07/README.md`.

## Assessment worksheet delivered

Every item, asset, damage scenario, threat scenario and attack path now carries a stable
reference (IT/AS/DS/TS/AP-nnn) shown in the editors, register, CSV, both report formats, baseline
comparison and global search. References are assigned once, never reused, and live beside the
records so existing report fingerprints and baselines are unaffected.

Damage scenarios and attack paths accept an optional rationale for their ratings. The register
flags and filters rows that lack one, the CSV and reports print it, and the baseline comparison
shows edits to it. Missing rationale is never a gate.

Feasibility metrics are editable directly on the attack-path row. The threat and attack-path
modals no longer discard fields they do not display (status, justification, attack method,
rule-pack provenance, a recorded treatment decision).

Validation: 1,742 frontend tests, typecheck, style lint and production build passed. Browser
evidence is under `artifacts/assessment-worksheet-2026-09-07/`.

## Project file exchange delivered

Engineers can import a TARA from any file oxTARA writes (the Report Studio package, the on-disk document, or a bare project) from the dashboard or the command palette. The project keeps its id; a same-id project is replaced only after an explicit confirmation, so a re-import never silently overwrites work. Every project card exports the full package without opening the project, and Report Studio, the risk register and the evidence ledger now share one save-dialog path.

Validation: 1,762 frontend tests, typecheck, style lint and production build passed. Browser evidence is under `artifacts/project-file-exchange-2026-09-07/`.

## Structured mitigations delivered

A mitigation is now a control record, not a bare string: a stable reference (`MT-001`), a status (proposed, planned, implemented, verified or rejected), an optional owner, an optional description and the attack paths of its threat it addresses. The migration wraps every existing string into a "proposed" record the first time a project is opened; catalog template data is unchanged and is converted only when a template is instantiated.

**Analysis → Risk register → Controls** is a third register mode: every mitigation in the project, one row per record, with its threat, asset, status and owner, threat risk, and linked-path count; searchable, filterable by status, with per-status summary counts and CSV export. Status and owner are editable inline, in the register and on the threat card, without opening a modal — this is deliberate: implementation tracking is engineering bookkeeping, not risk evidence, so it is the daily edit surface, while risk values everywhere stay read-only.

Status and owner now appear everywhere a mitigation is shown: the threat card, the Controls view, the CSV export, both report formats (the Markdown export and Report Studio's engineering edition, which lists each threat's mitigations with status and owner), and the baseline comparison, which diffs mitigations by id. Global search lists a mitigation by its reference and title, which is what navigates to the record itself.

Readiness stays continuous: a threat counts as treated when it has at least one mitigation whose status is not rejected — migrated "proposed" records still count. Implemented/verified counts are informational only, surfaced in summaries and reports, never a readiness or report-publication gate.

One-time effects: the migration rewrites threat data, so the report fingerprint of every project with mitigations changes on first open, demoting previously approved reports to "needs review" once, as the calculation-model change did; and baselines sealed before the migration show "Mitigations" changed on every threat in the first comparison after it.

Validation: 1,794 frontend tests, typecheck, style lint and production build passed. Browser evidence is under `artifacts/structured-mitigations-2026-09-07/`.

## Configurable risk model delivered

A project can now carry its own risk model: the 5×5 feasibility × impact matrix and the acceptance threshold ("acceptable up to"). A project that never sets one behaves exactly as before, on the ISO/SAE 21434-style matrix with risk values up to 2 acceptable; the field is written only when the model differs from that default and deleted again on reset, so untouched projects keep their fingerprints and baselines.

**Reports → Risk matrix** is the editor. Read mode is the existing heatmap with a caption naming the model in force ("ISO/SAE 21434 default · acceptable up to low (2)" or "Custom matrix · acceptable up to none (1)"). "Edit risk model" turns every cell into a 1–5 select and adds an "Acceptable up to" select; a non-monotonic matrix is refused with a plain sentence naming the first offending cell ("Row 1, column 2 is lower than the cell to its left.") and Save stays disabled until it is fixed. Saving is one undo-able edit ("Update risk model"); "Reset to ISO/SAE 21434 default" returns the project to the default and removes the field.

Every projection follows the project's model, not a built-in constant: attack-path and threat risk values, residual risk, the treatment population and readiness gates, the risk register's status column, the Controls view, goal coverage, the canvas risk lens, both report formats and the report claims. Every sentence that states an obligation ("requires an explicit treatment decision", "above the acceptable risk threshold (risk value > N)") is derived from the threshold; sentences that describe the fixed High/Critical bands stay descriptive and no longer imply an obligation. The Markdown methodology section and Report Studio print the matrix and threshold in force, marked "custom" when they differ from the default. The exported project file carries the model, so a colleague opening it sees the same numbers.

Intended one-time effects: saving a custom model changes the report fingerprint (an approved report returns to "needs review") and the baseline comparison lists "Risk model" under project scope for every path row, with recorded decisions flagged for review. At this increment the feasibility method was app-wide and no organisation default was available. Those limits are superseded by the later default-model work and the [2026-10-21 reliability follow-through](2026-10-13-engineering-reliability.md#reliability-follow-through-2026-10-21): methodology is now project-bound, with an independent default for future analyses. Impact aggregation remains unchanged.

Validation: 1,867 frontend tests, typecheck, style lint and production build passed. Browser evidence is under `artifacts/configurable-risk-model-2026-09-07/`.

## Shared controls registry delivered

A cybersecurity control is now a project-wide record rather than a string or record inside each threat: `project.controls` holds one control per measure with a stable `MT-nnn` reference, one status, one owner and a description, and each threat only links to it (`controlLinks`), saying which of its attack paths the control addresses. "Signed firmware updates" exists once, is tracked once and is quoted once.

The migration runs at the storage boundary the first time a project is opened: every existing mitigation record becomes a control and a link, and records with the same normalised title under different threats merge into one control. The first occurrence keeps its id, so its reference and any AI-evidence links keep resolving; later duplicates fold in and their reference numbers retire. Merged status is the least advanced non-rejected status (rejected only when all were rejected), and description and owner come from the first non-empty value. Nothing is promoted silently — though the same rule can demote: a hand-edited registry control merged against a stale `mitigations` array still on disk for the same title takes the least advanced of the two statuses, even if the registry side had already been advanced further.

On the threat card, "Add control" shows registry controls matching the typed text (reference, title, status) to link with one click; an unmatched title creates a new proposed control and links it. A control linked from several threats shows "shared · N threats"; editing its status or owner on any card edits the one record. The pencil edits the control's fields plus this threat's linked attack paths; remove unlinks and leaves the control in the registry.

**Analysis → Risk register → Controls** lists one row per control with a Threats column of jump references ("Unlinked" when none), inline status and owner, "New control", "Merge into…" (moves links, applies the migration's status rule, retires the source) and "Delete" (confirms with the affected threats). Global search returns one hit per control and opens its row. Reports list controls per threat as before and the engineering edition adds a Controls appendix (reference, title, status, owner, threats). Baseline comparisons show coverage changes under "Link scope" on the control and threat records. A path’s comparison uses the controls that apply to that path. Catalog templates, AI generation, architecture-derived threats and attack knowledge reuse a control with the same title anywhere in the project instead of creating a copy.

Readiness semantics are unchanged: a threat is treated when it has at least one linked control not rejected. Summary counts now count distinct controls. The dashboard tiles derive readiness through the same storage boundary, so projects stored in the old shape read correctly before they are re-saved.

One-time effects: the migration rewrites every threat scenario, so the report fingerprint of every project with threat scenarios changes on first open (approved reports return to "needs review" once). A baseline sealed before the upgrade compares cleanly afterward: the comparison normalises both sides through the same migration before diffing, and a bare-string legacy mitigation gets a deterministic id keyed to its threat and title rather than a fresh random one, so the sealed baseline and the migrated, persisted live project agree on control ids even though neither was ever saved with the other's exact id. Out of scope, deliberately: a cross-project control library (export/import carries the registry), test evidence linked to individual controls, control categories, and a verified-only readiness gate.

Validation: 1,915 frontend tests, typecheck, style lint and production build passed. Browser evidence is under `artifacts/shared-controls-registry-2026-09-08/`.

## CAL table verified

The Cybersecurity Assurance Level table in `src/lib/treatment.ts` was checked cell by cell against ISO/SAE 21434:2021 Annex E, Table E.1 (the standard's example CAL determination) on 2026-09-08. One cell was wrong in the original transcription: a severe impact reached over an adjacent network is CAL 4, not CAL 3. Every other cell matched. The table is now labelled as the Annex E example everywhere it is shown (goal badge, suggestion hint, Report Studio CAL block, Markdown report, JSON export); the earlier "Annex D style — not verified" wording is gone, and the qualifier states that Annex E is informative, so the table is the standard's worked example rather than a normative requirement. Goals keep the CAL an engineer chose; only the suggested value for that one cell moves. The app's mapping of its five-level impact value onto the four impact ratings (5 → severe, 4 → major, 3 → moderate, 1–2 → negligible) is the app's own and is unchanged.

Validation: the characterization test's literal duplicate of the table carries the same correction, a new test pins the qualifier wording, and typecheck, style lint and the full suite pass.

## Evidence per control delivered

A sealed test-evidence record now names the registry controls it verifies. `controlIds` is chosen when the record is sealed, validated against the registry and hashed into the record digest like the threat links, so it can never be edited afterwards; a correction is a new record, as before. Records sealed before this change carry no control links and keep verifying untouched.

Evidence is recorded from two places through the same permission-gated path: the Continuous Assurance form, which gained a "Linked controls" picker, and a "Record evidence…" action on every row of **Analysis → Risk register → Controls**, which opens the same form with that control pre-selected and locked. Everything shown is derived from the sealed records by one module: the count and latest outcome per control ("2 · Passed", "1 · Failed", "—"), and two advisories — a control marked implemented or verified with no passing record, and a control whose latest record failed.

Those surfaces are the Controls view (an Evidence column and the CSV), the threat card (a pill next to the shared badge), the report (an Evidence column in the engineering appendix and the Markdown control lines), a new advisory readiness check "Control evidence", the search context of an evidence hit (its control references), and the canvas change-impact analysis, which now retains evidence linked to a control that an affected threat relies on.

Status stays the engineer's decision: the readiness check warns, it never blocks, and "verified" remains selectable without evidence. Out of scope, deliberately: editing links after sealing, evidence on attack paths or assurance-case claims, evidence in the baseline comparison or the report fingerprint. Effects: none on fingerprints or baselines; the readiness score gains one check for every project, so a project with no advisories scores slightly higher and one with an implemented control never tested scores slightly lower. Sealed evidence follows a control merge (it stays attributed to the survivor even though the record still names the merged-away id), and deleting a control that carries sealed evidence now asks for confirmation, whether or not that control is linked to any threat.

Validation: 1,973 frontend tests, typecheck, style lint and production build passed. Browser evidence is under `artifacts/evidence-per-control-2026-09-08/`.

## Verified-only readiness gate delivered

A project can now decide what "treated" means. The new field lives next to the risk model:
`project.readinessPolicy`, absent by default, which keeps today's rule (any non-rejected linked
control treats a threat). Setting it to the strict option writes `{ treatment: "verified" }`;
resetting it deletes the field again, and it rides in the report fingerprint only when it is
present, so a project that never touches the policy keeps its fingerprint and its approved
reports.

The definition itself has one home: `isTreated` in `src/lib/readiness-policy.ts` takes the
project, the threat and the policy, and decides whether the threat's linked controls satisfy it
— under the default policy any active control does; under the strict policy only a control whose
status is verified and whose latest sealed evidence record passed. Every surface that used to ask
this question now asks it through that one function, so switching the policy moves them all
together: the analysis pulse and the dashboard's readiness tiles, the report's priority
threat-scenario rows and its "Priority-risk treatment" publication gate, the report's
control-coverage narrative statement, the Markdown report's treatment line and methodology line,
and Report Studio's methodology line. A control's own status is never changed by the policy — a
status click alone does not close a strict gap without a passing evidence record behind it.

What does not change: decision gates, the assurance case, the register's review state, the
baseline comparison, and the canvas "unmitigated" lens, which keys on a threat's own status and
has no notion of a readiness policy.

**Reports → Risk matrix** carries the editor, a new card under the heatmap: "Treatment counts as
done when" selects between the two options, Save stays disabled until the selection actually
changes, a warning appears once it does ("Switching the readiness policy demotes an approved
report and can reopen treatment gaps."), and a caption under the control states the policy in
force. Saving and resetting each toast the change.

Out of scope, deliberately: no per-threat override of the policy, no rule based on evidence age,
and no automatic change to a control's status — the policy only changes which existing statuses
and evidence outcomes count, never what an engineer records.

Validation: 2,001 frontend tests, typecheck, style lint and production build passed. Browser
evidence is under `artifacts/verified-only-readiness-gate-2026-09-08/`.

## Office export delivered

The two deliverables engineers hand over daily — a Word report for the assessment team and an
Excel register for review-board mark-up — are now first-class exports, produced by a
**zero-dependency OOXML writer** (`src/lib/zip.ts` + `xlsx.ts` + `docx.ts`): no new npm or cargo
package enters the supply chain, and output is deterministic for identical content.

**Report Studio → Word (.docx)** renders the same eight sections, tables and numbers as the
Markdown report (the fourth renderer of the analysis; every population still comes from the shared
projections — `treatmentDecisionRows`, `priorityRisks`, `controlsOf`, `CAL_TABLE`), with styled
headings Word's navigation pane understands, autofit tables with shaded repeating header rows, an
A4 cover meta table, callouts and notes. **Analysis → Risk register / Controls → Export visible
Excel** writes the filtered rows as before, with numeric, sortable risk cells instead of the CSV's
`"4 — high"` composite, a frozen styled header row, an autofilter over the used range and wrapped
rationale columns; CSV stays as a secondary action on both registers. Cell types are typed, not
`=`-parsed, so the CSV's formula neutralization has no equivalent here.

Both paths run through the same permission-free export surface as before: the native save dialog
in the desktop shell (new Rust `write_binary_file` command) and a Blob download in the browser
fallback. Nothing is written back: no stored project field, fingerprint, readiness calculation,
gate or baseline changes, and exports stay pure projections.

Validation: 2,046 frontend tests (45 new: CRC/ZIP round-trip, XLSX part shapes and cell typing,
DOCX structure and escaping, register parity against the CSV builders on identical rows, report
section/row parity against the shared computations) plus 14 Rust tests; typecheck, style lint,
production build and cargo checks passed. Browser evidence — the three exported files, macOS Quick
Look renderings of each, and UI captures — is under `artifacts/office-export-2026-09-21/`.
Out of scope, deliberately: import of Office formats (the next interchange increment), PPTX,
headers/footers/page-number fields, and multi-sheet workbooks.

## Register import delivered

**Analysis → Risk register → Import rows…** reads a `.csv` or `.xlsx` risk register and
bootstraps the analysis from it — the switching path from an OEM template, another tool's
export, or oxTARA's own `.xlsx` round-tripped back in. Reading is dependency-free, mirroring
the export writer: a pure-TypeScript DEFLATE decompressor (`inflate.ts`, the "puff"
algorithm) feeds a central-directory ZIP reader (`zip-reader.ts`, stored and deflated
entries, data descriptors, CRC-verified) and an XLSX reader over shared strings, inline
strings, formula-result strings, booleans and numbers (`xlsx-reader.ts`); CSV follows
RFC 4180 incl. the BOM oxTARA's own export writes (`csv.ts`).

The semantic layer (`register-import.ts`) owns every judgement. Columns are located by name
(oxTARA's headers plus common synonyms); rows hang on their threat, matched first by record
reference (`TS-002`/`AP-003`) then by the exact item/asset/threat/path name chain; the dialog
previews every row's outcome before anything changes, and applying is one undo-able edit
(`Import register rows`). Two refusals are deliberate and stated in the preview: **risk
values, ratings and treatment decisions are never imported** — oxTARA computes risk from
recorded evidence, and a number without evidence would launder someone else's rating into
the risk claims. Imported records therefore start unassessed, carrying only structure
(items, assets, threats with their STRIDE, attack paths with any feasibility rationale),
plus new attack paths on matched threats. Values from the file never edit an existing record.

Validation: 2,083 frontend tests (37 new) and 15 Rust tests; typecheck, style lint, build
and cargo checks passed. Browser evidence — the same-project round-trip (3 rows · 3 matched ·
0 created), a fresh-project import (3 rows → 1 item, 1 asset, 2 threats, 3 paths, all
"Needs assessment" with stable refs) and a two-row CSV import — is under
`artifacts/register-import-2026-09-21/`. Out of scope, deliberately: XLSX/DOCX import beyond
the register shape, damage-scenario or control import, and any risk-value or decision import.

## Standards coverage matrix delivered

**Reports → Coverage** (and section 9 of the Markdown report, the same section of the Word
export, and a new `coverage` field in the JSON package) shows a thirteen-row matrix: one row
per engineering work product — item definition, assets, damage scenarios, threat scenarios,
attack paths, risk values, treatment decisions, cybersecurity goals and claims (the app's
established clauses 9.4–9.5 citation), the HARA interface, architecture basis, vulnerability
and BOM monitoring, and evidence governance — each naming the workspace where the evidence
lives, its state and a detail sentence.

Every state (`present`, `attention`, `missing`, `out-of-scope`) is derived from the same
primitives the readiness panels use, so the matrix cannot disagree with the gates beside it,
and it gates nothing itself: no score, publication gate or fingerprint changes. Two honesty
rules are pinned by tests: standard references stay at document level except the established
clauses 9.4–9.5 mapping, and UN R155 is listed as an explicit out-of-scope row — a CSMS is an
organizational assessment, not a workbench artefact — under a qualifier that says the matrix
is an informative mapping, not a compliance determination.

Validation: 2,092 frontend tests (9 new); typecheck, style lint and build passed. Browser
evidence (the Coverage tab on the reference project, the Word report with section 9 and its
Quick Look rendering) is under `artifacts/standards-coverage-2026-09-21/`. Out of scope,
deliberately: sub-clause mapping beyond the established citation, R155 Annex 5 process rows,
ISO 24089, and any gating role for the matrix.

## Live OSV advisories and automatic monitor runs delivered

Continuous Operations now fetches and runs by itself where it used to wait for hand-fed
files. **Fetch advisories from OSV** (Operations → Imports) queries `api.osv.dev` for every
BOM component that carries a package URL — deduplicated, capped at 100 per fetch, one
sequential request each through the Rust backend (no CSP change; the webview never touches
the network) — and merges the responses into a single OSV document that imports through the
**existing** `importAdvisoryDocument`: one sealed receipt named "OSV.dev (live)", correlation
to components by purl, permission-gated, hash-chained. Failures are per-purl and named; the
dev browser degrades with a plain sentence instead of a silent failure.

Active daily/weekly monitors whose cadence has elapsed — including any that have never run —
now execute automatically while oxTARA is open (a check ~5 s after a project opens and every
15 minutes), through the same permission-gated, sealed `runAssuranceMonitor` path as the
manual button, each with a toast; an engineer without monitoring permission is skipped
silently, and a Settings toggle (default on) turns the behaviour off. A semantic decided in
QA and pinned by test: a never-run monitor is due immediately, not one full cadence after
creation.

Validation: 2,098 frontend tests (6 new) and 16 Rust tests; typecheck, style lint, build and
cargo checks passed. Browser evidence — the live OSV API contract response, the fetch row's
empty and enabled states, the honest browser degradation, and the automatic run's toast plus
sealed receipt — is under `artifacts/live-osv-2026-09-21/`. Out of scope, deliberately: NVD
(needs a key), OSV pagination beyond the first page per purl, background execution while the
app is closed, and any unsealed write.

## Whole-project review draft delivered

**Analysis → Risk register → Review draft** answers the morning question — "what needs my
judgement today?" — in one place. The findings are deterministic and collected from the
populations the app already computes (never a second definition): undecided treatments above
the threshold (the `treatmentDecisionRows` rule), potentially stale decisions
(`compareAssessmentBaseline`'s `decisionNeedsReview` against the latest sealed baseline),
unassessed threats, control-evidence advisories, and missing rating rationales — ordered by
severity then initial risk, each with a jump straight to its record. **Draft review summary**
adds a 120–180 word prioritized paragraph from the configured model (the app's standing
guardrails: only supplied findings, no invented numbers or claims), or a deterministic
built-in summary offline; provenance is always shown and the narrative is advisory like the
assistant chat — it inserts, seals and gates nothing. No stored fields, fingerprint or
readiness changes.

Validation: 2,105 frontend tests (7 new); typecheck, style lint and build passed. Browser
evidence — the findings list and summary tiles on the reference TARA, the built-in narrative
with its provenance line, and a finding's jump landing on the exact record — is under
`artifacts/review-draft-2026-09-21/`. Out of scope, deliberately: persistence of drafts,
accept/reject ceremony, and any gating role.

## Review-response exchange delivered

The return leg of review-by-file: **Analysis → Risk register → Review response →
Load review response…** reads a package a colleague exported, decided in, and sent back. The
panel compares the returned assessment with the open project and shows field-level changes.
Decisions with different supporting evidence or replacements for existing residual ratings start unchecked. When either decision contains a residual rating, the preview shows the current result and the result of applying the returned decision to the open assessment. **Adopt** copies the selected
treatments, including rationale and residual ratings, in one undoable edit. The other
decisions remain available for review. The loader checks the file structure and analysis ID.

Validation: 2,112 frontend tests (7 new); typecheck, style lint and build passed. Browser
evidence under `artifacts/review-response-2026-09-21/`. Out of scope, deliberately: merging
content edits (those keep the existing import-with-confirm replace), signatures/identity,
and any server component.

## Default risk model for new analyses delivered

**Reports → Risk matrix → Default for new analyses** closes the twice-deferred gap. The
default is captured from an analysis (never hand-built a second time): with a custom model
in force, **Use this analysis's model** stores a deep copy on the device — mirrored on the
Settings page with a Clear action — and every analysis created afterwards starts on it via
the single `createProject` funnel. An absent default, or the ISO default itself, writes
nothing, so untouched projects keep their exact fingerprints; clearing the default changes
nothing retroactively; per-project edits after creation stay per-project.

Validation: 2,114 frontend tests (2 new); typecheck, style lint and build passed. Browser
evidence under `artifacts/default-risk-model-2026-09-22/`.

## Distribution: auto-updater and release pipeline delivered

Settings gained **Software updates**: a manual check that downloads, verifies (against the
build-embedded public key) and installs an update, then relaunches — no background polling,
every failure a plain sentence (dev browser, no release yet, network error). The updater
keypair was generated (public key in `tauri.conf.json`, private key git-ignored with rotation
documented), `createUpdaterArtifacts` is on, and `release.yml` produces signed, notarized
macOS + Windows installers and the `latest.json` manifest on `v*` tags, with the required
secrets listed in `docs/release.md`. Until the first tagged release exists the updater
truthfully reports no update — the credential setup (Apple Developer, optional Windows
certificate) is the only remaining, user-owned step.

Validation: 2,115 frontend tests (1 new); typecheck, style lint, build and cargo checks
passed. Evidence under `artifacts/distribution-2026-09-22/`.

## Vendor platform packs delivered

The Threat library gained a **Platform packs** tab: curated Horizon Robotics (Journey-series
ADAS compute platform, model toolchain & signing pipeline) and D-Robotics (RDK developer
kits, RDK-based mobile robot) asset/threat templates, grouped per vendor behind an honesty
note. Placement is deliberate: platform templates live outside the automatic matcher, so
vendor content enters an analysis only through an explicit add — a guard test pins that
`templateFor` never resolves a platform template. Vendor facts stay at the level of public
product material; no security feature of the platforms is asserted, and mitigations read as
recommended controls. The 23 rated platform attack paths carry the same fingerprint pinning
and shape invariants as the built-in catalog (23 paths × 5 metrics, one anchor per pack), and
`draftAssetFromTemplate` is now the single instantiation path shared by both sources.

Validation: 2,126 frontend tests (11 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/platform-packs-2026-09-25/`. Next in this
direction: architecture (DFD) starter templates writing the still-unused
`Architecture.template` provenance field, and BOM presets feeding advisory monitoring.

## Platform architecture starters delivered

The Platform packs tab gained **Architecture starters**: complete DFD starting points — a
Journey-class ADAS domain controller (sensor suite, perception compute and model store, TCU,
gateway, chassis control, HMI, diagnostics, update and fleet backends) and an RDK robot
reference platform (sensors, RDK compute with model/map store, drive controllers, teleoperation
and fleet links, development interface, independent safety stop). Applying mints a fresh
diagram with provenance stamped into the previously-unused `Architecture.template` field (the
card shows **Current diagram source** when it matches); a non-empty diagram asks for
confirmation naming what is replaced, and TARA records are never touched. Honesty is pinned by
tests: starters ship no element security profiles (modeled controls are the analyst's claims),
and flows are marked authenticated only where the protocol authenticates by construction —
raw sensor links, in-domain CAN and SSH stay unauthenticated so the rule pack's warnings
surface as the honest starting gaps.

Validation: 2,131 frontend tests (5 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/platform-architectures-2026-09-25/`. Next in this
direction: BOM presets seeding supplier/purl-ready components for advisory monitoring.

## Platform BOM presets delivered

Phase 3 of the vendor integration: each platform pack carries a **Bill of materials** preset
in the Threat library — supplier-attributed inventory entries for the platform stack (Journey
compute, firmware and toolchain; RDK board, firmware, Ubuntu-based system image and ROS 2
stack). **Seed N components** runs through the existing permission-gated, audited inventory
path (`addBomComponent`: `manageInventory`, audit `component.added`, source `platformPack`)
and is idempotent via stable refs. Honesty is structural: preset entries carry identity only
— every seeded version is the literal `unpinned` and no purl/cpe ships, so the OSV advisory
monitor engages exactly when an analyst pins real package coordinates (the Operations card
counts only purl-carrying components, verified in the browser).

Validation: 2,135 frontend tests (4 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/platform-bom-presets-2026-09-25/`.

## Starter ↔ asset linking delivered

Phase 4 of the vendor integration: platform starter elements now connect to pack assets in
the analysis through the existing `element.assetId` link — the one the element editor's
picker writes, canvas search indexes and deletion impact assessment consumes. Both orders
work: applying a starter links its mapped elements to same-named assets already in the
analysis (exact template names only, reported in the toast), and adding a platform asset
links any matching unlinked elements of the current diagram (scoped to that diagram's own
starter via its provenance). Linking never creates or mutates assets, and a guard test fails
the suite if a template stops naming a real pack asset.

With this, the four planned integration phases are complete: platform packs (asset/threat
templates), architecture starters (with provenance), BOM presets (supplier-attributed
inventory feeding advisory monitoring once package URLs are pinned), and starter ↔ asset
linking.

Validation: 2,139 frontend tests (4 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/starter-asset-linking-2026-09-25/`.

## Homologation pack delivered

Phase 5 of the improvement plan. The coverage matrix gained two document-level rows for
China's mandatory standards — **GB 44495-2024** (vehicle cybersecurity technical
requirements, in force for new type approvals since 2026-01-01; state derived from the
TARA's own completeness) and **GB 44496-2024** (software update, honestly out of scope with
its SUMS boundary named) — and Reports → Coverage plus section 9 of the Markdown, DOCX and
JSON reports gained a **UN R155 Annex 5 mapping**: the annex's seven areas in both parts,
matched keyword-wise against recorded threat scenarios (Part A) and registered controls
(Part B), advisory only. Citations stay at annex-part and area level, no annex category text
is reproduced, the GB row says clause-level mapping requires the licensed standard text, and
nothing anywhere claims compliance.

Validation: 2,145 frontend tests (6 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/homologation-pack-2026-09-25/`.

## Device-local control library delivered

Phase 6, closing the thrice-deferred gap: recurring controls are now reusable across
analyses. The controls register gained **Save to library** per control; the Threat library
gained a **Control library** tab with **Add to analysis** (create-or-reuse on the registry's
normalized title) and per-entry removal; Settings mirrors the count with Clear. Honesty by
design: the library is device-local (localStorage, like the feasibility method and default
risk model), carries title and description only — a control's status and owner are
per-project, evidence-backed state — and adding from it always creates a *proposed* control.

Validation: 2,151 frontend tests (6 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/control-library-2026-09-25/`.

## GSN assurance case delivered

Phase 7, closing the deferred assurance-case item: Reports gained an **Assurance case**
view deriving a goal-structure argument from records the analysis already holds — the root
goal decomposes through the threats above the project's threshold (decision contexts;
reduce decisions into control goals supported by sealed-evidence solution nodes via the
existing evidence resolver) and through the recorded cybersecurity goals and claims
(accepted claims supported, drafts undeveloped). Every node is derived, undeveloped nodes
are shown, retained risks argue as explicit decisions, and sealed outcomes travel unedited.
The view offers stats pills and **Export Markdown**; no diagram renderer (zero-dependency
posture) and no stored state — the Assurance workbench remains the authoring surface.

Validation: 2,157 frontend tests (6 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/gsn-assurance-case-2026-09-25/`.

## Diagram drafts delivered

Phase 8: the Architecture view's design mode gained **Draft assets…** — a checklist modal
proposing one asset draft per unlinked element, each row naming its source honestly (a
platform pack template where the diagram's starter maps one, the built-in catalog via the
keyword matcher, or "Generic ECU draft" when nothing matches). Confirming stages the
selection as real assets in the chosen item and links mapped elements, in one undo-able
edit; drafts carry the Threat library's staged damage/threat semantics, and nothing is
inserted without the explicit confirmation.

Validation: 2,160 frontend tests (3 new); typecheck, style lint, build and cargo checks
passed. Browser evidence under `artifacts/diagram-drafts-2026-09-25/`.

## Advisory breadth delivered

Phase 9, closing the last deferred monitoring gaps. Operations → Imports gained a
**Live fetch — NVD** card: BOM components carrying a CPE are queried sequentially against
the NVD CVE feed (first 50 records each; no API key — rate-limit refusals surface as honest
per-CPE errors), mapped into the generic advisory shape and sealed through the existing
import path, with a new CPE correlation arm in the advisory matcher (`BomComponent.cpe`).
The OSV transport now follows `page_token` (up to three pages per purl) and merges the pages
server-side, so long package histories are no longer silently truncated at the first page.

Validation: 2,164 frontend tests (4 new) and 19 Rust tests (3 new); typecheck, style lint,
build and cargo checks passed. Browser evidence under `artifacts/advisory-breadth-2026-09-25/`.
