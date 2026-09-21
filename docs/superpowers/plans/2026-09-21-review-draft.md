# Review Draft Implementation Plan

**Goal:** A deterministic whole-project findings list plus an optional AI summary paragraph
in a new Risk register tab — navigable, advisory, nothing inserted.

**Spec:** `docs/superpowers/specs/2026-09-21-review-draft-design.md`

**Global Constraints:** reuse existing populations (no second definitions); no stored fields,
fingerprint or gate changes; gates before commit.

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/project-review.ts` (+test) | findings, ordering, counts, deterministic narrative, AI narrative |
| `src/components/builder/RiskRegister.tsx` | `review` mode tab + panel |

Tasks: (1) lib + tests; (2) register tab; (3) gates + browser evidence + docs + commits +
push (`docs(tara): design and plan the review draft increment`,
`feat(tara): draft a whole-project review agenda in the risk register`,
`docs(tara): record review-draft delivery evidence`).
