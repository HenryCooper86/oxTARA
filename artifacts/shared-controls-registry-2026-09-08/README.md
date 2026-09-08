# Shared controls registry verification — 8 September 2026

A cybersecurity control is now a project-wide record (`project.controls`) that threats link to
(`threat.controlLinks`), instead of a record inside each threat. One control, one status, one
owner, one `MT-nnn` reference, however many threats rely on it. The migration runs at the storage
boundary on first open and merges exact-title duplicates; **Analysis → Risk register → Controls**
lists one row per control with the threats it covers, plus New / Merge into… / Delete.

## Verification

- `npx tsc --noEmit` — clean.
- `npm run lint:styles` — "Styles OK."
- `npm run test:run` — 95 files / 1,915 tests passed (baseline before this branch: 95 files /
  1,867 tests; the legacy `mitigations.test.ts` was folded into `controls.test.ts`).
- `npm run build` — production build succeeded.

## Browser walkthrough

Vite dev server, Chrome, browser (localStorage) persistence, feasibility method "average". The
project "Zonal Gateway (colleague copy)" was stored in the pre-registry shape (string and record
mitigations under each threat) and was opened for the first time on the final commit, so the
storage-boundary migration ran for real. Selects were driven through their native setter plus a
`change` event; `window.confirm` was stubbed to capture its text and return true; everything else
is the real app.

1. `01-threat-card-migrated-controls.jpg` — TS-001 after first open: five migrated controls
   MT-001…MT-005, each with its reference, status select and owner field; "Add control" button.
2. `02-add-control-suggestions.jpg` — "Add control" with "secure" typed: the suggestion list shows
   MT-006 "Secure boot with fused keys" (linked so far only from TS-002) with its status.
3. `03-linked-existing-control-shared-badge.jpg` — after picking it: MT-006 is now on TS-001 too
   and reads "shared · 2 threats". No copy was made; the registry still holds one MT-006.
4. `04-controls-view-threats-column-new-control.jpg` — Controls view: one row per control, the
   Threats column with jump references (MT-006 → TS-001, TS-002), "New control" created MT-010
   "Fuzz testing of filter rules" shown as "Unlinked" (toast "Added Fuzz testing of filter rules").
5. `05-status-change-in-register.jpg` and `05b-status-propagates-to-both-threat-cards.jpg` —
   MT-006 set to Implemented in the register (summary 9 proposed / 1 implemented); both threat
   cards show the same row as Implemented because it is one record.
6. `06-merge-into-source-retired.jpg` — "Merge into…" MT-005 → MT-004: MT-005 disappears, MT-004
   keeps TS-001 once (duplicate link dropped), toast "Merged MT-005 into MT-004".
7. `07-delete-linked-control-after-confirm.jpg` — Delete on MT-006 (linked from two threats):
   confirm text "Delete MT-006 Secure boot with fused keys? It will be unlinked from 2 threat
   scenarios: TS-001, TS-002." — after confirming, 8 rows remain and both threats lost the link.
8. `08-report-controls-appendix.jpg` — Report Studio, engineering edition: per-threat control
   lines and the "Controls" appendix (Ref · Control · Status · Owner · Threats), MT-010 "Unlinked".
9. `09a-search-control-hit.jpg` and `09b-search-opens-controls-row-highlighted.jpg` — ⌘F
   "Deny-by": a CONTROLS group with MT-001 and its threat reference; choosing it opens the
   register in Controls mode with the row outlined.
10. `10-baseline-comparison-control-record.jpg` — a baseline sealed, then MT-001 set to Planned:
    "Changes since baseline" shows exactly one changed record, "MT-001 · Controls registry ·
    Control changed · View 1 field", and no threat-level change.

Also exercised without a screenshot: the dashboard tiles read 86% / 0 treatment gaps for a project
still stored in the old shape (the per-project metadata is derived through the storage boundary);
after one control search hit, closing and reopening the register through its toggle returns to
"All assessments" with no stale highlight; the migration is idempotent on a second open.

## Intended one-time effects

- The migration rewrites every threat scenario (`controlLinks` replaces `mitigations`), so the
  report fingerprint of every project with threat scenarios changes on first open and an approved
  report returns to "needs review" once. The reference project's fingerprint was
  `fp1-fd7da8324d478a4f` before this branch (see the configurable-risk-model evidence) and is
  `fp1-787273b03ef9a918` after migration and the walkthrough edits; the one-time move is pinned by
  a test, and a second pass leaves the value unchanged.
- A baseline sealed before the upgrade compares cleanly afterward, including one sealed while
  mitigations were still bare strings: `compareAssessmentBaseline` normalises both sides through
  the same migration before diffing, and a bare-string legacy mitigation now gets a deterministic
  id (`ctl_` + a hash of the threat id and normalised title) instead of a fresh random one, so the
  baseline and the migrated, persisted live project agree on control ids without ever having been
  saved together. `src/lib/assessment-changes.test.ts` proves this for a string-legacy baseline
  compared twice in a row: `[]` both times. The fingerprint move above is the only one-time effect.
- Merged duplicates lose their MT numbers; the survivor keeps its number and its evidence links.
  Numbers are never reused.
- AI-evidence `snapshotFingerprint`s recorded before this change are still accepted: `evidenceReviewStatus`
  matches a stored hash against either the current or the pre-change renderer, so an accepted record
  does not spuriously flip to "edited" just because the fingerprint renderer changed underneath it.
