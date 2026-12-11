# Architecture

A map of the code for contributors. For what the app does, see [Features](features.md).

## Tech stack

| Layer | Technology |
|---|---|
| Shell | Tauri v2 (Rust) |
| Frontend | React 19, TypeScript, Vite |
| AI client | Rust `reqwest` streaming: OpenAI-compatible, Anthropic and Gemini SSE, Ollama NDJSON |
| Persistence | JSON files through Tauri commands on desktop; `localStorage` in the browser build |
| Secrets | OS credential store (Keychain, Credential Manager, Secret Service) |
| Office formats | Built-in, dependency-free ZIP, XLSX and DOCX writers and readers |
| Team review service | Node.js built-ins with SQLite (optional, separate process) |

The domain logic lives in plain TypeScript modules under `src/lib`, with unit tests next to each
module. Views and components only call into it, so the risk engine, imports, exports and report
compiler are testable without a browser.

## Source layout

```
src/
  lib/                     domain logic, each module with a *.test.ts beside it
    types.ts               the domain model
    engine.ts              risk engine: impact, feasibility, risk value, ASIL table
    risk-model.ts          per-project 5×5 matrix and acceptance threshold
    feasibility-method.ts  attack potential / average / maximum, Annex G constants, migration
    readiness-policy.ts    what counts as treated
    treatment.ts           treatment decisions, residual risk, CAL table
    controls.ts            shared control records (+ controls-register, control-library,
                           control-evidence)
    record-refs.ts         stable references (IT-, AS-, DS-, TS-, AP-, MT-)
    catalog.ts             built-in threat library; platform-catalog.ts holds platform packs
    training-example.ts    the versioned gateway training example (+ training-walkthrough)
    store.tsx              app state, Tauri persistence and browser fallback
                           (+ store-context, store-helpers, project-autosave, project-trash)
    project-file.ts        exported file shape and version migration
    project-validate.ts    structural validation at the import boundary
    project-exchange.ts    project import/export flows; file-exchange.ts owns the file dialogs
    risk-register.ts       register rows, filters and flags; register-import.ts imports rows
    assessment-changes.ts  changes since a sealed baseline; assessment-diff.ts field diffs;
                           baseline-seal.ts seals baselines
    project-review.ts      whole-project review draft
    review-exchange.ts     review by file: verify a response, adopt decisions only
    team-review-*.ts       team review contract and snapshots; team-approval*.ts receipts
    reporting.ts           report editions, publication checks, claims, fingerprints, narrative
    report-docx.ts         Word renderer; markdown-report-text.ts for Markdown
    alm-export.ts          ReqIF 1.2 and Jira CSV handoff
    standards-coverage.ts  work-product coverage matrix; annex-mapping.ts UN R155 Annex 5
    assurance.ts           cybersecurity goals (9.4) and claims (9.5); gsn.ts the GSN argument
    safety.ts              HARA, ASIL, readiness and TARA↔HARA traceability
    governance.ts          members, roles, review status, audit chain
    continuous-assurance.ts  sealed, hash-chained BOM, vulnerabilities and advisories
    continuous-operations.ts monitors, attack knowledge and imports
    osv-fetch.ts / nvd-fetch.ts / monitor-scheduler.ts  live advisories and cadence
    dfd.ts                 versioned automotive rule pack and model validation
    architecture-*.ts      STRIDE candidates and asset drafts from the diagram
    tara-canvas-*.ts / canvas-*.ts  canvas model: geometry, routing, placement, groups,
                           clipboard, search, minimap, saved views, impact of edits
    diagram-png.ts         PNG export of the diagram
    ai.ts                  streaming client and structured generation
    providers.ts           provider pool and routing; generation.ts inserts results
    evidence.ts            AI evidence ledger, fingerprints and drift detection
    search.ts / fuzzy.ts   project-wide search; commands.ts and shortcuts.ts for the palette
    glossary.ts            plain-language term definitions
    zip.ts xlsx.ts docx.ts xml.ts inflate.ts zip-reader.ts xlsx-reader.ts csv.ts
                           dependency-free office writers and readers
    updater.ts             manual update check and package verification
  components/
    Shell.tsx              sidebar, top bar and status bar
    Assistant.tsx          AI assistant panel; EvidenceLedger.tsx the ledger
    ReportDocument.tsx     print-ready report; ReportReadinessPanel / ReportExportDialog
    RiskModelEditor.tsx / ReadinessPolicyEditor.tsx  Reports → Risk matrix
    TeamApprovals.tsx      signed approval receipts in Governance
    builder/               item and asset editors, guided journey, risk and controls
                           registers, register import, review response, changes
    canvas/                TARA canvas workspace: rail, command bar, minimap, saved views,
                           search, context menu, object picker, paste and impact previews
    assurance/             goals, claims, treatment and test-evidence panels
    overlay/               global search, command palette, shortcut sheet
    ui/                    shared primitives: button, card, modal, confirm dialog, menu, …
  views/                   one per workspace, lazy-loaded except Dashboard (Home)
  styles/                  tokens.css and the component styles built on it
src-tauri/src/             Rust backend: storage, project trash, files, secrets, AI
                           streaming, advisories, desktop test hooks
services/team-review/      optional GitHub sign-in, review portal and signed receipts
scripts/                   style lint, browser test harnesses, benchmarks, desktop tests
brand/                     marks, lockups and app-icon sources
.github/workflows/         ci.yml + ci-jobs.yml (all checks), release.yml (signed builds)
```

## Design rules worth knowing

- **One source for each rule.** Matrices, feasibility bands, the CAL table and the treatment policy
  each live in one module, and the UI, reports and fingerprints all read from it, so the
  documentation in Settings and the report cannot drift from the calculation.
- **Validate at the boundary.** Imported projects, registers, review responses and approval
  receipts are fully validated before anything is replaced; invalid input is refused rather than
  repaired silently.
- **Sealed records are append-only.** The governance audit trail (which records baseline seals)
  and the product-assurance record (BOM, advisories, test evidence) are hash chains. A change
  shows up as a new record or a demoted approval, never as an edit in place.
- **No new supply-chain weight for documents.** Office formats are written and read by small
  in-repo modules.
- **Design tokens only.** `npm run lint:styles` rejects untokenised colours, font sizes and radii.
