# Platform BOM Presets Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-25-platform-bom-presets-design.md`

| File | Responsibility |
|---|---|
| `src/lib/types.ts` | `BomSource` gains `"platformPack"` |
| `src/lib/platform-catalog.ts` (+test) | `BomPresetComponent` data per pack, `seedPlatformBom` idempotent producer over `addBomComponent`, honesty/shape/permission tests |
| `src/views/Library.tsx` | per-pack "Bill of materials" block: governance-gated Seed button, added/skipped toast |
| `src/views/ContinuousOperations.tsx` | monitoring card copy admits seeding/adding (not just document import) as the purl path |

Commits: docs plan (with the phase plan) · `feat(tara): seed supplier-attributed product BOMs from platform packs` · docs evidence.
