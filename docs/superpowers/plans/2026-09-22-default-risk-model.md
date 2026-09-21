# Default Risk Model Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-22-default-risk-model-design.md`

| File | Responsibility |
|---|---|
| `src/lib/risk-model.ts` (+test) | `applyDefaultRiskModel(project, default)` pure helper |
| `src/lib/store.tsx` | LS-persisted `defaultRiskModel` state, setter, applied in `createProject`, on AppCtx |
| `src/views/Reports.tsx` | "Default for new analyses" card under the matrix editors |
| `src/views/Settings.tsx` | default summary + Clear row |

Commits: docs plan · `feat(tara): carry an organisation default risk model into new analyses` · docs evidence.
