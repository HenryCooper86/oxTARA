# Portfolio clarity and practice reliability implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement and verify the tasks in this session.

**Goal:** Make Home distinguish working assessments, synthetic practice and unknown counts, and preserve practice when storage fails.

**Architecture:** Pure metadata summary/filter helpers feed the existing Dashboard. A small memory fallback in the existing practice persistence helpers retains failed writes by project/version. Typed DOM fixtures join the existing compiler gate.

**Tech Stack:** Existing React, TypeScript, Vitest and isolated browser DOM harness; no new dependencies.

**Spec:** `docs/product/2026-11-17-product-gaps.md` (First increment design).

## Global constraints

- Preserve project data, risk calculations, approval semantics and offline desktop architecture.
- Training records never contribute to working assessment totals.
- Search/filter affects the visible list only. Missing counts must not imply zero.
- Practice state remains separate from assessment data, isolated by project/version.
- Commit with the configured human author and no co-author trailers; push main after checks and review.

## Review focus

- Mixed, practice-only and empty portfolios must explain what the totals cover.
- Partially missing, invalid and explicit-zero counts must remain distinguishable.
- A filter with no matches must provide a clear reset and must not change the totals.
- Failed reads/writes followed by navigation, rename, version change and storage recovery must retain the correct practice state.
- No fixture typecheck exclusions or weakened compiler options to hide failures.

## Task 1: Honest, searchable portfolio

- [x] Add failing regression tests for training exclusion/marker propagation, unknown/partial/zero totals, unassessed attention and search/type/attention filters.
- [x] Carry `Project.trainingExample` into optional `ProjectMeta.trainingExample`; create pure `src/lib/portfolio.ts` summary, status and filter helpers with tests.
- [x] Update Dashboard to label practice rows, show assessment-only totals and unassessed attention, add accessible search/filter/reset and no-results states. Preserve existing open/import/export/delete actions.
- [x] Run portfolio/Dashboard tests and relevant engine tests; add actual search/filter interactions to the DOM fixture.

## Task 2: Durable session practice and verification gate

- [x] Reproduce lost progress and renamed targets with failed localStorage writes; verify project/version isolation and retry after storage recovery.
- [x] Preserve unsaved progress and targets in scoped memory; derive storage notice from both writes so a target save cannot hide a failed progress save.
- [x] Exercise failure, navigation and recovery in the existing onboarding DOM fixture.
- [x] Add `scripts/fixtures` to TypeScript inputs and fix any genuine fixture typing errors.

## Completion

Implementation finding: the actual attention-filter check exposed stale metadata after rapid create/open transitions. Added real AppProvider regressions at both persistence boundaries (eight failures before the fix). Extend Task 1 to flush before creation, refresh metadata after open flush, and keep the current project on flush failure. Preserve sequence guards and the default-method capture at the start of creation.

- [x] Run full unit suite, production build, style lint, DOM harness, ESLint and whitespace check (ESLint after harness cleanup).
- [x] Obtain independent whole-change code review, address material findings, record results in the gap review.
Publication: commit and push to main after these gates; the final response records the commit and remote verification.

Final review: failed-read practice recovery and reset-focus findings were reproduced with failing regressions and fixed. Final verification: 147 files / 2,545 tests; browser DOM harness; build/typecheck; styles; ESLint (zero errors, 178 existing warnings). No deferred review findings. Live/native, broader concurrency and domain-assurance limitations remain in the product review.
