# Starter ↔ Asset Linking Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-25-starter-asset-linking-design.md`

| File | Responsibility |
|---|---|
| `src/lib/platform-catalog.ts` (+test) | `assetTemplate` on template elements; `resolveAssetId` param on `applyArchitectureTemplate`; `linkAssetIntoArchitecture` helper; `assetTemplate`-names-a-real-asset guard |
| `src/views/Library.tsx` | apply-starter resolves existing assets; add-asset links matching elements; toasts report link counts |

Commits: docs plan · `feat(tara): link platform starter elements to pack assets in the analysis` · docs evidence.
