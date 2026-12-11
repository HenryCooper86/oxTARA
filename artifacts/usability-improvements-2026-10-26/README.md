# First usability improvements — 26 October 2026

Implemented the first pass from the [usability review](../usability-review-2026-10-26/README.md).

## Result

- Home now reports missing treatment decisions using the same project-specific threshold and decision checks as the engineering workflow. Proposed controls no longer produce a false “Within threshold” badge. Recording decisions does not imply the initial risk is within threshold. Metadata without sufficient assessment information receives a neutral status.
- The portfolio statistic is “Decisions needed.” The active-project sidebar distinguishes decisions from control coverage gaps.
- The guided treatment action and the register's Record/Review decision actions open the existing treatment editor inside Analysis. The selected boundary, asset, attack path, and five-stage journey remain visible. Back returns to the assessment or register as appropriate.
- The treatment banner describes the current editing task instead of another path's global next action. Opening treatment from an incomplete analysis does not mark earlier stages complete.
- Seven underlying completion checks are labeled as checks, distinct from the five workflow stages. Remaining treatment decisions are stated as a count.
- Both initial and editable residual feasibility grids use full metric names. Residual guidance explains that blank ratings remain unassessed; a partial re-rating retains the other initial dimension and is recorded only with a saved decision and rationale.

Existing assessment calculations, acceptance thresholds, approval rules, and explicit Save behavior remain in use. Focused treatment reuses the existing session draft store; drafts remain unsaved until the engineer saves them.

## Verification

- `npm run test:run`: **134 files, 2,426 tests passed**.
- `npm run build`: passed, including TypeScript. Vite reports the existing mixed static/dynamic Tauri import warning and large-bundle warning.
- `npm run lint:styles`: passed.
- `git diff --check`: passed.
- Independent read-only review: no Critical or Important findings. The residual-label consistency finding was corrected; the subsequent focused-banner change was reviewed too.

Regression coverage includes proposed-control versus missing-decision counts; decisions versus initial-risk acceptance; custom thresholds; missing metadata; focused treatment selection; stale targets; assessment/register return destinations; cross-project scoping; and honest completion states while focusing treatment.

Live Chrome verification against the local frontend confirmed:

1. The existing reference's Home card shows six decisions needed, matching its register.
2. Record treatment decision opens the selected path inside Analysis.
3. Temporary rationale text survives Back to assessment and reopening treatment; it was then discarded without saving.
4. Opening a different path from the register shows the correct path, with no instruction naming a different path. Back to risk register returns correctly.
5. Residual feasibility controls show full labels. The temporary rating draft was discarded without saving.

No existing assessment records were intentionally changed during the live walkthrough. The native Tauri shell, file dialogs, screen-reader behavior, and narrow-window layout were not exercised in this pass. The local frontend preview is left open for review.

## Screenshots

Home now describes the unresolved decisions:

![Home with explicit decision counts](01-home.jpg)

Treatment stays in the Analysis workspace:

![Treatment inside Analysis with the selected path and a return action](02-treatment-in-analysis.jpg)

## Remaining audit work

Report task hierarchy, versioned worked examples, and a complete novice workflow trial with pilot engineers remain follow-up work. This pass improves the normal treatment path; it does not establish organisational process fit or usability through user testing.
