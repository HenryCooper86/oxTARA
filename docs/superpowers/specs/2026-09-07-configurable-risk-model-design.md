# Configurable risk model — design

Date: 2026-09-07. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Follows the assessment-worksheet,
project-file-exchange and structured-mitigations increments.

## 1. Goal

Let a project carry its own risk matrix and acceptance threshold, so an organisation's rating
policy can be applied, travels with the exported file, and is printed in the report that was
computed with it. A project that never sets one behaves exactly as today.

Success: an engineer changes one matrix cell or the threshold, every risk value, treatment
population, readiness gate, register state and report follows immediately and consistently, and a
colleague opening the exported file sees the same numbers.

## 2. Scope

1. **Record.** `project.riskModel?: RiskModel` with
   ```ts
   export type AcceptableRiskMax = 1 | 2 | 3 | 4;
   export interface RiskModel {
     /** [feasibility - 1][impact - 1] → risk value. Non-decreasing along both axes. */
     matrix: RiskValue[][];
     /** Risk values ≤ this are acceptable; above it require a treatment decision. */
     acceptableMax: AcceptableRiskMax;
   }
   ```
   Absent means the ISO/SAE 21434-style default (today's matrix, threshold 2). The field is
   written only when the model differs from the default and deleted when reset, so untouched
   projects keep their fingerprints and baselines.
2. **Engine threading.** `riskValue`, `isRiskAcceptable`, `attackPathRisk`, `threatRisk`,
   `residualRisk` and `recordedResidualRisk` take a trailing `model: RiskModel = DEFAULT_RISK_MODEL`.
   Every project-level function derives `riskModelOf(project)` once and passes it down; every
   component call site passes `riskModelOf(project)` / `riskModelOf(app.current)`. No caller is
   left on the default when a project is in scope.
3. **Editor.** Reports → Risk matrix tab gains "Edit risk model": each cell is a 1–5 select, a
   threshold select "Acceptable up to", Save / Cancel / "Reset to ISO/SAE 21434 default".
   Validation blocks a non-monotonic matrix with a plain sentence. Saving is one undo-able edit
   ("Update risk model"). The heatmap keeps showing path counts per cell.
4. **Consumers.** Derived prose ("≤ 2", "> 2") reads the threshold; the Markdown methodology
   section and Report Studio print the project's matrix and threshold, marked "custom" when it
   differs from the default; `reportFingerprint` includes the model when present; the baseline
   comparison includes the model in the project scope group so a model change flags recorded
   decisions as possibly stale.

### Non-goals

- Moving the feasibility method (max vs average) from app settings into the project.
- Per-category impact weighting or a different impact aggregation.
- Organisation presets / an app-level default for new projects (a project can be duplicated via
  export/import to carry a model).
- Editing the CAL table (still transcribed and unverified; separate concern).

## 3. Modules

- `src/lib/types.ts` — `AcceptableRiskMax`, `RiskModel`, `Project.riskModel?`.
- `src/lib/risk-model.ts` (new, pure; imports only `./types`):
  - `DEFAULT_RISK_MATRIX: RiskValue[][]` (today's constant moves here) and
    `DEFAULT_RISK_MODEL: RiskModel = { matrix: DEFAULT_RISK_MATRIX, acceptableMax: 2 }`.
  - `riskModelOf(project: Pick<Project, "riskModel"> | null | undefined): RiskModel` — the
    project's model when present and valid, else the default.
  - `isDefaultRiskModel(model): boolean` — deep equality with the default.
  - `validateRiskModel(model: unknown): string | null` — 5 rows × 5 integers in 1..5,
    non-decreasing left→right in every row and top→bottom in every column, `acceptableMax` in 1..4;
    returns a sentence naming the first violation (e.g. "Row 3, column 2 is lower than the cell to
    its left.") or null.
  - `riskModelSummary(model): string` — "ISO/SAE 21434 default" or "Custom matrix · acceptable up
    to <name> (<n>)".
- `src/lib/engine.ts` — `RISK_MATRIX` removed in favour of `DEFAULT_RISK_MATRIX`; the six leaf
  functions gain the defaulted `model` parameter; `summarizeProject`, `projectReadiness`,
  `generateReport` derive the model from the project.
- `src/lib/treatment.ts`, `src/lib/reporting.ts`, `src/lib/risk-register.ts`,
  `src/lib/controls-register.ts`, `src/lib/assurance.ts`, `src/lib/canvas-overlays.ts` — pass
  `riskModelOf(project)`.
- `src/components/builder/AssetEditor.tsx`, `RiskRegister.tsx`, `AssessmentChanges.tsx`,
  `src/components/assurance/TreatmentPanel.tsx`, `GoalsPanel.tsx`, `src/components/ReportDocument.tsx`,
  `src/views/Reports.tsx` — pass the model at their call sites.
- `src/components/RiskModelEditor.tsx` (new) rendered inside the Risk matrix tab.
- `src/lib/reporting.ts` `reportFingerprint` — `...(project.riskModel ? { riskModel } : {})`.
- `src/lib/assessment-changes.ts` — project scope group gains `riskModel: project.riskModel`.
- `src/lib/assessment-diff.ts` — labels `riskModel: "Risk model"`, `acceptableMax: "Acceptable up to"`.

## 4. Editor behaviour

- Read mode (default): the existing heatmap, plus a caption `riskModelSummary(model)` and an
  "Edit risk model" button.
- Edit mode: the same 5×5 grid, each cell a `Select` 1–5 labelled `Feasibility <f>, impact <i>`,
  tinted by its current value; the count stays visible; a threshold `Select` with options
  "none (1)", "low (2)", "medium (3)", "high (4)"; a validation line; Save (disabled while
  invalid or unchanged), Cancel, Reset to default.
- Save: `app.mutateProject((p) => { if (isDefaultRiskModel(draft)) delete p.riskModel; else
  p.riskModel = draft; }, "Update risk model")` then a toast "Risk model updated — every risk value
  now follows it" (or "Risk model reset to the ISO/SAE 21434 default").
- The tab shows a one-line warning while editing: changing the model re-rates every attack path
  and demotes an approved report.

## 5. Effects and compatibility

- Projects without `riskModel` are untouched: no migration, same fingerprint, same baselines.
- Saving a custom model changes `reportFingerprint` (approved report → needs review) and the
  baseline comparison shows "Risk model" under project scope for every path row, with
  `decisionNeedsReview` set on recorded decisions. Both are intended and documented.
- Export/import: the package carries `project.riskModel`; import normalises nothing (an invalid
  stored model falls back to the default via `riskModelOf`, and the editor shows it as default).
- No Rust change.

## 6. Testing

- `risk-model.test.ts`: default equality, `riskModelOf` fallbacks (absent, invalid), validation
  messages for each rule, summary text.
- `engine.test.ts`: `riskValue`/`isRiskAcceptable` with a custom model; `projectReadiness`
  treatment population shifts when the threshold changes; `summarizeProject` risk counts follow a
  custom matrix; Markdown prints the custom matrix and threshold prose.
- `treatment.test.ts`, `reporting.test.ts`, `risk-register.test.ts`, `controls-register.test.ts`,
  `assurance.test.ts`, `canvas-overlays.test.ts`: one case each with a custom threshold or matrix
  proving the project's model is used, not the default.
- `assessment-changes.test.ts`: a model change flags recorded decisions and lists "Risk model".
- `reporting.test.ts`: fingerprint changes with the model, unchanged when absent.
- `RiskModelEditor.test.tsx`: static render of read and edit modes; validation sentence for a
  non-monotonic draft (pure helper).
- `ReportDocument.test.tsx`: methodology section shows the custom matrix and "custom" marker.
- Gates and a browser walkthrough (edit a cell, watch the register and report change, reset).
