# Assessment worksheet verification — 7 September 2026

Every item, asset, damage scenario, threat scenario and attack path now carries a stable
`IT/AS/DS/TS/AP-nnn` reference shown in the editors, the risk register, the CSV export, both
report formats and global search. Damage scenarios and attack paths accept an optional rating
rationale, filterable in the register and printed in the CSV and reports. The five feasibility
metrics on an attack-path row are now editable in place, and the threat/attack-path modals no
longer discard fields they do not display.

## Gates (HEAD `14e3155`)

- `npx tsc --noEmit` — clean.
- `npm run lint:styles` — "Styles OK."
- `npm run test:run` — 85 files / 1,742 tests passed (baseline before this branch: 84 files /
  1,704 tests).
- `npm run build` — production build succeeded (only the pre-existing chunk-size advisory).

## Browser walkthrough

Vite dev server, Chrome, browser (localStorage) persistence. Exercised against the "Zonal Gateway
Reference TARA" project created in an earlier session before this feature, so opening it also
exercised the load-time reference migration.

1. `01-analysis-asset-refs-and-no-rationale-pills.jpg` — AS-001 on the asset header, DS-001/DS-002
   on damage rows, TS-001/TS-002 on threat heads, warning "No rationale" pills on both damage rows.
   References were assigned on open by the migration, without any edit.
2. `02-threat-expanded-inline-feasibility-selects.jpg` — AP-001/AP-002 rows with the five inline
   feasibility selects, the "1 = very low feasibility · 5 = very high" note, and "No rationale"
   pills.
3. `03-inline-metric-changed-risk-updated.jpg` — changed AP-001 Elapsed time 3 → 5 via the inline
   select; the row went from "AF 3 · risk 3" to "AF 4 · risk 4" (this store's feasibility method is
   "average") with no modal opened.
4. `04-path-modal-feasibility-rationale-field.jpg` — Edit attack path modal showing the new
   "Feasibility rationale" text area and its hint.
5. `05-path-row-rationale-saved.jpg` — after saving, the row shows "Rationale …" and the warning
   pill is gone; AP-002 still shows "No rationale".
6. `06-threat-renamed-status-preserved.png` — set TS-001 status to "Needs investigation", renamed
   the threat through the modal; status and the Justification field survived the rename. Before
   this branch the modal dropped status/justification/attackMethod/architectureSource on save.
7. `07-register-refs-and-rationale-gaps.jpg` — register rows show TS-/AP- chips; a "No feasibility
   rationale" note in warning colour sits under the Initial pill for AP-002/AP-003; the toolbar
   shows a "Needs rationale (2)" checkbox.
8. `08-register-needs-rationale-filter.jpg` — checkbox on: 2 of 3 rows shown.
9. `09-register-search-ap-1.jpg` — query "ap-1" finds exactly AP-001 (1 of 3 rows).
10. `10-register-export-toast.jpg` — "Export visible CSV" completed with the "Risk register
    exported" toast. See the CSV limit below.
11. `11-global-search-ap-1.jpg` — ⌘F "ap-1": AP-001 is the first result, shown with its chip.
12. `12-reports-engineering-edition.jpg` — Report Studio on the Engineering edition.
13. `13-report-engineering-detail-tables.png` — damage table
    (Ref/Damage scenario/S/F/O/P/Impact/Rationale) and per-threat attack-path tables
    (Ref/Attack path/Vector/ET/SE/KI/WO/EQ/AF/Impact/Risk/Rationale), with references, risk pills,
    rationale text, and "No rationale" gaps where rationale is absent.

## Limits

- Rationale is not enforced anywhere; it is surfaced in the register and reports but is never a
  readiness or report-publication gate.
- References are system-assigned and not editable; there is no user-defined numbering.
- Native (Tauri) app, native save dialogs and packaging were not re-run for this task; the desktop
  data directory was not touched.
- The CAL table remains transcribed and unverified against the licensed standard (pre-existing,
  unrelated to this increment).
- The browser-sandboxed CSV download did not land in `~/Downloads` during the walkthrough (the
  export toast confirmed completion — screenshot 10 — but the file present there afterward was an
  older export with the old columns). The new CSV columns ("Feasibility rationale", "Impact
  rationale", "Record ref", "Threat ref") are verified by unit tests in `risk-register.test.ts`,
  not by inspecting a downloaded file.
- Cosmetic: in the report attack-path table the "IMPACT" header text runs into "RISK" because that
  column is 30px wide; the data cells are unaffected. Deferred to final review.
