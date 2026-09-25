# Homologation Pack Implementation Plan

**Spec:** `docs/superpowers/specs/2026-09-25-homologation-pack-design.md`

| File | Responsibility |
|---|---|
| `src/lib/annex-mapping.ts` (+test) | Annex 5 area data, keyword matcher, derived rows + qualifier |
| `src/lib/standards-coverage.ts` | GB 44495-2024 / GB 44496-2024 document-level rows |
| `src/views/Reports.tsx` | Coverage tab: Annex 5 mapping panel under the matrix |
| `src/lib/reporting.ts` / `report-docx.ts` / `components/ReportDocument.tsx` | report section 9 subsection in MD / DOCX / in-app; JSON package field |

Commits: docs plan (with the phase plan) · `feat(tara): map analyses against UN R155 Annex 5 and the Chinese GB standards` · docs evidence.
