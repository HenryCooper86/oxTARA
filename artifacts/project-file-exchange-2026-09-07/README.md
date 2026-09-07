# Project file exchange — 7 September 2026

Engineers can now import a TARA from any file oxTARA writes (the Report Studio package, the
on-disk document, or a bare project) from the dashboard header or the command palette. The
project keeps its id; a same-id project already stored locally is replaced only after an explicit
confirmation, so a re-import never silently overwrites work. Every project card gets an Export
action beside Delete that writes the full package without opening the project first, and Report
Studio, the risk register CSV and the AI evidence ledger now share one save-dialog path.

## Verification

- `npx tsc --noEmit` — clean.
- `npm run lint:styles` — "Styles OK."
- `npm run test:run` — 88 files / 1,762 tests passed (baseline before this branch: 85 files /
  1,743 tests).
- `npm run build` — production build succeeded.

## Browser walkthrough

Vite dev server, Chrome, browser (localStorage) persistence. Native dialogs cannot be driven by
the browser automation, so the page's own primitives were stubbed in the tab before the checks
(a test-harness detail, not app code): the download anchor's click captured the exported blob text
instead of saving a file; the hidden file input's click supplied a File built from that text via
DataTransfer and dispatched `change`; `window.confirm` recorded its message and returned a preset
answer. Everything downstream — parser, id-conflict check, store import, persistence, portfolio
refresh, navigation, toasts — is the real code.

1. `01-dashboard-import-and-export-controls.jpg` — "Import project…" beside "Start an analysis";
   an Export icon beside Delete on the project card.
2. `02-card-export-toast.jpg` — Export from the card wrote
   `Zonal-Gateway-Reference-TARA-TARA-R1.json` (24,793 bytes; the full Report Studio package with
   keys meta, project, readiness, claims, priorityRisks, assurance, treatmentDecisions, calTable;
   9 record references inside) with the "Project package exported" toast. The project was not
   opened.
3. `03-import-conflict-declined.jpg` — importing that file with the confirm answered "no": the
   prompt read exactly `Replace the existing project "Zonal Gateway Reference TARA"? Its current
   contents will be overwritten.`; toast "Import cancelled"; still 1 analysis.
4. `04-import-replaced-project-open.jpg` — same import with "yes": toast "Project replaced"; the
   project opened in the TARA workspace with IT-001 / AS-001 references intact.
5. `05-import-renamed-copy-second-card.jpg` — the package with `project.id` and `project.name`
   changed: no prompt was raised, toast "Project imported", a second card
   "Zonal Gateway (colleague copy)" appears, portfolio counts doubled.
6. `06-import-invalid-file-toast.png` — importing `{"hello":"world"}`: toast "The file does not
   contain an oxTARA project." and no change to the portfolio.
7. `07-palette-import-command.jpg` — ⌘K "import" lists "Import project…" under Project.

## Limits

- The Tauri desktop app, its native open/save dialogs and the Rust `read_text_file` path were not
  exercised; the desktop branch of `file-exchange.ts` is covered by inspection only.
- The browser file picker's cancel path (the promise that never resolves) was not exercised.
- No Excel/CSV import; references are system-assigned; import keeps the file's id by design, so
  restoring a colleague's export over your own copy requires the explicit replace confirmation.
- The CAL table remains transcribed and unverified against the licensed standard (pre-existing,
  unrelated to this increment).
