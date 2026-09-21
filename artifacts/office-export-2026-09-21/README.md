# Office export — delivery evidence (2026-09-21)

Increment: `docs/superpowers/specs/2026-09-21-office-export-design.md` /
`docs/superpowers/plans/2026-09-21-office-export.md`. Real `.docx` (TARA report) and `.xlsx`
(risk register, controls register) exports, zero new npm/cargo dependencies.

## How these files were produced

Browser run against `npm run dev` (localStorage persistence fallback), starting from a fresh
profile: created the **Zonal Gateway Reference TARA** from the command-center hero action, then

- **Reports → Word (.docx)** — new button beside Markdown/JSON,
- **Analysis → Risk register → Export visible Excel** (CSV retained as a secondary action),
- **Analysis → Risk register → Controls → Export visible Excel**.

Downloads captured through the browser's download events and copied here unmodified.

## Files

| File | Size | Origin |
|---|---|---|
| `Zonal-Gateway-Reference-TARA-TARA-R1.docx` | 65,706 B | Report Studio → Word (.docx) |
| `Zonal-Gateway-Reference-TARA-risk-register.xlsx` | 13,140 B | Risk register → Export visible Excel |
| `Zonal-Gateway-Reference-TARA-controls-register.xlsx` | 13,996 B | Controls register → Export visible Excel |
| `*.docx.png`, `*.xlsx.png` | — | macOS Quick Look thumbnails of the files above |
| `ui-report-word-button.png` | — | Reports view, 1920×936, Word button beside Markdown/JSON |
| `ui-risk-register-excel-buttons.png` | — | Risk register, 1920×936, Excel + CSV buttons |

(The `.docx` filename's doubled "TARA" is the pre-existing pattern: `slugify(project name)` +
`-TARA-R{rev}`, identical to the Markdown export.)

## Validation performed

- **Container**: `unzip -t` clean on all three; every XML part re-parsed as well-formed
  (Python `xml.etree`), CRCs verified.
- **Real consumer**: macOS **Quick Look** (Apple's native OOXML parsers, the same family
  Preview/Finder use) opened all three and rendered real content — the generated thumbnails
  are checked in above: the document shows the title, cover meta table, risk distribution and
  risk overview tables; the registers show the styled frozen header row and data rows
  (risk cells numeric).
- **Unit gates**: `npx tsc --noEmit`, `npm run lint:styles`, full suite
  **103 files / 2,046 tests passed** (45 new tests across zip/xlsx/docx writers, the report
  walk, register parity and the Rust byte round-trip), `npm run build` and
  `cargo check` + `cargo test` (14 Rust tests) green.

## In-app paths not exercised here

The Tauri native save-dialog path (`write_binary_file`) is covered by the new Rust storage
test but not by this browser run, which uses the browser download fallback by design.
