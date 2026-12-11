# oxTARA features

This page lists what oxTARA does, in the order an engineer meets it. The [README](../README.md)
has the short version. [Methodology](methodology.md) explains how the numbers are calculated.

- [Start and find your work](#start-and-find-your-work)
- [Build the analysis](#build-the-analysis)
- [Controls and treatment](#controls-and-treatment)
- [Review and change control](#review-and-change-control)
- [Reports and exports](#reports-and-exports)
- [Advanced workspaces](#advanced-workspaces)
- [AI assistant (optional)](#ai-assistant-optional)
- [Files, storage and recovery](#files-storage-and-recovery)
- [Working in the app](#working-in-the-app)

## Start and find your work

- **Home and command center.** Each analysis shows its readiness (the share of the core analysis
  steps that are done), its priority risks, its treatment gaps and a suggested next action.
  Report publication checks are listed separately, in Reports. Portfolio totals leave out
  labelled training examples and show a missing count differently from zero. Home search finds
  analyses by name, vehicle or context, with assessment, training and attention filters.
- **Training example.** **Learn with an example** creates a small zonal-gateway practice analysis
  in one click. It has one item, one asset, a damage scenario, a threat scenario, an attack path
  and a control, plus a three-zone vehicle architecture and an example BOM with one
  vulnerability. It doubles as a six-step guided tour. Its ratings and evidence are synthetic
  teaching material.
- **Threat library.** 14 ready templates: infotainment, telematics/TCU, OTA backend, CAN/Ethernet
  backbone, central gateway, ADAS sensors, braking/steering, BMS, keyless entry, V2X, OBD-II,
  mobile app, cloud backend and EV charging. Each carries damage scenarios, threat scenarios,
  attack paths and mitigations, and adds to a project in one click.
- **Platform packs.** Curated asset and threat templates for Horizon Robotics and D-Robotics
  compute platforms. Each pack also has an architecture starter: a ready data-flow diagram to
  begin the canvas from. Packs are added explicitly and never feed automatic suggestions.

## Build the analysis

- **TARA workflow.** Item definition → assets → damage scenarios → threat scenarios (STRIDE) →
  attack paths → attack feasibility → risk values → controls and treatment.
- **Stable references.** Every item, asset, damage scenario, threat scenario, attack path and
  control carries a reference (`IT-001`, `AS-001`, `DS-001`, `TS-002`, `AP-003`, `MT-004`) that
  follows it into the editors, the register, search, exports and reports.
- **Rating with context.** Impact is rated 0–4 for safety, financial, operational and privacy.
  Feasibility is rated 1–5 on the five standard metrics: elapsed time, specialist expertise,
  knowledge of the item, window of opportunity and equipment. Every option explains its level
  (for example "5 — minutes (easiest for attacker)"). Feasibility is editable directly on the
  attack-path row, and the analysis's feasibility method is shown where ratings are made.
- **Rating rationale.** Damage scenarios and attack paths take an optional rationale. The
  register flags the ones that are missing.
- **Risk engine.** A 5×5 matrix turns impact and feasibility into a risk value from 1 (none) to
  5 (critical), with an accept, review or treat decision. Each project can carry its own matrix
  and acceptance threshold. See [Methodology](methodology.md).
- **TARA canvas.** An interactive vehicle data-flow diagram with automotive stencils, processes,
  data stores, external interactors, protocols, trust zones and explicit security-control
  properties. A versioned, deterministic rule pack proposes STRIDE threats you can review and
  insert; each keeps its rule-pack provenance. **Draft assets…** stages asset drafts from the
  diagram you have drawn. The canvas has a minimap, saved views, search, copy and paste,
  keyboard placement and moves, and a preview of what an edit or removal would break. Diagrams
  export as SVG or PNG. Risk and coverage overlays and attack-route tracing work on the diagram
  itself. The full tour: [The TARA canvas](canvas.md).

## Controls and treatment

- **Controls registry.** Controls are shared records that threats link to, so one measure is
  tracked once and cited once (`MT-004`). The **Controls** view lists each control with the
  threats it covers, an inline status and owner, its latest test-evidence result, merge and
  delete.
- **Control library.** Save a recurring control from one analysis and reuse it in any other on
  the same device. The library stores the title and description only; a reused control starts
  as proposed, and each project records its own status and evidence.
- **Evidence per control.** Record test evidence against one or more controls. Evidence is
  sealed (stored as a tamper-evident record that cannot be edited afterwards) through the same
  path as Product assurance.
- **Treatment decisions.** Avoid, reduce, share or retain, with a rationale and residual-risk
  result, recorded inside Analysis.
- **Treatment policy.** By default any linked control that has not been rejected counts as
  treatment coverage. A project can require a verified control with passing evidence instead
  (Reports → Risk matrix → "Treatment counts as done when"). The policy travels with the file
  and enters the report fingerprint.

## Review and change control

- **Risk register.** Every attack path across every asset in **Analysis → Risk register**, with
  search, initial-risk and review-state filters. Incomplete assessments stay visible. Rows open
  their source records or treatment decisions directly. Export the visible rows to Excel (.xlsx)
  or CSV with their references.
- **Register import.** **Import rows…** starts an analysis from an existing Excel or CSV register
  (yours, another tool's, or an oxTARA export). Every row is previewed before anything changes,
  and records match by reference first, then by name. Imported records start unassessed: risk
  values and treatment decisions are never taken from a flat file.
- **Baselines and change review.** Seal a baseline (a named, tamper-evident copy of the
  assessment) from the **Changes** tab in one step, or from Governance → Baselines. The first
  seal also records you as the local project owner. Compare today's analysis with a baseline to
  see exact before and after values, changed supporting evidence and treatment decisions that
  may now be stale, and jump to each affected record.
- **Review draft.** The **Review draft** register tab collects the day's judgement items into one
  ordered list: undecided treatments, decisions that may be stale since the last baseline,
  unassessed threats, control-evidence advisories and missing rationales. An optional summary
  paragraph comes from the AI assistant or, without one, from a built-in summary; its source is
  always shown.
- **Review by file.** Send a project package to a colleague. When they return it,
  **Risk register → Review response → Load review response…** checks that it is the same
  analysis, lists every treatment decision they added or changed (before and after), and adopts
  the ones you accept in one undoable edit. Only decisions, with their rationale and residual
  results, are adopted; initial ratings and scope are never taken from the response.
- **Team review service (optional).** A separate server in
  [`services/team-review`](../services/team-review/README.md) adds GitHub sign-in, a browser review
  portal and signed approval receipts that Governance can import and verify. No live deployment
  has been verified yet.

## Reports and exports

- **Report Studio.** Executive, engineering, assurance and supplier editions compiled from the
  live analysis. It shows publication checks, claim-level source tracing, revision and baseline
  status, and a "What's left before approval" checklist. **Approve baseline** stays disabled,
  with the reason shown, until the blocking checks clear. Approval needs a reviewer other than
  the person who prepared the report.
- **Formats.** Word (.docx) with styled headings and tables for review mark-up, print-ready PDF
  through the system print dialog, and Markdown. The Word and Markdown exports end with a claim
  trace that lists each claim ID with its sources. The whole project exports as a JSON package.
  The Word, Excel and ZIP writers are built in, with no third-party document library.
- **Approval stays honest.** Approval baselines bind the BOM and vulnerability evidence,
  governance coverage, document-control fields and narrative state. A changed input demotes the
  effective approval without erasing its history. An accepted narrative is used only while its
  source fingerprint is still current.
- **Standards coverage.** A **Coverage** tab, and a section in every report format, shows where
  the evidence for each ISO/SAE 21434 and ISO 26262 work product lives and its current state.
  It also includes GB 44495-2024 and GB 44496-2024 rows and an advisory UN R155 Annex 5 mapping
  of threats and controls. Organisation-wide compliance stays outside the workbench.
- **Assurance case.** Reports → **Assurance case** shows a GSN argument derived from the
  analysis: a top goal, the treatment strategy for threats above the threshold, goals per threat
  and per control, and solution nodes backed by sealed test evidence.
- **Engineering handoff.** ReqIF 1.2 packages for Polarion, IBM DOORS, Codebeamer and similar
  tools (cybersecurity goals, controls, priority threats and safety goals, with trace links), and
  Jira-compatible CSV for open or unverified controls and priority treatments.

## Advanced workspaces

These sit in the sidebar's Advanced group. The everyday flow links to them when they are
relevant, for example from a safety-relevant damage scenario or an uncovered threat, and a
"Go further" panel appears once the core analysis steps are recorded.

- **Functional safety (ISO 26262).** A concept-phase workbench: hazardous events with
  Severity/Exposure/Controllability and the resulting QM or ASIL A–D, mandatory rationale,
  explicit engineer acceptance, and baseline approval by a reviewer other than the owner. Safety
  goals record the safe state, the fault tolerant time interval (FTTI) and verification intent.
  The TARA↔HARA interface traces cybersecurity damage scenarios without mixing cyber risk and
  ASIL. Unselected ratings stay unrated; explicit zero ratings are valid.
- **Assurance case.** ISO/SAE 21434 cybersecurity goals (clause 9.4), claims (clause 9.5) and
  treatment decisions, each traced to the TARA, with the cybersecurity assurance level (CAL).
- **Product assurance.** A bill of materials, vulnerabilities, VEX statements and advisories,
  kept as a sealed, hash-chained record. In the desktop app, fetch the day's advisories from
  OSV.dev for every component with a package URL, and from the NVD for components with a CPE (no
  API key needed). The browser build imports a pasted OSV export or generic advisory JSON instead.
  Daily or weekly monitors run while oxTARA is open, and each run leaves a sealed receipt. A
  resolved finding is raised again only if its condition clears and returns, gets more severe, or
  exposes different components. Every tab has a "When to use this" line and a "Start here" guide.
- **Governance.** Members and roles, review status with an independent reviewer and an approver,
  baselines, an audit chain, and import of signed team-review approval receipts.

## AI assistant (optional)

The assistant is off the critical path: nothing it drafts enters the analysis or a report until an
engineer accepts it, and the built-in knowledge base works with no key or network.

- **Drafting.** Drafts assets, damage scenarios, threat scenarios, attack paths and mitigations for
  the current selection, with one-click insertion. Free-form chat answers questions about
  methodology, STRIDE, feasibility, ISO/SAE 21434 and mitigations. Responses stream token by token.
- **Providers.** A named provider pool with presets for OpenAI, Anthropic, Gemini, DeepSeek,
  OpenRouter, Groq, Ollama and LM Studio, plus custom OpenAI-compatible endpoints. Choose one
  provider manually, or let oxTARA fall back by priority when a provider fails before sending any
  content. See [Model providers](model-providers.md).
- **AI evidence ledger.** Every structured generation is kept with its provider, model, routing,
  prompt and context fingerprints, normalised output, confidence, assumptions, declared evidence
  and verification gaps. Engineers accept, reject or inspect each result, and oxTARA notices when
  accepted content is later edited or removed. The ledger appears in the report and exports as
  JSON.

## Files, storage and recovery

- **Local storage.** Desktop projects auto-save as JSON in the operating system's application-data
  directory; the browser build uses `localStorage`. API keys on desktop live in the OS credential
  store (Keychain, Credential Manager or Secret Service), not in settings files.
- **Project files.** Export a project from any Home card and import it on another device, keeping
  its id. A project with the same id is replaced only after confirmation. Imports validate record
  structure, identities, rating ranges and methodology before anything is replaced; unsupported
  methods, invalid custom matrices and tampered assurance history are refused.
- **Trash.** Moving an analysis to Trash keeps its complete content and latest edits. Restore never
  overwrites an existing project, and recovery copies stay until you delete them permanently.
- **Undo.** Delete toasts carry an Undo button, and destructive actions use an in-app confirmation
  that starts on Cancel.
- **Updates.** Settings → Software updates checks for updates on request and verifies packages
  against the public key built into the app.

## Working in the app

- **Search and commands.** Project-wide search (⌘F / Ctrl+F), a command palette and a shortcut
  sheet.
- **Plain-language terms.** HARA, S/E/C, ASIL, QM, FTTI, safe state, VEX, attack potential and CAL
  show a one-line definition on hover or keyboard focus where each first appears.
- **Keyboard and accessibility.** The main flows, including canvas placement, work from the
  keyboard. See the [keyboard](product/keyboard-validation.md) and
  [accessibility](product/accessibility-validation.md) validation notes.
- **Appearance.** Light and dark themes and two densities.
