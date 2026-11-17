# Generated Threat Reading Plan

**Goal:** Help engineers work through generated threats and reach their existing assessments without losing their place.
**Design reference:** `docs/product/microsoft-workflow-comparison.md`.
**Architecture:** Independent read-state model keyed by project and stable threat identity, invalidated by finding fingerprints. Reuse existing canvas selection and TARA navigation. Keep read state separate from engineering data.

- [x] Add failing tests for reading state, changed findings, next-unread traversal, persistence and malformed storage.
- [x] Add read/unread filter, counts, explicit mark/read-next actions and imported-assessment links to Canvas Analyze.
- [x] Keep selection/inspector within filtered results; distinguish empty model from empty filters.
- [x] Verify DOM interactions, full tests, build and lint; obtain fresh review.
Delivery: commit and push main with human identity and no attribution trailers; verify remote.

Constraints: no copied upstream code/assets/templates, no rating/status/approval mutations, no project-schema changes. Local reading progress is not an approval record. Storage failure must leave session reading functional. Project switches and changed rule output must not inherit stale read state.

## Verification

- 146 test files / 2,528 tests passed; production build, style lint, diff whitespace checks and strict typecheck of the new DOM fixture passed. ESLint: 0 errors and 178 preexisting warnings.
- Browser DOM checks cover unread filtering/counts, visible selection and inspector alignment, empty-filter behavior, exact imported-assessment navigation, unchanged engineering records, persistence on reopening, project isolation, storage-failure session retention and keyboard focus when the queue is exhausted.
- Fresh review identified route-local fallback progress being lost after failed writes. Project-scoped session memory now preserves both progress and storage-failure feedback; the fix was re-reviewed without new important findings.
- Microsoft documentation and repository listing were read for workflow comparison. No upstream source, templates, assets, or product text were imported.
- Live visual review and screen-reader delivery remain unverified; automated DOM interaction testing is not a visual audit.
