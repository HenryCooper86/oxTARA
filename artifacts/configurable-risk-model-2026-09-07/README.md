# Configurable risk model verification — 7 September 2026

A project can now carry its own 5×5 risk matrix and acceptance threshold. Absent means the
ISO/SAE 21434-style default (today's matrix, risk values up to 2 acceptable); the field is written
only when the model differs from the default and deleted on reset. **Reports → Risk matrix** is the
editor; every risk value, treatment population, readiness gate, register state, claim sentence and
report follows the project's model.

## Verification

- `npx tsc --noEmit` — clean.
- `npm run lint:styles` — "Styles OK."
- `npm run test:run` — 95 files / 1,856 tests passed (baseline before this branch: 93 files /
  1,818 tests).
- `npm run build` — production build succeeded.

## Browser walkthrough

Vite dev server, Chrome, browser (localStorage) persistence, feasibility method "average" (an
app-wide setting, unchanged by this increment). The reference project has three attack paths: two
at feasibility 4 / impact 5 (High by default) and one at feasibility 2 / impact 5 (Medium by
default). Cell and threshold values were changed through the real selects; nothing was stubbed.

1. `01-risk-matrix-default-read-mode.jpg` — Risk matrix tab in read mode: heatmap with path counts,
   caption "ISO/SAE 21434 default · acceptable up to low (2)", "Edit risk model" button. Analysis
   fingerprint `fp1-fd7da8324d478a4f`.
2. `02-risk-register-before-default-model.jpg` — Risk register under the default: High, High,
   Medium; all three "Needs decision" (3 need a decision).
3. `03-edit-mode-af4-impact5-critical-threshold-medium.jpg` — Edit mode: every cell a 1–5 select
   tinted by its draft value, "Acceptable up to" select, warning line. Feasibility 4 / impact 5
   raised from High to Critical; threshold set to medium (3). Save enabled (valid, changed).
4. `04-saved-custom-caption-toast-fingerprint-changed.jpg` — After Save: caption "Custom matrix ·
   acceptable up to medium (3)", toast "Risk model updated — every risk value now follows it", the
   two paths in that cell now shown as Critical, fingerprint changed to `fp1-b764f611734e52e5`
   (an approved report would return to "needs review").
5. `05-risk-register-after-custom-model.jpg` — Risk register re-rated: the two High rows are
   Critical and still "Needs decision"; the Medium row is now "Within threshold"; 2 need a decision.
6. `06-assurance-readiness-treatment-0-of-2.jpg` — Assurance workbench: treatment 0/2 (was 0/3),
   "2 of 2 attack paths above the acceptable-risk threshold need an avoid, reduce, share or retain
   decision", goal-coverage gate names the one threat scenario above the threshold.
7. `07-treatment-panel-two-critical-paths.jpg` — Treatment tab lists the two Critical paths ("risk
   5") with the decision form.
8. `08-report-executive-summary-derived-threshold-callout.jpg` — Report Studio: decision callout
   "1 scenario above the acceptable risk threshold (risk value > 3) requires treatment review" and
   claim C-002 "1 threat scenario is above the acceptable risk threshold (risk value > 3); it
   requires an explicit treatment decision." Both derived from the project's threshold.
9. `09-report-risk-posture-custom-risk-model-table.jpg` — Section 03 prints the "Risk model" block:
   "Custom matrix · acceptable up to medium (3)" and the 5×5 table (AF rows × impact columns) with
   the edited Critical cell at AF 4 / impact 5.
10. `10-reset-to-default-toast-original-fingerprint.jpg` — Edit → "Reset to ISO/SAE 21434 default"
    → Save: caption back to the default, toast "Risk model reset to the ISO/SAE 21434 default", the
    `riskModel` field removed and the fingerprint back to the original `fp1-fd7da8324d478a4f`.

Also exercised without a screenshot: a non-monotonic draft (feasibility 1 / impact 1 raised to 3)
shows "Row 1, column 2 is lower than the cell to its left." in a `role="alert"` line and disables
Save; Cancel discards the draft and returns to read mode.

## Intended one-time effects

Saving a custom model changes `reportFingerprint` (approved report → needs review) and the baseline
comparison lists "Risk model" under project scope for every path row, flagging recorded decisions
for review. Projects that never set a model are byte-for-byte unchanged: same fingerprint, same
baselines, no migration.
