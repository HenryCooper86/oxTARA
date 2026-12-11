# Architecture

How oxTARA is built, in pictures: what runs where, how one attack path is rated, how records
link from the item to the report, and how the canvas, the optional AI assistant, review and
releases fit around them. For what the app does, see [Features](features.md). The website shows
the same diagrams at [oxtara.bionicloud.net/architecture](https://oxtara.bionicloud.net/architecture/).

The animated diagrams are drawn from [`src/architecture/diagrams.ts`](../src/architecture/diagrams.ts)
and written to [`docs/architecture/`](architecture/) by `npm run docs:architecture`;
`npm run check:architecture`, part of CI, fails when the files are out of date. The sequence
charts below them are Mermaid, which GitHub draws in place.

- [How oxTARA fits together](#how-oxtara-fits-together)
- [One attack path, rated](#one-attack-path-rated)
- [From the item to an approved report](#from-the-item-to-an-approved-report)
- [From a diagram to threats](#from-a-diagram-to-threats)
- [Inside the TARA canvas](#inside-the-tara-canvas)
- [The optional AI assistant](#the-optional-ai-assistant)
- [Review and approval](#review-and-approval)
- [Build and release](#build-and-release)
- [Tech stack](#tech-stack)
- [Where it lives in the repository](#where-it-lives-in-the-repository)
- [Design rules worth knowing](#design-rules-worth-knowing)

## How oxTARA fits together

![A React workbench on a small Rust shell. Everything runs on your computer; the network is used only when you ask.](architecture/overview.svg)

- **The workbench** is a React 19 and TypeScript app. All domain logic lives in plain modules
  under `src/lib`: the risk engine, feasibility methods, treatment and CAL, controls and
  evidence, reports, review and the audit chain. Views only call into it, so every rule is
  testable without a browser.
- **The shell** is Tauri 2 in Rust, kept small: storage, Trash, secrets, file dialogs, streaming
  AI requests, advisory fetches and the updater. The workbench reaches it through Tauri commands.
- **On your computer**: one JSON file per analysis, API keys in the OS keychain (Keychain,
  Credential Manager or Secret Service), and the reports and registers you export.
- **Online, only on request**: a model provider when you use the assistant, OSV.dev and the NVD
  when you fetch advisories, and GitHub Releases when you check for updates. The optional team
  review service is self-hosted and exchanges files with the desktop app.

```mermaid
sequenceDiagram
    autonumber
    participant E as Engineer
    participant W as Workbench (React)
    participant L as src/lib
    participant S as Rust shell
    participant D as Disk
    E->>W: edit a rating
    W->>L: recompute feasibility, risk and readiness
    L-->>W: new values, flags and report checks
    W->>W: autosave coordinator batches the change
    W->>S: invoke save_project(id, meta, data)
    S->>D: write the project file atomically, keep a backup
    S-->>W: saved
    W-->>E: "All changes saved"
```

In the browser build (`npm run dev`) the same workbench saves to `localStorage` instead, so the
frontend runs anywhere; the desktop path is the one that touches files and the keychain.

## One attack path, rated

![Impact and feasibility meet in the project's risk matrix; anything above the threshold needs a treatment decision.](architecture/rating.svg)

The worked example is the website calculator's default, and the numbers are the engine's:

- **Impact value** is the highest of the four impact ratings (safety, financial, operational,
  privacy, each 0 to 4) plus one: here 3 + 1 = 4.
- **Attack feasibility** combines the five metrics by the analysis's method. New analyses use
  oxTARA's 5-level adaptation of the ISO/SAE 21434 Annex G attack potential: 1 + 6 + 7 + 1 + 4 =
  19 effort points, which falls in the 14 to 19 band, feasibility 3. Average and maximum are the
  alternatives; [Methodology](methodology.md) has the tables.
- **Risk value** is the project's 5×5 matrix at that cell: 3. Risk 1 and 2 are acceptable by
  default; anything higher needs a treatment decision with a rationale.
- **Controls** are shared records, cited by reference, with owner, status and sealed test
  evidence. A project counts a risk as treated only once its control passes.
- **CAL** is suggested from Annex E Table E.1 once an attack vector is chosen. It is never
  written for you.

## From the item to an approved report

![Each record carries a stable reference into the register, every export and the report.](architecture/records.svg)

References such as `AS-001` and `AP-001` are assigned once and never reused, so a row in the Excel
register, a ReqIF requirement, a Jira CSV line and a claim in the report all point at the same
record. The report's claim trace lists, for each claim, the records it was computed from.

## From a diagram to threats

![Draw the vehicle's data flows; a versioned rule pack proposes STRIDE threats, and only the ones you pick enter the TARA.](architecture/canvas.svg)

```mermaid
sequenceDiagram
    autonumber
    participant E as Engineer
    participant C as TARA canvas
    participant V as dfd.ts
    participant G as Rule pack tara-automotive-dfd 1.1.0
    participant T as TARA analysis
    E->>C: draw zones, ECUs and flows
    C->>V: validateArchitecture(model)
    V-->>C: gaps and warnings (for example an unauthenticated cross-boundary flow)
    C->>G: generateThreatsFromArchitecture(model)
    G-->>C: STRIDE candidates, each with its reason, attack method and treatment
    E->>C: read a candidate, then Add to TARA analysis
    C->>T: materializeArchitectureThreat: a threat scenario with its provenance
    Note over C,T: Editing the diagram later flags threats whose source changed
```

## Inside the TARA canvas

![One model of the vehicle. You draw it once; the checks, threats, overlays, routes and drafts all read from it.](architecture/canvas-model.svg)

The canvas edits the project's architecture model directly (`src/lib/dfd.ts`,
`src/lib/tara-canvas*.ts`, `src/components/canvas/`): elements, flows, trust zones and their
security properties. Validation, threat generation, the risk and coverage overlays, attack-route
tracing and asset drafts are all computed from that one model, so they never disagree with the
diagram. Saved views, groups and position locks are presentation state stored with the project.
The canvas is designed around five lenses on the same model; System ships today. See
[The TARA canvas](canvas.md) for the full tour.

## The optional AI assistant

![It drafts; an engineer decides. Nothing it writes enters the analysis or a report until someone accepts it.](architecture/assistant.svg)

```mermaid
sequenceDiagram
    autonumber
    participant E as Engineer
    participant A as Assistant panel
    participant S as Rust shell (ai.rs)
    participant K as OS keychain
    participant M as Model provider
    participant L as Evidence ledger
    E->>A: draft attack paths for this threat
    A->>S: invoke ai_stream_chat(provider, prompt tara-structured-v2)
    S->>K: resolve the provider's API key
    S->>M: streaming request (SSE, or NDJSON for Ollama)
    M-->>S: tokens
    S-->>A: ai:token and ai:status events
    A->>L: record the draft: model, prompt version, fingerprint
    E->>A: accept some items, reject others
    A->>L: record each decision
    A->>A: applyGeneratedItems inserts only the accepted items
```

Providers are OpenAI-compatible endpoints, Anthropic, Gemini and local Ollama; see
[Model providers](model-providers.md). Keys are never written to a project or settings file:
`prepare_settings_for_storage` moves them to the keychain and refuses plaintext secrets.

## Review and approval

![Seal what was assessed, show exactly what changed, and let someone who did not prepare the report approve it.](architecture/review.svg)

```mermaid
sequenceDiagram
    autonumber
    participant P as Preparer
    participant O as oxTARA
    participant R as Reviewer
    P->>O: seal a baseline (a hash-chained audit record)
    O-->>P: changes since the baseline, field by field
    P->>R: review file (a project snapshot)
    R-->>P: returned file with decisions
    P->>O: open the review response
    O->>O: reviewResponseDiff: verify it is the same project, list each decision
    P->>O: adopt the decisions you accept (applyReviewerDecisions)
    O-->>P: report checks: what still blocks approval, each with a Fix link
    R->>O: approve, as someone who did not prepare the report
```

With the optional [team review service](../services/team-review/README.md), reviewers sign in with
GitHub and the service returns an Ed25519-signed approval receipt; Governance imports it only
after `verifyTeamApproval` checks the signature against the trusted keys.

## Build and release

![Every change passes the same checks; a version tag builds the installers and signed update files into a draft release.](architecture/release.svg)

```mermaid
sequenceDiagram
    autonumber
    participant D as Developer
    participant CI as ci.yml / ci-jobs.yml
    participant R as release.yml
    participant GH as GitHub Releases
    participant App as oxTARA
    D->>CI: pull request
    CI-->>D: lint, styles, unit, DOM, keyboard, accessibility, benchmarks, build, desktop tests
    D->>R: push tag vX.Y.Z
    R->>R: the tag must match the app version
    R->>CI: the full CI again
    R->>GH: macOS (Apple silicon, Intel) and Windows builds into a draft release
    D->>GH: check the assets, then publish
    App->>GH: Settings, check for updates: latest.json
    App->>App: download, verify against the embedded public key, install
```

See [Releasing](release.md) for the signing secrets and the steps.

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

## Where it lives in the repository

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
  architecture/            the diagrams on this page: diagrams.ts (source), diagram.ts
                           (SVG renderer), written to docs/architecture/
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
