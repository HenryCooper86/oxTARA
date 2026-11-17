# Beginner Experience Implementation Plan

**Goal:** Help first-time users practice, identify the next task, and understand terminology without leaving their work.
**Architecture:** Extend current training creation and navigation. Keep practice state separate from engineering data. Add explicit action metadata to the existing task resolver and reuse editor forms.
**Tech stack:** React, TypeScript, CSS, Vitest, existing browser DOM harness.
**Spec:** `docs/superpowers/specs/2026-11-17-beginner-experience-design.md`.

## Constraints and review focus

- Retain domain records, ratings and approval semantics.
- Training progress is per project/version, survives reopening, and handles unavailable/malformed storage.
- Missing/deleted targets must not open unrelated records.
- Editor requests are consumed once, including repeated actions and project switches.
- Forms retain focus management and cancel semantics; help is keyboard accessible.

## Tasks

- [x] Add failing tests for practice targets/progress and explicit next-task actions.
- [x] Implement `training-walkthrough` model, panel, first-use Home choices and Shell integration.
- [x] Add action labels/metadata to `guided-next-task`, connect TARA to existing editor forms, and test exact-target/cancel behavior.
- [x] Add shared contextual explanations beside guided stages and boundary/asset/damage/threat/path/treatment forms.
- [x] Run focused tests, full frontend checks and browser DOM interaction checks; obtain fresh code review.
Delivery: commit and push main with configured human identity and no attribution trailers, then verify remote state.

## Verification ledger

- Added a six-step practice walkthrough with pause/resume/restart and per-project/version local progress. Stable target IDs are captured separately from assessment records; removed targets are unavailable rather than substituted.
- First-use Home offers practice and an independent real assessment. Existing portfolios retain their training entry point.
- Guided actions open the relevant boundary, asset, damage, threat, path, control or treatment editor; requests are consumed once and scoped to the project. Shared expandable explanations retain professional terms alongside meaning, purpose and examples.
- Regression tests were observed failing before implementation. Final checks: 145 Vitest files / 2,525 tests passed; production build and style lint passed; browser DOM checks passed for exact form targets, autofocus, cancellation, repeated actions, control creation, practice navigation, progress persistence and unchanged assessment records.
- Review identified positional practice targets and missing-control guidance under verified policy. Both were fixed, covered by regression tests and re-reviewed without new blocking findings.
- Live visual layout, screen-reader delivery and print pagination remain unverified. Practice panel is outside workspace scroll geometry and excluded from print.
- ESLint: 0 errors, 178 preexisting warnings. No runtime dependency or project schema changes.
