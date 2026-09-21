# Distribution Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-22-distribution-design.md`

| File | Responsibility |
|---|---|
| `src-tauri/Cargo.toml` / `lib.rs` / `capabilities/default.json` | updater plugin + permission |
| `src-tauri/tauri.conf.json` | updater config (pubkey, endpoint), `createUpdaterArtifacts` |
| `src/lib/updater.ts` (+test) | browser-safe check wrapper |
| `src/views/Settings.tsx` | Software updates card |
| `.github/workflows/release.yml` | signed/notarized release build + latest.json |
| `docs/release.md`, `.gitignore`, README | secrets checklist, key handling |

Commits: docs plan · `feat(tara): wire the auto-updater and a signed release pipeline` · docs evidence.
