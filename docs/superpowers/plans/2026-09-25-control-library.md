# Cross-Project Control Library Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-25-control-library-design.md`

| File | Responsibility |
|---|---|
| `src/lib/control-library.ts` (+test) | `LibraryControl` (title/description/provenance only), sanitize, normalized-title upsert, LS key |
| `src/lib/store.tsx` | device-local library state, upsert/remove/clear actions on AppCtx |
| `src/components/builder/ControlsRegister.tsx` | "Save to library" per control row |
| `src/views/Library.tsx` | "Control library" tab: browse, add to analysis, remove |
| `src/views/Settings.tsx` | mirror row: count + Clear |

Commits: docs plan · `feat(tara): carry a device-local control library across analyses` · docs evidence.
