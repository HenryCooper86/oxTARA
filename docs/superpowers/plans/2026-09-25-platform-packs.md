# Vendor Platform Packs Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-25-platform-packs-design.md`

| File | Responsibility |
|---|---|
| `src/lib/platform-catalog.ts` (+test) | `PlatformPack`/`PLATFORM_PACKS` — Horizon Robotics & D-Robotics templates, pack-local keywords, mirrored invariants + fingerprint + templateFor guard |
| `src/lib/catalog.ts` | export `draftAssetFromTemplate(t, name?, description?)`; `draftAsset` delegates to it |
| `src/views/Library.tsx` | "Platform packs" tab: per-vendor sections, search, add-to-project via `draftAssetFromTemplate` |
| `src/lib/catalog.test.ts` | unchanged counts stay green (platform packs live outside `ASSET_TEMPLATES`) |

Commits: docs plan · `feat(tara): carry Horizon Robotics and D-Robotics platform packs into the threat library` · docs evidence.
