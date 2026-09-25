# Advisory Breadth Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-25-advisory-breadth-design.md`

| File | Responsibility |
|---|---|
| `src-tauri/src/lib.rs` | OSV `page_token` loop (≤3 pages, merged body per purl, pure helper + test); `fetch_nvd_advisories` (sanitize_cpes, cap 50, 1 s spacing, per-CPE errors); command registration |
| `src/lib/nvd-fetch.ts` (+test) | CPE eligibility, NVD→generic advisory mapping with CVSS severity fallbacks and `cpes` correlation |
| `src/lib/continuous-operations.ts` | `ParsedAdvisory.cpes` + generic parser reads it + matcher correlates by `BomComponent.cpe` |
| `src/views/ContinuousOperations.tsx` | "Live fetch — NVD" card mirroring the OSV card |

Commits: docs plan · `feat(tara): fetch NVD advisories and follow OSV pagination` · docs evidence.
