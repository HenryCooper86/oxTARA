# Project file exchange — design

Date: 2026-09-07. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Follows the assessment-worksheet
increment (`2026-09-07-assessment-worksheet-design.md`).

## 1. Goal

An engineer can hand a TARA to a colleague, or restore one from a file, without the command
palette. Today the only export lives in Report Studio and the palette, both duplicated, and no
import exists at all.

Success: a project exported on one machine opens on another with every record, reference,
baseline and decision intact; a re-import of your own export never silently overwrites work.

## 2. Scope

1. **Import.** "Import project…" on the dashboard header and in the command palette. Accepts the
   three JSON shapes oxTARA already writes (§3). The project keeps its id. If a project with that
   id already exists locally, the user is asked to confirm replacing it; otherwise the import is
   cancelled. On success the project is persisted, the portfolio list refreshes and the project
   opens.
2. **Export from the dashboard.** Each project card gets an Export action beside Delete. It loads
   that project from storage and writes the same package Report Studio writes. Nothing has to be
   opened first.
3. **One export path.** The package builder and the native-save/browser-download glue are moved
   into `src/lib` and reused by the palette, Report Studio, the risk register CSV and the AI
   evidence ledger, which today each carry their own copy of the dialog code.

### Non-goals

- Excel/CSV import, merging two projects, importing single records, import receipts or audit
  entries, and any Rust change.
- Import-as-copy (new id). Baselines and the governance audit chain are bound to the project id;
  a copy would make every baseline in the file unverifiable. Can be added later as an explicit
  option.

## 3. File shapes accepted

`parseProjectFile(text)` in `src/lib/project-file.ts` (pure, no DOM):

| Shape | Detection | Written by |
|---|---|---|
| package | object with a `project` object that has an `items` array | Report Studio / palette JSON export (`reportExport`) |
| storage | object with a `data` object that has an `items` array | the on-disk document (`{ schemaVersion, meta, data }`) |
| project | object with an `items` array | a bare `Project` |

Result: `{ ok: true, project, shape } | { ok: false, error }`. Validation is the same minimum the
Rust storage layer enforces plus what the UI needs not to crash: `id` non-empty string, `name`
string, `items` array whose entries are objects with an `id` string and an `assets` array whose
entries have `damageScenarios` and `threatScenarios` arrays. Anything else fails with a plain
sentence ("The file is not valid JSON", "The file does not contain an oxTARA project", "Project
is missing a valid id", …). Unknown fields are kept untouched. Package `meta` (fingerprint,
model version) is ignored; the project is normalised on import exactly as on open.

## 4. Modules

- `src/lib/project-file.ts` — pure: `parseProjectFile`, `projectPackage(project, method): string`
  (the `reportExport` JSON, pretty-printed) and `projectPackageFilename(project): string`
  (`<slug>-TARA-R<revision>.json`, as today).
- `src/lib/file-exchange.ts` — platform glue, the only new DOM/Tauri-touching module:
  - `saveTextFile(filename, content, kind, filterName): Promise<boolean>` — Tauri: native save
    dialog then `write_text_file`; returns `false` when the dialog is cancelled. Browser:
    `downloadInBrowser`, returns `true`. Replaces the four inline copies.
  - `pickTextFile(filterName, extensions): Promise<{ name: string; text: string } | null>` —
    Tauri: native open dialog (`dialog:default` already permits it) then the existing, so far
    unused, Rust `read_text_file`. Browser: a throwaway hidden `<input type="file">`.
- `src/lib/project-exchange.ts` — orchestration over `AppContext`, testable with injected
  dependencies:
  - `importProjectFlow(app, deps?)` — pick → parse → conflict check against `app.projects` →
    `deps.confirm` → `app.importProject(project)` → toast. Outcomes: `"imported" | "replaced" |
    "cancelled" | "invalid"`.
  - `exportProjectFlow(app, project)` and `exportProjectByIdFlow(app, id)` (loads through
    `app.loadProject`).
- `src/lib/store.tsx` — two additions to `AppContext`:
  - `loadProject(id): Promise<Project | null>` — the load half of `openProject`, extracted and
    reused by it; normalised through `ensureProtectedProjectState`; storage warnings surface the
    same way as today.
  - `importProject(project): Promise<Project | null>` — cancels a pending autosave (a stale timer
    for the project being replaced must not write the old copy back, the hazard `deleteProject`
    already guards), normalises, persists, refreshes the list, clears history, applies, opens the
    TARA view. Returns `null` when persistence fails (the toast is already raised by
    `persistProject`).
- `src/lib/commands.ts` — `exportProject` becomes `exportProjectFlow`; new command
  `project:import` ("Import project…", always enabled).
- `src/views/Dashboard.tsx` — header "Import project…" button (subtle, `IconFile`) beside "Start
  an analysis"; card Export icon button (`IconDownload`, `aria-label="Export <name>"`) before
  Delete, stopping propagation like Delete does.
- `src/views/Reports.tsx`, `src/components/builder/RiskRegister.tsx`,
  `src/components/EvidenceLedger.tsx` — call `saveTextFile` instead of their inline dialog code.
  Behaviour and toasts unchanged.

## 5. Conflict and error handling

- Same id exists locally → `confirm("Replace the existing project \"<name>\"? Its current
  contents will be overwritten.")` using `window.confirm`, the same primitive delete uses. No →
  toast "Import cancelled" (info), nothing written.
- Parse failure → toast with the parser's sentence (error). Dialog cancelled → no toast.
- Persistence failure → `importProject` returns `null`; the flow toasts nothing further.
- Importing over the currently open project replaces it in place; history is cleared so undo
  cannot resurrect the previous copy.

## 6. Compatibility

- No Rust change: `read_text_file` and `write_text_file` exist; `save_project` validates id,
  name and items and stores opaque JSON.
- A package from a newer app version imports with its unknown fields preserved; load-time
  normalisation fills anything additive the current version expects.
- Browser preview uses localStorage and a file input; the desktop uses native dialogs.

## 7. Testing

- `project-file.test.ts`: the three shapes, invalid JSON, non-object, missing items, item without
  assets, asset without scenario arrays, unknown fields preserved, id/name validation, filename
  and revision.
- `project-exchange.test.ts`: with a stub app and injected pick/confirm — dialog cancelled,
  invalid file toasts the parser sentence, fresh import, conflict + yes → replaced, conflict +
  no → cancelled and `importProject` never called, export by id when load fails toasts an error,
  export writes the package with the right filename.
- `store.test.ts`: `loadProject` returns the normalised project and `importProject` persists,
  refreshes and applies (using the file's existing provider harness if it can drive
  `AppProvider` methods; otherwise the extracted pieces are covered through `openProject`'s
  existing tests).
- `Dashboard.test.tsx` (new, static render with a mocked `useApp`): header button present; card
  Export button labelled with the project name.
- Gates: typecheck, style lint, full suite, production build; browser walkthrough with
  screenshots under `artifacts/project-file-exchange-2026-09-07/`: export from a card, import the
  same file → replace prompt → replace; import a renamed copy → new project; import a non-project
  file → error toast.

## 8. Files touched

`src/lib/project-file.ts` (new), `src/lib/file-exchange.ts` (new), `src/lib/project-exchange.ts`
(new), `src/lib/store.tsx`, `src/lib/commands.ts`, `src/views/Dashboard.tsx`,
`src/views/Reports.tsx`, `src/components/builder/RiskRegister.tsx`,
`src/components/EvidenceLedger.tsx`, tests as listed, `README.md`, the product doc, artifacts.
