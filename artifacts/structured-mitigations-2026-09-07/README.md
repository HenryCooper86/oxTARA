# Structured mitigations verification — 7 September 2026

Every mitigation is now a control record with a stable `MT-nnn` reference, a status
(proposed/planned/implemented/verified/rejected), an optional owner and the attack paths it
addresses, instead of a bare string. **Analysis → Risk register → Controls** lists every
mitigation project-wide with inline status/owner editing, search, a status filter, summary counts
and CSV export.

## Verification

- `npx tsc --noEmit` — clean.
- `npm run lint:styles` — "Styles OK."
- `npm run test:run` — 92 files / 1,794 tests passed (baseline before this branch: 88 files /
  1,768 tests).
- `npm run build` — production build succeeded.

## Browser walkthrough

Vite dev server, Chrome, browser (localStorage) persistence. The two projects already in the
browser store were created before this branch and held string mitigations, so opening one
exercised the storage-boundary migration for real. The CSV download anchor was stubbed in-page to
capture the file text (browser sandbox); everything else is the real app.

1. `01-threat-card-migrated-mitigations.jpg` — TS-001's five former string mitigations open as
   records MT-001…MT-005, each with a status select ("Proposed"), an owner field, an edit pencil
   and remove.
2. `02-inline-status-and-owner.png` — MT-001 set to "Implemented" via the inline select and owner
   "Platform team" typed inline; both saved without a modal.
3. `03-mitigation-modal.jpg` — Edit mitigation modal: title, description, owner, and "Addresses
   attack paths" listing the threat's own paths with AP-001/AP-002 references.
4. `04-modal-linked-attack-path.png` — AP-001 ticked before Save.
5. `05-controls-view.jpg` — Analysis → Risk register → Controls: per-status summary (8 Proposed, 0
   Planned, 1 Implemented, 0 Verified, 0 Rejected), 9 rows with MT/TS references, threat risk
   pills, inline status/owner, "1 linked attack path" on MT-002.
6. `06-controls-search-mt-1.jpg` — search "mt-1" → exactly MT-001 (1 of 9 rows).
7. `07-controls-filter-implemented.png` — status filter "Implemented" → the one implemented
   control, owner "Platform team".
8. `08-controls-export-toast.png` — "Export visible CSV" → "Controls register exported". Captured
   file `Zonal-Gateway-Reference-TARA-controls-register.csv`, header exactly: Ref, Mitigation,
   Status, Owner, Threat ref, Threat, Asset, Item, Threat risk, Linked attack paths, Description,
   Mitigation ID, Threat ID; first row MT-001 / Implemented / Platform team / TS-001 / 4 — High.
9. `09-global-search-mitigations.jpg` — ⌘F "deny": MITIGATIONS group with MT chips, MT-001 first.
10. `10-report-priority-table-implemented.jpg` — Report Studio (engineering): priority table shows
    "5 · 1 implemented" and treatment "Implemented" for TS-001, "Proposed" for TS-002; threat line
    "2 attack paths · 5 mitigations · 1 implemented".
11. `11-report-mitigation-lists.png` — per-threat mitigation lists "MT-001 Deny-by-default zonal
    firewall — Implemented · Platform team", others "— Proposed"; TS-002 "4 mitigations · 0
    implemented".

## One-time effects

- The migration rewrites threat data, so the report fingerprint of every project with mitigations
  changes on first open: previously approved reports are demoted to "needs review" once (as with
  the calculation-model change). Also visible here: the Analysis fingerprint changed and the
  report is back to R1 · Draft.
- Baselines sealed before the migration show "Mitigations" changed for every threat in the first
  comparison after it.
- Readiness is unchanged for migrated projects (all migrated records are "proposed", which counts
  as treated); only rejected-only threats change.

## Limits

- AI-assisted insertion of mitigations and the attack-knowledge application were verified by unit
  tests, not in the browser (no provider configured).
- The Tauri desktop app was not exercised.
- No shared-controls registry; a control belongs to one threat. Test evidence still links
  threats, not mitigations.
- The CAL table remains transcribed and unverified against the licensed standard (pre-existing,
  unrelated to this increment).
