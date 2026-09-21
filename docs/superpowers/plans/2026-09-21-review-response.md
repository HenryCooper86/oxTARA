# Review Response Implementation Plan

**Goal:** Load a returned project package, diff the reviewer's treatment decisions against the
current analysis, adopt selected ones in one undo-able edit.

**Spec:** `docs/superpowers/specs/2026-09-21-review-response-design.md` · Gates before commit.

| File | Responsibility |
|---|---|
| `src/lib/review-exchange.ts` (+test) | transient baseline, decision diff, adopt |
| `src/components/builder/ReviewResponsePanel.tsx` | load + checkbox list + adopt |
| `src/components/builder/RiskRegister.tsx` | panel above AssessmentChanges in changes mode |

Commits: `docs(tara): design and plan the review response increment` ·
`feat(tara): load a review response and adopt its treatment decisions` ·
`docs(tara): record review-response delivery evidence`.
