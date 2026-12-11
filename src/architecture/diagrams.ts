import type { Diagram, DiagramCell, DiagramNode } from "./diagram.ts";

/**
 * The architecture diagrams. scripts/render-architecture.mjs writes them to
 * docs/architecture/<id>.svg, which the README, docs/architecture.md and the website show.
 *
 * Coordinates are in a 960-wide drawing. src/architecture/diagrams.test.ts checks that every
 * label fits its box and every box fits the drawing, so a longer label fails a test instead
 * of spilling out, and that the files match this source.
 */

const across = (x1: number, y: number, x2: number) => `M${x1} ${y} H${x2}`;
const down = (x: number, y1: number, y2: number) => `M${x} ${y1} V${y2}`;
/** An S-curve that leaves and arrives horizontally. */
const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const mid = (x1 + x2) / 2;
  return `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
};

/* ------------------------------------------------------------------ overview */

const SHELL: [string, string][] = [
  ["Storage", "Project and settings files"],
  ["Trash", "Restore or purge projects"],
  ["Secrets", "API keys in the OS keychain"],
  ["File dialogs", "Import and export files"],
  ["AI streaming", "SSE and NDJSON, cancellable"],
  ["Advisories", "OSV.dev and NVD fetches"],
  ["Updater", "Signed packages, verified"],
];
const SHELL_Y = (index: number) => 48 + index * 68;
const SHELL_MID = (index: number) => SHELL_Y(index) + 28;

const overview: Diagram = {
  id: "overview",
  width: 960,
  height: 560,
  title: "How oxTARA fits together",
  summary: "A React workbench on a small Rust shell. Everything runs on your computer; the network is used only when you ask.",
  groups: [
    { x: 20, y: 16, w: 424, h: 528, title: "Workbench · React 19 + TypeScript", tone: "accent" },
    { x: 468, y: 16, w: 232, h: 528, title: "Shell · Tauri 2 + Rust" },
    { x: 724, y: 16, w: 216, h: 224, title: "On your computer", tone: "ok" },
    { x: 724, y: 256, w: 216, h: 288, title: "Online, only on request", tone: "info" },
  ],
  nodes: [
    { x: 36, y: 48, w: 392, h: 68, title: "Workspaces", lines: ["Home, Analysis, Guidance, Reports, Settings", "Canvas, safety, assurance, governance, product"] },
    {
      x: 36,
      y: 126,
      w: 392,
      h: 86,
      title: "Domain logic · src/lib",
      lines: ["Risk engine, feasibility methods, matrix, CAL", "Controls, evidence, treatment, record references", "Reports, review, baselines, audit chain"],
      tone: "accent",
    },
    { x: 36, y: 222, w: 392, h: 68, title: "Threat library and training example", lines: ["14 templates and platform packs", "A guided gateway analysis with synthetic ratings"] },
    { x: 36, y: 300, w: 392, h: 68, title: "Project state", lines: ["Autosave, undo history, Trash", "Search, command palette, keyboard shortcuts"] },
    { x: 36, y: 378, w: 392, h: 68, title: "AI assistant · optional", lines: ["Structured drafts from the model you choose", "Evidence ledger: an engineer accepts or rejects"], tone: "info" },
    { x: 36, y: 456, w: 392, h: 68, title: "Office formats, built in", lines: ["Word, Excel, CSV, Markdown, ReqIF, Jira CSV", "Written and read with no extra dependencies"] },
    ...SHELL.map(([title, line], index): DiagramNode => ({ x: 484, y: SHELL_Y(index), w: 200, h: 56, title, lines: [line], tone: index === 2 ? "warn" : "plain" })),
    { x: 740, y: 48, w: 184, h: 52, title: "Project files", lines: ["One JSON file per analysis"], tone: "ok" },
    { x: 740, y: 110, w: 184, h: 52, title: "OS keychain", lines: ["macOS, Windows, Linux"], tone: "warn" },
    { x: 740, y: 172, w: 184, h: 52, title: "Exports", lines: ["Reports and registers"], tone: "ok" },
    { x: 740, y: 288, w: 184, h: 68, title: "Model providers", lines: ["OpenAI-compatible,", "Anthropic, Gemini, Ollama"], tone: "info" },
    { x: 740, y: 366, w: 184, h: 46, title: "Advisory feeds", lines: ["OSV.dev and the NVD"], tone: "info" },
    { x: 740, y: 422, w: 184, h: 46, title: "GitHub Releases", lines: ["Installers, latest.json"], tone: "info" },
    { x: 740, y: 478, w: 184, h: 46, title: "Team review service", lines: ["Self-hosted, optional"], tone: "warn" },
  ],
  flows: [
    // The workbench calls the shell through Tauri commands: a bus between the two columns.
    { d: down(452, 76, 484), tone: "accent", quiet: true, arrow: false },
    ...[169, 334, 412, 490].map((y) => ({ d: across(428, y, 452), tone: "accent" as const, arrow: false })),
    ...SHELL.map((_, index) => ({ d: across(452, SHELL_MID(index), 482), tone: "accent" as const })),
    { d: curve(684, SHELL_MID(0), 738, 70), tone: "ok" },
    { d: curve(684, SHELL_MID(1), 738, 84), tone: "ok" },
    { d: curve(684, SHELL_MID(2), 738, 136), tone: "warn" },
    { d: curve(684, SHELL_MID(3), 738, 198), tone: "ok" },
    { d: curve(684, SHELL_MID(4), 738, 322), tone: "info" },
    { d: curve(684, SHELL_MID(5), 738, 389), tone: "info" },
    { d: curve(684, SHELL_MID(6), 738, 445), tone: "info" },
    // Review snapshots and signed receipts travel as files you move.
    { d: "M924 198 H950 V501 H926", tone: "warn", dashed: true, speed: 3.2 },
  ],
  legend: [
    { tone: "accent", text: "Tauri commands to the shell" },
    { tone: "ok", text: "Files on your computer" },
    { tone: "info", text: "Network, only when asked" },
    { tone: "warn", text: "Keys, and review files" },
  ],
};

/* -------------------------------------------------------------------- rating */

/** The default 5×5 matrix: rows are feasibility 1..5, columns impact value 1..5. */
const MATRIX = [
  [1, 1, 1, 2, 2],
  [1, 1, 2, 2, 3],
  [1, 2, 2, 3, 3],
  [2, 2, 3, 3, 4],
  [2, 3, 3, 4, 5],
] as const;
const CELL = { x: 544, y: 112, w: 32, h: 26, gap: 4 };
const cellX = (impact: number) => CELL.x + (impact - 1) * (CELL.w + CELL.gap);
const cellY = (feasibility: number) => CELL.y + (5 - feasibility) * (CELL.h + CELL.gap);

const matrixCells: DiagramCell[] = MATRIX.flatMap((row, f) =>
  row.map((risk, i): DiagramCell => ({
    x: cellX(i + 1),
    y: cellY(f + 1),
    w: CELL.w,
    h: CELL.h,
    risk: risk as DiagramCell["risk"],
    label: String(risk),
    // The worked example lands on feasibility 3, impact value 4.
    step: f + 1 === 3 && i + 1 === 4 ? 2 : undefined,
  })),
);

const rating: Diagram = {
  id: "rating",
  width: 960,
  height: 452,
  title: "One attack path, rated",
  summary: "Impact and feasibility meet in the project's risk matrix; anything above the threshold needs a treatment decision.",
  nodes: [
    { x: 20, y: 40, w: 230, h: 84, title: "Impact ratings", reference: "DS-001", lines: ["Safety 3, Financial 2", "Operational 2, Privacy 0"], step: 0, tone: "accent" },
    { x: 290, y: 48, w: 210, h: 68, title: "Impact value 4", lines: ["The highest rating, plus one"], step: 0, tone: "accent" },
    {
      x: 20,
      y: 196,
      w: 230,
      h: 124,
      title: "Feasibility metrics",
      reference: "AP-001",
      lines: ["Elapsed time 4", "Specialist expertise 3", "Knowledge of the item 3", "Window of opportunity 4", "Equipment 3"],
      step: 1,
      tone: "accent",
    },
    { x: 290, y: 212, w: 210, h: 92, title: "Annex G attack potential", lines: ["1 + 6 + 7 + 1 + 4 = 19 points", "14 to 19 points: feasibility 3", "Or average, or maximum"], step: 1, tone: "accent" },
    { x: 544, y: 300, w: 176, h: 52, title: "Risk value 3", lines: ["Medium"], step: 2, tone: "accent" },
    { x: 544, y: 372, w: 176, h: 52, title: "CAL suggestion", lines: ["Never written for you"], step: 3 },
    { x: 756, y: 40, w: 184, h: 68, title: "Above the threshold", lines: ["Risk 3 > acceptable 2", "Needs a decision"], step: 3, tone: "warn" },
    { x: 756, y: 140, w: 184, h: 68, title: "Treatment decision", lines: ["Avoid, reduce, share", "or retain, with rationale"], step: 3, tone: "warn" },
    { x: 756, y: 240, w: 184, h: 84, title: "Control", reference: "MT-004", lines: ["Owner, status, evidence", "Treated once it passes"], step: 4, tone: "ok" },
    { x: 756, y: 356, w: 184, h: 68, title: "Residual risk", lines: ["Rated again, per path"], step: 4, tone: "ok" },
  ],
  cells: matrixCells,
  notes: [
    { x: CELL.x, y: CELL.y - 14, text: "Risk matrix, 5 × 5", mono: true },
    { x: CELL.x + 88, y: cellY(1) + CELL.h + 20, text: "Impact value 1 → 5", anchor: "middle" },
    { x: CELL.x - 10, y: cellY(5) + 17, text: "5", anchor: "end", mono: true },
    { x: CELL.x - 10, y: cellY(1) + 17, text: "1", anchor: "end", mono: true },
  ],
  flows: [
    { d: across(250, 82, 288), tone: "accent", step: 0 },
    { d: across(250, 258, 288), tone: "accent", step: 1 },
    { d: `M500 82 H${cellX(4) + CELL.w / 2} V${CELL.y - 4}`, tone: "accent", step: 2 },
    { d: `M500 258 H522 V${cellY(3) + CELL.h / 2} H${CELL.x - 4}`, tone: "accent", step: 2 },
    { d: down(632, cellY(1) + CELL.h + 26, 298), tone: "accent", step: 2 },
    { d: `M720 326 H738 V74 H754`, tone: "warn", step: 3 },
    { d: down(848, 108, 138), tone: "warn", step: 3 },
    { d: down(632, 352, 370), tone: "plain", step: 3 },
    { d: down(848, 208, 238), tone: "ok", step: 4 },
    { d: down(848, 324, 354), tone: "ok", step: 4 },
  ],
  steps: { count: 5, seconds: 2.4 },
};

/* ------------------------------------------------------------------- records */

const RECORD_X = [20, 260, 500, 740];

const records: Diagram = {
  id: "records",
  width: 960,
  height: 320,
  title: "From the item to an approved report",
  summary: "Each record carries a stable reference into the register, every export and the report.",
  nodes: [
    { x: RECORD_X[0], y: 40, w: 200, h: 84, title: "Item", reference: "IT-001", lines: ["The system and", "its boundary"], step: 0, tone: "accent" },
    { x: RECORD_X[1], y: 40, w: 200, h: 84, title: "Asset", reference: "AS-001", lines: ["What needs", "protecting"], step: 1, tone: "accent" },
    { x: RECORD_X[2], y: 40, w: 200, h: 84, title: "Damage", reference: "DS-001", lines: ["Safety, financial,", "operational, privacy"], step: 2, tone: "accent" },
    { x: RECORD_X[3], y: 40, w: 200, h: 84, title: "Threat", reference: "TS-001", lines: ["STRIDE, for", "each asset"], step: 3, tone: "accent" },
    { x: RECORD_X[3], y: 180, w: 200, h: 84, title: "Attack path", reference: "AP-001", lines: ["Steps and the five", "feasibility metrics"], step: 4, tone: "accent" },
    { x: RECORD_X[2], y: 180, w: 200, h: 84, title: "Control", reference: "MT-004", lines: ["Shared, with sealed", "test evidence"], step: 5, tone: "ok" },
    { x: RECORD_X[1], y: 180, w: 200, h: 84, title: "Treatment", lines: ["Decision, rationale", "and residual risk"], step: 6, tone: "warn" },
    { x: RECORD_X[0], y: 180, w: 200, h: 84, title: "Report", lines: ["Claims traced to records,", "approved by a reviewer"], step: 7, tone: "ok" },
  ],
  flows: [
    { d: across(220, 82, 258), tone: "accent", step: 0 },
    { d: across(460, 82, 498), tone: "accent", step: 1 },
    { d: across(700, 82, 738), tone: "accent", step: 2 },
    { d: down(840, 124, 178), tone: "accent", step: 3 },
    { d: across(740, 222, 702), tone: "ok", step: 4 },
    { d: across(500, 222, 462), tone: "warn", step: 5 },
    { d: across(260, 222, 222), tone: "ok", step: 6 },
  ],
  notes: [{ x: 480, y: 300, text: "The register, Excel and CSV exports, ReqIF and the report all cite the same references.", anchor: "middle" }],
  steps: { count: 8, seconds: 1.5 },
};

/* -------------------------------------------------------------------- canvas */

const PIPE_X = [20, 208, 396, 584, 772];

const canvas: Diagram = {
  id: "canvas",
  width: 960,
  height: 340,
  title: "From a diagram to threats",
  summary: "Draw the vehicle's data flows; a versioned rule pack proposes STRIDE threats, and only the ones you pick enter the TARA.",
  groups: [
    { x: 20, y: 16, w: 280, h: 150, title: "Connectivity domain", tone: "info" },
    { x: 340, y: 16, w: 280, h: 150, title: "Vehicle perimeter", tone: "accent" },
    { x: 660, y: 16, w: 280, h: 150, title: "Safety domain", tone: "ok" },
  ],
  nodes: [
    { x: 60, y: 60, w: 200, h: 64, title: "Telematics unit", lines: ["Process / ECU"] },
    { x: 380, y: 60, w: 200, h: 64, title: "Central gateway", lines: ["Process / ECU"], tone: "accent" },
    { x: 700, y: 60, w: 200, h: 64, title: "Braking ECU", lines: ["Process / ECU"], tone: "ok" },
    { x: PIPE_X[0], y: 214, w: 164, h: 76, title: "Draw the system", lines: ["Zones, ECUs, flows"], step: 0, tone: "accent" },
    { x: PIPE_X[1], y: 214, w: 164, h: 76, title: "Check the model", lines: ["Gaps and warnings"], step: 1, tone: "warn" },
    { x: PIPE_X[2], y: 214, w: 164, h: 76, title: "Rule pack", lines: ["tara-automotive-dfd", "version 1.1.0"], step: 2, tone: "accent" },
    { x: PIPE_X[3], y: 214, w: 164, h: 76, title: "STRIDE threats", lines: ["Each with a reason", "and a treatment"], step: 3, tone: "warn" },
    { x: PIPE_X[4], y: 214, w: 168, h: 76, title: "Into the TARA", lines: ["Only what you pick"], step: 4, tone: "ok" },
  ],
  flows: [
    { d: across(260, 92, 378), tone: "accent" },
    { d: across(580, 92, 698), tone: "accent" },
    ...PIPE_X.slice(0, 4).map((x, index) => ({ d: across(x + 164, 252, PIPE_X[index + 1] - 2), tone: "accent" as const, step: index })),
  ],
  notes: [
    { x: 319, y: 84, text: "Diagnostics", anchor: "middle" },
    { x: 639, y: 84, text: "CAN FD", anchor: "middle" },
    { x: 320, y: 152, text: "crosses a trust boundary", anchor: "middle", tone: "warn", step: 1 },
    { x: 640, y: 152, text: "crosses a trust boundary", anchor: "middle", tone: "warn", step: 1 },
    { x: 480, y: 320, text: "The same model drafts assets from the diagram, and every threat keeps the rule that produced it.", anchor: "middle" },
  ],
  steps: { count: 5, seconds: 2.2 },
};

/* ----------------------------------------------------------------- assistant */

const assistant: Diagram = {
  id: "assistant",
  width: 960,
  height: 330,
  title: "The optional AI assistant",
  summary: "It drafts; an engineer decides. Nothing it writes enters the analysis or a report until someone accepts it.",
  nodes: [
    { x: 20, y: 40, w: 200, h: 84, title: "You ask", lines: ["Draft assets, threats,", "paths or controls"], step: 0, tone: "accent" },
    { x: 260, y: 40, w: 200, h: 84, title: "Rust shell", lines: ["Adds the API key from", "the OS keychain"], step: 1, tone: "warn" },
    { x: 500, y: 40, w: 200, h: 84, title: "Model provider", lines: ["OpenAI-compatible,", "Anthropic or Gemini"], step: 2, tone: "info" },
    { x: 740, y: 40, w: 200, h: 84, title: "Or Ollama, locally", lines: ["Nothing leaves", "your computer"], step: 2, tone: "info" },
    { x: 740, y: 196, w: 200, h: 84, title: "Streamed reply", lines: ["Cancellable, parsed into", "a structured draft"], step: 3, tone: "accent" },
    { x: 500, y: 196, w: 200, h: 84, title: "Evidence ledger", lines: ["Prompt version, model", "and a fingerprint"], step: 4, tone: "ok" },
    { x: 260, y: 196, w: 200, h: 84, title: "You review", lines: ["Accept or reject", "each item"], step: 5, tone: "ok" },
    { x: 20, y: 196, w: 200, h: 84, title: "Into the analysis", lines: ["Only what you accept"], step: 5, tone: "ok" },
  ],
  flows: [
    { d: across(220, 82, 258), tone: "accent", step: 0 },
    { d: across(460, 82, 498), tone: "info", step: 1 },
    { d: "M380 40 V24 H840 V38", tone: "info", step: 1 },
    { d: "M600 124 V160 H810 V194", tone: "info", step: 2 },
    { d: down(870, 124, 194), tone: "info", step: 2 },
    { d: across(740, 238, 702), tone: "accent", step: 3 },
    { d: across(500, 238, 462), tone: "ok", step: 4 },
    { d: across(260, 238, 222), tone: "ok", step: 5 },
  ],
  notes: [{ x: 480, y: 316, text: "API keys stay in the OS keychain, never in a project or settings file.", anchor: "middle" }],
  steps: { count: 6, seconds: 2 },
};

/* -------------------------------------------------------------------- review */

const REVIEW_X = [20, 208, 396, 584, 772];

const review: Diagram = {
  id: "review",
  width: 960,
  height: 320,
  title: "Review and approval",
  summary: "Seal what was assessed, show exactly what changed, and let someone who did not prepare the report approve it.",
  nodes: [
    { x: REVIEW_X[0], y: 108, w: 164, h: 84, title: "Seal a baseline", lines: ["Hash-chained", "audit record"], step: 0, tone: "accent" },
    { x: REVIEW_X[1], y: 108, w: 164, h: 84, title: "Changes", lines: ["Exact before and", "after values"], step: 1, tone: "accent" },
    { x: REVIEW_X[2], y: 40, w: 164, h: 84, title: "Review by file", lines: ["Decisions come back;", "you adopt each one"], step: 2, tone: "warn" },
    { x: REVIEW_X[2], y: 176, w: 164, h: 84, title: "Team review", lines: ["GitHub sign-in,", "signed receipts"], step: 2, tone: "warn" },
    { x: REVIEW_X[3], y: 108, w: 164, h: 84, title: "Report checks", lines: ["Blocking items, each", "with a Fix link"], step: 3, tone: "warn" },
    { x: REVIEW_X[4], y: 40, w: 168, h: 84, title: "Approval", lines: ["By someone who did", "not prepare it"], step: 4, tone: "ok" },
    { x: REVIEW_X[4], y: 176, w: 168, h: 84, title: "Report editions", lines: ["Word, PDF, Markdown", "for four audiences"], step: 5, tone: "ok" },
  ],
  flows: [
    { d: across(184, 150, 206), tone: "accent", step: 0 },
    { d: curve(372, 150, 394, 82), tone: "accent", step: 1 },
    { d: curve(372, 150, 394, 218), tone: "accent", step: 1 },
    { d: curve(560, 82, 582, 150), tone: "warn", step: 2 },
    { d: curve(560, 218, 582, 150), tone: "warn", step: 2 },
    { d: curve(748, 150, 770, 82), tone: "ok", step: 3 },
    { d: down(856, 124, 174), tone: "ok", step: 4 },
  ],
  notes: [{ x: 480, y: 300, text: "Returned decisions are adopted only when you accept them; receipts are verified before import.", anchor: "middle" }],
  steps: { count: 6, seconds: 2 },
};

/* ------------------------------------------------------------------- release */

const RELEASE_X = [20, 208, 396, 584, 772];

const release: Diagram = {
  id: "release",
  width: 960,
  height: 330,
  title: "Build and release",
  summary: "Every change passes the same checks; a version tag builds the installers and signed update files into a draft release.",
  groups: [{ x: RELEASE_X[2] - 8, y: 16, w: 180, h: 270, title: "Build matrix" }],
  nodes: [
    { x: RELEASE_X[0], y: 108, w: 164, h: 100, title: "Pull request", lines: ["Lint, unit, DOM,", "keyboard, a11y,", "benchmarks, build"], step: 0, tone: "accent" },
    { x: RELEASE_X[1], y: 108, w: 164, h: 100, title: "Tag vX.Y.Z", lines: ["Version check,", "then the full CI", "again"], step: 1, tone: "accent" },
    { x: RELEASE_X[2], y: 48, w: 164, h: 64, title: "macOS", lines: ["Apple silicon"], step: 2, small: true },
    { x: RELEASE_X[2], y: 126, w: 164, h: 64, title: "macOS", lines: ["Intel"], step: 2, small: true },
    { x: RELEASE_X[2], y: 204, w: 164, h: 64, title: "Windows", lines: ["MSI and setup.exe"], step: 2, small: true },
    { x: RELEASE_X[3], y: 108, w: 164, h: 100, title: "Draft release", lines: ["Installers and", "signed update files;", "published by hand"], step: 3, tone: "ok" },
    { x: RELEASE_X[4], y: 108, w: 168, h: 100, title: "In the app", lines: ["Settings checks for", "updates and verifies", "the signature"], step: 4, tone: "ok" },
  ],
  flows: [
    { d: across(184, 158, 206), tone: "accent", step: 0 },
    { d: curve(372, 158, 394, 80), tone: "accent", step: 1 },
    { d: across(372, 158, 394), tone: "accent", step: 1 },
    { d: curve(372, 158, 394, 236), tone: "accent", step: 1 },
    { d: curve(560, 80, 582, 158), tone: "ok", step: 2 },
    { d: across(560, 158, 582), tone: "ok", step: 2 },
    { d: curve(560, 236, 582, 158), tone: "ok", step: 2 },
    { d: across(748, 158, 770), tone: "ok", step: 3 },
  ],
  notes: [{ x: 480, y: 312, text: "The installers are not notarized or code-signed yet; update packages are signed and checked.", anchor: "middle" }],
  steps: { count: 5, seconds: 2.2 },
};


/* ------------------------------------------------------------- canvas model */

const DRAW: [string, string, string][] = [
  ["26 automotive stencils", "ECUs, data stores", "and external actors"],
  ["Data flows", "A protocol and seven", "modeled controls"],
  ["Trust zones", "The boundaries", "a flow can cross"],
  ["Security profiles", "Authentication, secure", "boot, audit logging"],
];
const GIVES: [string, string][] = [
  ["STRIDE threats", "From the rule pack, each with its reason and a fix"],
  ["Risk and coverage overlays", "Threat severity and coverage on the diagram itself"],
  ["Attack-route tracing", "Numbered hops from an entry point along the flows"],
  ["Asset drafts", "Staged from what you drew, for you to accept"],
  ["SVG and PNG export", "The diagram for reports and reviews"],
  ["Into the TARA", "Only the threats you pick, with their provenance"],
];
const LENSES: [string, string][] = [
  ["System", "Today"],
  ["Assets & Harm", "Planned"],
  ["Threats", "Planned"],
  ["Attack Paths", "Planned"],
  ["Risk Treatment", "Planned"],
];

const canvasModel: Diagram = {
  id: "canvas-model",
  width: 960,
  height: 484,
  title: "Inside the TARA canvas",
  summary: "One model of the vehicle. You draw it once; the checks, threats, overlays, routes and drafts all read from it.",
  groups: [
    { x: 20, y: 16, w: 212, h: 356, title: "You draw", tone: "accent" },
    { x: 536, y: 16, w: 404, h: 356, title: "It gives you", tone: "ok" },
    { x: 20, y: 392, w: 920, h: 84, title: "Lenses on the same model" },
  ],
  nodes: [
    ...DRAW.map(([title, a, b], index): DiagramNode => ({ x: 36, y: 48 + index * 80, w: 180, h: 70, title, lines: [a, b], tone: "accent" })),
    { x: 268, y: 92, w: 232, h: 132, title: "Canvas model", lines: ["Elements, flows and zones", "with their properties", "Undo, groups and locks", "Saved views, search, outline"], tone: "accent" },
    { x: 268, y: 262, w: 232, h: 76, title: "Model check", lines: ["ISO/SAE 21434 completeness", "messages as you draw"], tone: "warn" },
    ...GIVES.map(([title, line], index): DiagramNode => ({ x: 552, y: 48 + index * 54, w: 372, h: 46, title, lines: [line], tone: index === 5 ? "ok" : "plain" })),
    ...LENSES.map(([title, line], index): DiagramNode => ({ x: 36 + index * 180, y: 416, w: 165, h: 52, title, lines: [line], tone: index === 0 ? "accent" : "muted", small: true })),
  ],
  flows: [
    ...DRAW.map((_, index) => ({ d: curve(216, 83 + index * 80, 266, 124 + index * 24), tone: "accent" as const })),
    { d: down(384, 224, 260), tone: "warn" },
    ...GIVES.map((_, index) => ({ d: curve(500, 158, 550, 71 + index * 54), tone: index === 5 ? ("ok" as const) : ("accent" as const) })),
  ],
};

export const DIAGRAMS: readonly Diagram[] = [overview, rating, records, canvas, canvasModel, assistant, review, release];
