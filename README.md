# oxTARA

**oxTARA** — an AI cybersecurity workbench: a cross-platform desktop application for building and analysing
threats in automotive applications, following the **ISO/SAE 21434** Threat Analysis and Risk
Assessment methodology.

Built with [Tauri v2](https://v2.tauri.app), React + TypeScript, and Rust. It targets **Windows,
macOS and Linux**. Build from source using the steps below. The macOS and Windows installers
are pending publication. The multi-provider AI assistant supports OpenAI-compatible APIs,
Anthropic, Gemini, local [Ollama](https://ollama.com), and a curated built-in automotive threat
knowledge base — so it works fully offline too.

## Try your first assessment

From the repository root, use npm with a Node.js version listed under [Prerequisites](#prerequisites) to launch the browser version. This route needs no Rust installation or provider key.

```bash
npm ci
npm run dev
```

Open the local URL printed in the terminal. On an empty Home, choose **Learn with an example** to follow six guided steps through a fictional gateway assessment, or **Start my own assessment** to define your own system. If Home already lists analyses, the corresponding actions are **Create training example** and **Start an analysis**. The browser saves work in this browser profile at that local URL.

For the desktop app, see the [platform prerequisites](#prerequisites) and [launch instructions](#getting-started). For help inside an assessment, follow the [engineer quick start](docs/product/tata-engineer-pilot.md#first-analysis). Engineers taking part in a facilitated session can go directly to the [participant task sheet](artifacts/pilot-handoff-2026-11-18/app-pilot/participant.md).

[Changelog](CHANGELOG.md) · [Release process](docs/release.md)

---

## Features

- **Risk command center & analysis checks** — every project surfaces its analysis-readiness score
  (share of the core analysis steps done; report publication checks are listed separately in
  Reports), priority risks, treatment gaps and next best action, so
  engineers can resume work without hunting through forms. Portfolio-level counts make the overall
  risk posture visible at a glance. Home search and attention filters help find unfinished work;
  portfolio totals exclude labeled training examples and distinguish missing counts from zero.
- **Guided reference TARA** — **Learn with an example** creates a compact zonal-gateway practice
  analysis in one click: one item with an automotive asset, a damage scenario, a threat scenario,
  an attack path and a control, plus a vehicle architecture with three trust zones. It doubles as a
  six-step interactive product tour. Add templates from the threat library for a fuller register.
- **TARA workflow** — item definition → asset identification → damage scenarios → threat scenarios
  (STRIDE) → attack paths → attack feasibility → risk values → mitigations. Every item, asset,
  damage scenario, threat scenario and attack path carries a stable reference (`AS-001`, `TS-002`,
  `AP-003`, …) shown in the editors, the register, exports
  and search. Attack-path feasibility metrics are editable directly on the row, without opening a
  modal. Damage scenarios and attack paths accept an optional rating rationale, flagged in the
  register when missing. Editing a threat or attack path through its modal now preserves every
  field, including status, justification and a recorded treatment decision. Mitigations are
  control records with a reference, status, owner and linked attack paths, tracked project-wide in
  the Controls view.
- **Project-wide risk register** — review attack paths across every asset in **Analysis → Risk register**.
  Combine search, initial-risk and review-state filters; keep incomplete assessments visible; open
  source records or treatment decisions directly; and export the visible rows with traceable IDs to
  **Excel (.xlsx)** or CSV. **Import rows…** bootstraps an analysis from an existing Excel/CSV
  register (yours, another tool's, or oxTARA's own export round-tripped): every row is previewed
  before anything changes, records match by reference or name, and imported records start
  unassessed — risk values and treatment decisions are never taken from a flat file. A **Controls** view lists every project-wide control once, with the threats it covers, inline
  status and owner, merge and delete; controls are shared records that threats link to, so one
  measure is tracked once and quoted once (`MT-004`).
  Each control shows its latest test-evidence outcome, and a row action seals new evidence
  against it through the same immutable path as the **Product assurance** view.
- **Daily change review** — compare assessment records with a sealed baseline (a named, tamper-evident
  copy of the assessment, sealed from the Changes tab in one step or from **Governance → Baselines**;
  the first seal also records you as the local project owner), identify changed
  supporting evidence and potentially stale treatment decisions, inspect exact before/after values,
  and jump to the affected record.
- **Whole-project review draft** — the **Review draft** register tab collects the day's judgement items
  (undecided treatments, potentially stale decisions since the last baseline, unassessed
  threats, control-evidence advisories, missing rationales) into one ordered, navigable list,
  with an optional AI summary paragraph (built-in deterministic fallback, provenance always
  shown, advisory only).
- **Review by file** — export a project package to a colleague; when they return it,
  **Risk register → Review response → Load review response…** verifies the same analysis, digests
  the snapshot, lists every treatment decision they added or changed (before/after), and adopts
  the ones you accept in one undo-able edit — decisions with their rationale and residual results,
  never initial ratings or scope.
- **Live operations** — in the desktop app, fetch the day's advisories from **OSV.dev** for every
  BOM component with a package URL (no API key; sealed through the same immutable import path as a
  file; the browser build imports a pasted OSV export or Generic advisory JSON instead),
  and active daily/weekly monitors run automatically once their cadence elapses while oxTARA
  is open — each run a sealed receipt with a toast, nothing invisible.
- **ISO/SAE 21434-style risk engine**
  - Impact rated per damage scenario across **Safety / Financial / Operational / Privacy** (0–4).
  - Attack feasibility from the five standard metrics: **elapsed time, specialist expertise,
    knowledge of the item, window of opportunity, equipment** (1–5), combined per analysis by one
    of three methods chosen in Settings: Annex G-derived attack potential (the default for new
    analyses), average, or maximum.
  - 5×5 **risk matrix** (impact × feasibility) → risk value 1–5 (none → critical) with an
    accept/review/treat decision.
  - Per attack path risk, linked optionally to a specific damage scenario.
- **Built-in automotive threat library** — 14+ ready-to-use templates (infotainment, telematics/TCU,
  OTA backend, CAN/Ethernet backbone, central gateway, ADAS sensors, braking/steering, BMS, keyless
  entry, V2X, OBD-II, mobile app, cloud backend, EV charging) each with damage scenarios, threat
  scenarios, attack paths and mitigations. Add any template to a project in one click.
- **AI assistant** (right-hand panel in the TARA Builder)
  - Drafts assets, damage scenarios, threat scenarios, attack paths and mitigations for the current
    selection, with **one-click insertion** into the model.
  - Free-form chat to ask about methodology, STRIDE, feasibility, ISO/SAE 21434, mitigations, etc.
  - Named provider pool with presets for **OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, Groq,
    Ollama, LM Studio**, and custom OpenAI-compatible endpoints.
  - Manual routing for repeatable analysis or priority-ordered fallback when a provider fails before
    emitting content. The built-in knowledge base remains available with no key or network.
  - Discovers available models using provider model-list endpoints without making a generation call.
    Streams generated responses token-by-token.
- **AI Evidence Ledger** — every structured generation is retained with its provider/model and
  routing path, prompt and context fingerprints, normalized output, confidence, assumptions,
  declared evidence and verification gaps. Engineers can accept, reject or inspect a result; oxTARA
  also detects when accepted content is later edited or removed. The ledger is included in the
  assessment report and can be exported independently as JSON.
- **Professional Report Studio** — four evidence-backed editions (executive, engineering,
  assurance and supplier) compiled from the live TARA model. It provides publication gates,
  claim-level source tracing (in the studio, and as a claim trace appendix in the Word and
  Markdown exports), revision/baseline status, approval gated on a reviewer other than the preparer, and an AI-assisted
  narrative that cannot enter the report until an engineer accepts it. Reports export as a real
  **Word document (.docx)** with styled headings and tables for review mark-up, are print-ready for
  **PDF** through the system print dialog, and remain exportable as **Markdown**; the full project
  is available as a **JSON** package. The Word writer is a zero-dependency OOXML writer, so no new
  library enters the supply chain. A **Coverage** tab (and a report section in
  every format) shows the derived standards-coverage matrix: where each ISO/SAE 21434 /
  ISO 26262 work product's evidence lives and its current state. An advisory UN R155 Annex 5
  mapping also groups threats and controls; organisation-wide compliance remains outside the workbench.
  Approval baselines also bind BOM/vulnerability evidence, governance coverage, document-control
  fields and narrative state. Changed inputs demote effective approval without erasing its history.
  Accepted narratives are used only while their source fingerprint remains current; stale or
  unverifiable drafts require regeneration and engineer review.
- **Architecture & DFD workbench** — an interactive, Microsoft-TMT-inspired vehicle data-flow
  canvas with automotive stencils, draggable processes/data stores/external interactors, protocols,
  trust zones and explicit security-control properties. A versioned, deterministic automotive rule
  pack generates reviewable STRIDE candidates; selecting one highlights its exact interaction and
  preserves the rule-pack provenance when it is inserted into the TARA.
- **ISO 26262 Functional Safety Workbench** — a dedicated concept-phase workflow for hazardous-event
  definitions, deterministic Severity/Exposure/Controllability → **QM/ASIL A–D** calculation,
  mandatory rationale, explicit engineer acceptance and reviewer-gated baseline approval. Safety
  goals capture safe state, FTTI and verification intent, while the **TARA↔HARA interface** traces
  cybersecurity damage scenarios without mixing cyber risk and ASIL.
  Unselected S/E/C ratings remain unrated; explicit zero ratings are valid. Invalid ranges,
  inconsistent calculated classifications and missing or out-of-scope evidence references remain unresolved.
- **Persistence** — projects auto-save as JSON in the OS application-data directory. Projects can
  be imported from an exported file and exported from any dashboard card, keeping the file's id;
  a same-id project is replaced only after confirmation.
  Project imports validate assessment structures, record identities, rating domains and supplied
  methodology before replacement. Unsupported methods or invalid custom matrices are refused,
  rather than silently substituted; valid incomplete drafts remain unresolved.
- **Recoverable deletion** — moving an analysis to Trash preserves its complete content and latest
  saved edits. Home → Trash restores it without overwriting an existing project. Recovery copies
  stay until explicitly deleted permanently; there is no automatic expiry.

## Tech stack

| Layer     | Tech |
|-----------|------|
| Shell     | Tauri v2 (Rust) |
| Frontend  | React 19 + TypeScript + Vite |
| AI client | Rust `reqwest` streaming (OpenAI-compatible, Anthropic and Gemini SSE + Ollama NDJSON) |
| Persistence | JSON files via Tauri commands |

## Prerequisites

- [Node.js](https://nodejs.org) 22.20 or later in the 22.x line, or 24.12 or later in the 24.x line, with npm
- [Rust](https://rustup.rs) (stable) with `cargo`
- Platform build tools: Xcode Command Line Tools (macOS), MSVC Build Tools + WebView2 (Windows),
  WebKitGTK + build essentials (Linux) — see the
  [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

## Getting started

```bash
# install frontend dependencies
npm install

# run in development (hot reload)
npm run tauri dev

# production build (single installer/bundle for the current OS)
npm run tauri build

# run the unit test suite
npm run test:run

# unit tests with coverage
npm run test:coverage

# backend storage, credential and advisory regression tests
cargo test --manifest-path src-tauri/Cargo.toml

# lint design-token discipline (untokenized color/font-size/radius literals)
npm run lint:styles
```

The app is also viewable in a plain browser during development (`npm run dev`), where persistence
falls back to `localStorage`.

## Updating and releasing

The app checks for updates **manually** (Settings → Software updates); packages are verified
against the public key embedded at build time. Releases are cut by pushing a `v*` tag — see
[docs/release.md](docs/release.md) for the one-time secrets (updater key, Apple signing and
notarization, optional Windows certificate).

The release workflow targets macOS (Apple silicon and Intel) and Windows and packages the updater
manifest. Linux users can build from source.

## Configuring model providers

Open **Settings → Model providers**. oxTARA starts with its built-in intelligence selected, so no API
key is required. Add one or more named profiles and explicitly activate a ready provider.

| Protocol | Example providers | Key required |
|----------|-------------------|--------------|
| Built-in | oxTARA automotive knowledge base | No |
| Ollama native | Ollama at `http://localhost:11434` | No |
| OpenAI-compatible | OpenAI, DeepSeek, OpenRouter, Groq, LM Studio, custom endpoints | Provider-dependent |
| Anthropic Messages | Anthropic | Yes |
| Gemini | Google Gemini | Yes |

Use **Discover models** to verify connectivity and load the provider's model list without spending
generation tokens. In **Manual selection**, only the active profile is used. In **Priority fallback**,
oxTARA tries other enabled profiles by ascending priority only when the current provider fails before
any response content is emitted, preventing mixed-model output. Provider profiles are stored locally
in the app data directory, while API keys on desktop are stored in the OS credential store
(Keychain / Credential Manager / Secret Service) and scrubbed from `settings.json`.

## Project structure

```
src/
  lib/
    types.ts        domain model
    engine.ts       ISO/SAE 21434 risk engine + report generator
    risk-model.ts   project risk policy: the 5×5 matrix and acceptance threshold
    feasibility-method.ts  per-project feasibility aggregation (attack potential/average/max) + migration
    risk-labels.ts  display text for the five risk values
    readiness-policy.ts   what makes a threat count as treated
    catalog.ts      built-in automotive threat library + offline fallback
    platform-catalog.ts   curated vendor platform packs (assets/threats per ECU platform)
    guided-next-task.ts   next best action for the guided journey
    training-example.ts   the versioned gateway training example
    store.tsx       app state (Tauri persistence + web fallback)
    project-autosave.ts   debounced autosave with in-flight write tracking
    project-file.ts       exported-file shape, parsing and version migration
    project-validate.ts   deep structural validation at the import boundary
    project-exchange.ts   project import/export flows (injectable dialogs)
    file-exchange.ts      file dialogs — the one module that knows whether a file is written
                         via Tauri or the browser
    record-refs.ts  human-readable record references (IT-001, AS-001, TS-001, …)
    search.ts       project-wide search (⌘F)
    uid.ts/json.ts  record ids + narrowing helpers for unknown JSON
    ai.ts           AI streaming client + structured generation
    providers.ts    named provider pool: presets, manual/priority routing
    generation.ts   structured-result insertion shared by the copilot and evidence ledger
    evidence.ts     AI evidence records, fingerprints and review-state drift detection
    safety.ts       HARA/ASIL rules, migration, readiness and cross-domain traceability
    assurance.ts    ISO/SAE 21434 cybersecurity goals (clause 9.4) and claims (clause 9.5)
    gsn.ts          the derived GSN assurance argument
    governance.ts   enterprise governance: members, roles, review status, audit chain
    treatment.ts    risk-treatment decisions and residual risk
    controls.ts     the controls registry (shared control records)
    controls-register.ts  project-wide controls register (one row per control)
    control-library.ts    device-local library of recurring controls
    control-evidence.ts   per-control test evidence from sealed assurance records
    risk-register.ts      register rows: statuses, filters, rationale/coverage flags
    register-import.ts    register-import semantics: header mapping, preview/plan, apply
    continuous-assurance.ts   BOM, vulnerability and advisory model (sealed, hash-chained)
    continuous-operations.ts  operations tab model: monitors, attack knowledge, imports
    osv-fetch.ts    live OSV.dev advisory fetch + merge into the sealed import path
    nvd-fetch.ts    live NVD advisory fetch
    monitor-scheduler.ts  which cadence monitors are due (pure)
    annex-mapping.ts      derived UN R155 Annex 5 threat/control mapping
    standards-coverage.ts derived work-product coverage matrix (advisory, all report formats)
    project-review.ts     whole-project review draft: findings + AI/built-in summary
    review-exchange.ts    review-by-file return leg: verify a response, adopt decisions only
    assessment-changes.ts records added/changed/removed since a sealed baseline
    assessment-diff.ts    exact before/after field diffs
    reporting.ts    report editions, completeness gates, claims, fingerprints + AI narrative drafting
    report-docx.ts the Word (.docx) renderer of the report (same sections as the Markdown one)
    zip.ts/xlsx.ts/docx.ts/xml.ts  zero-dependency OOXML writers (stored-ZIP container + XML parts)
    inflate.ts/zip-reader.ts/xlsx-reader.ts/csv.ts  zero-dependency readers for register import
    markdown.tsx    minimal markdown renderer
    dfd.ts          versioned automotive threat-rule pack and model validation
    architecture-threats.ts  STRIDE candidates materialized/refreshed into the TARA
    architecture-drafts.ts   asset drafts staged from the architecture diagram
    canvas-overlays.ts/canvas-boundaries.ts/canvas-viewport.ts/canvas-geometry.ts/tara-canvas-workspace.ts  TARA canvas model: overlays, boundary geometry, pan/zoom math, persisted workspace state
    tara-canvas-impact.ts     what a canvas edit or removal would break
    updater.ts      manual update check + public-key package verification
    download.ts     browser-download fallback for export/print
    *.test.ts       Vitest unit tests for the modules above
  components/
    Shell.tsx       sidebar + topbar
    Assistant.tsx   AI assistant panel
    ArchitectureCanvas.tsx  interactive DFD canvas + threat-path highlighting
    EvidenceLedger.tsx  provider provenance, assurance gaps and engineer decisions
    ReportDocument.tsx  professional, print-ready evidence-backed report renderer
    ErrorBoundary.tsx   contains a render error to the subtree that threw
    AnalysisSetupForm.tsx  new-analysis setup form + dialog (Home)
    EngineeringWorkflowGuide.tsx  role/handoff workflow guide
    AppearanceControls.tsx  theme and density selection
    ReportReadinessPanel.tsx / ReportExportDialog.tsx  report readiness checks + export dialog
    RiskModelEditor.tsx     Risk matrix tab: heatmap + risk-model editor
    ReadinessPolicyEditor.tsx  Risk matrix tab: treatment-coverage policy card
    ArchitectureElementIcon.tsx / ArchitectureFigure.tsx  element icons + static report figure
    icons.tsx       icon set
    builder/        item & asset editors, guided journey, risk/controls registers,
                    register-import dialog, review-response panel, assessment changes
    ui/             shared UI primitives (button, card, modal, tabs, table, tooltip, …);
                    index.ts re-exports what the former single ui.tsx held
    overlay/        OverlayHost: global search, command palette, shortcut sheet
    canvas/         TaraCanvasWorkspace — rail, command bar, minimap, status bar, saved views,
                    search dialog, context menu, object picker, paste/impact previews
    assurance/      assurance-case panels: goals, claims, treatment, test-evidence form
  views/            routed views (all lazy-loaded except Dashboard)
    Dashboard.tsx   command center: portfolio + per-project readiness
    TARAView.tsx    TARA workspace
    Architecture.tsx  architecture & data flows
    FunctionalSafety.tsx  functional safety & HARA
    Assurance.tsx   cybersecurity assurance case
    Governance.tsx  enterprise governance
    ContinuousAssurance.tsx  continuous product assurance (operations tab: ContinuousOperations.tsx)
    Library.tsx     threat intelligence library
    Reports.tsx     evidence & reports
    Settings.tsx    workspace settings
  styles/
    tokens.css      design tokens (color, type, space, radius, elevation, motion)
    base.css, layout.css, primitives.css, views.css, report.css, overlay.css,
    responsive.css, tara-canvas.css  component/page styles built on the tokens
src-tauri/src/lib.rs   Rust backend (storage, settings, AI streaming, provider test)
brand/                 mark, lockups and app-icon source; regeneration instructions
scripts/                lint-styles.mjs — design-token discipline gate, run via npm run lint:styles
.github/workflows/      ci.yml — typecheck, lint styles, test, build (frontend) + cargo check/test
                        (rust); release.yml — signed macOS (aarch64 + x86_64) and Windows
                        installers plus the updater manifest
```

## Methodology notes

Two complementary analyses are combined:

- **ISO/SAE 21434 (cybersecurity)** — damage scenario impact (S/F/O/P) × attack feasibility (five
  metrics) → risk value via a 5×5 matrix.
- **ISO 26262 (functional safety)** — hazardous events are classified with a HARA (Severity S0–S3,
  Exposure E0–E4, Controllability C0–C3) → ASIL (QM/A/B/C/D). ASIL is assigned to hazardous events
  and carried into safety goals after explicit review; it is never calculated from cybersecurity
  risk. Cybersecurity damage scenarios are linked as trace evidence through the TARA↔HARA interface.

Risk value is computed as `f(impact value, attack feasibility value)` using the project’s 5×5 matrix.
The oxTARA built-in matrix is the starting policy. Confirm the matrix and acceptance threshold with
your methodology owner before using them for engineering decisions. New analyses default to the
**Annex G-derived attack potential**: a 5-level adaptation of ISO/SAE 21434 Annex G that
interpolates its 4-level factor tables onto the 1–5 scale and splits its "High" band. Settings
("How Annex G is adapted") and the exported report's methodology section show the exact mapping.
**Average** and **Maximum** (a conservative choice) remain available. Settings separates the current analysis's method from the
device default for future analyses. The selected method is stored with the project and travels
with exported files; changing the future default never re-rates existing work.

Existing local analyses without a stored method retain a one-time capture of the pre-upgrade
device method. Older project packages recover their exported `meta.feasibilityMethod`. A legacy
file with neither field captures the method explicitly chosen on the importing device, or average
(the default before attack potential became the default for new analyses) when none was chosen,
with an explicit notice; review that choice because missing historical methodology cannot be
inferred.

By default risk values ≤ 2 are treated as acceptable and higher values require an explicit
treatment decision. Each project can carry its own matrix and acceptance threshold
(Reports → Risk matrix → Edit risk model), included in its exports and report. A captured model
can also be the device's default for new analyses. Projects may require a verified control with
passing evidence before a risk counts as treated (Reports → Risk matrix, "Treatment counts as
done when"); otherwise any non-rejected linked control counts as coverage, not proof of
effectiveness or residual-risk acceptance. The policy travels with the file and enters the report
fingerprint. The report documents the matrix and rating scales in full.

See the [engineering reliability review](docs/product/2026-10-13-engineering-reliability.md)
for the latest verified fixes, approval-baseline changes, and remaining priorities.

> **Disclaimer** — this tool supports cybersecurity and functional-safety engineering work products.
> It does not provide certification and does not replace responsible ISO 26262 or ISO/SAE 21434
> engineering judgement.
