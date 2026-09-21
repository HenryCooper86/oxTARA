// oxTARA — the semantic layer of register import: what a flat CSV/XLSX row means to a TARA
// model, and what importing it may and may not do. Both readers (csv.ts, xlsx-reader.ts)
// produce plain grids; this module owns every judgement:
//
//   * Header columns are located by name (oxTARA's own export headers plus common synonyms).
//   * A row hangs on its threat: matched first by record ref (TS-002 / AP-003 — the round-trip
//     case), then by the exact item+asset+threat(+path) name chain.
//   * Importing creates records (items, assets, threats, attack paths) in their unassessed
//     default state. It NEVER imports risk values, impact ratings or feasibility metrics:
//     risk in oxTARA is computed from evidence a flat register does not carry, and a number
//     without evidence would launder someone else's rating into the risk claims. It never
//     records treatment decisions either — those need an engineer's rationale.
//   * Values from the file apply only to records the import itself creates; an existing,
//     matched record is never edited except by gaining a genuinely new attack path.
import { newAsset, newAttackPath, newItem, newThreat, STRIDE_LABELS } from "./engine";
import type { StrideCat, ThreatScenario, Project } from "./types";
import type { SheetCell } from "./xlsx-reader";

export interface RegisterImportRow {
  index: number;
  item: string;
  asset: string;
  threat: string;
  path?: string;
  ref?: string;
  threatRef?: string;
  stride?: string;
  rationale?: string;
  warnings: string[];
}

export interface RegisterImportPlanRow {
  row: RegisterImportRow;
  /** The path (or threat, for path-less rows) this row resolves to, when it already exists. */
  matchedKind: "path" | "threat" | null;
  matchedRef: string | null;
  /** Records this row would create, outermost first. */
  creates: ("item" | "asset" | "threat" | "path")[];
}

export interface RegisterImportPlan {
  rows: RegisterImportPlanRow[];
  warnings: string[];
  createCounts: { item: number; asset: number; threat: number; path: number };
}

/** Header names are matched case-insensitively after trim; first alias wins. */
const COLUMN_ALIASES: Record<keyof Omit<RegisterImportRow, "index" | "warnings">, string[]> = {
  item: ["item", "item definition", "item name", "item id"],
  asset: ["asset", "asset name", "asset id"],
  threat: ["threat", "threat scenario", "threat name", "scenario", "threat title"],
  path: ["attack path", "attackpath", "path", "attack vector", "vector"],
  ref: ["record ref", "ref", "reference", "ap ref", "record id"],
  threatRef: ["threat ref"],
  stride: ["stride", "stride category"],
  rationale: ["feasibility rationale", "rationale", "attack rationale"],
};

const IGNORED_COLUMNS: { aliases: string[]; warning: string }[] = [
  { aliases: ["initial risk", "risk", "risk value", "residual risk", "impact", "impact value", "attack feasibility"], warning: "Risk and rating columns are not imported — oxTARA computes risk from recorded evidence." },
  { aliases: ["treatment", "treatment decision", "review status", "decision"], warning: "Treatment and review columns are not imported — record decisions in oxTARA with a rationale." },
];

function normalizeHeader(cell: SheetCell): string {
  return String(cell ?? "").trim().toLocaleLowerCase();
}

const strideOf = (label: string | undefined): StrideCat | undefined => {
  if (!label) return undefined;
  const normalized = label.trim().toLocaleLowerCase();
  return (Object.keys(STRIDE_LABELS) as StrideCat[]).find((category) => STRIDE_LABELS[category].toLocaleLowerCase() === normalized);
};

function text(cell: SheetCell | undefined): string | undefined {
  if (cell === null || cell === undefined) return undefined;
  const value = String(cell).trim();
  return value === "" ? undefined : value;
}

/**
 * Maps a header row + data rows onto typed import rows. Unrecognized headers are ignored;
 * recognized-but-unimportable ones produce one warning each; rows without a threat are
 * returned as `skipped` (there is nothing to hang them on).
 */
export function parseRegisterGrid(grid: SheetCell[][]): { rows: RegisterImportRow[]; skipped: RegisterImportRow[]; warnings: string[] } {
  const header = grid[0] ?? [];
  const index = new Map<string, number>();
  header.forEach((cell, position) => {
    const name = normalizeHeader(cell);
    if (!name || index.has(name)) return;
    index.set(name, position);
  });
  const locate = (aliases: string[]): number | undefined => {
    for (const alias of aliases) {
      const position = index.get(alias);
      if (position !== undefined) return position;
    }
    return undefined;
  };
  const columns = Object.fromEntries(
    Object.entries(COLUMN_ALIASES).map(([key, aliases]) => [key, locate(aliases)]),
  ) as Record<keyof typeof COLUMN_ALIASES, number | undefined>;
  const warnings: string[] = [];
  for (const ignored of IGNORED_COLUMNS) {
    if (locate(ignored.aliases) !== undefined) warnings.push(ignored.warning);
  }
  if (columns.threat === undefined) {
    throw new Error("no threat column found — expected a header like “Threat scenario”, “Threat” or “Scenario”");
  }
  const rows: RegisterImportRow[] = [];
  const skipped: RegisterImportRow[] = [];
  grid.slice(1).forEach((gridRow, rowIndex) => {
    const cell = (column: number | undefined) => (column === undefined ? null : gridRow[column] ?? null);
    const threat = text(cell(columns.threat));
    const row: RegisterImportRow = {
      index: rowIndex,
      item: text(cell(columns.item)) ?? "Imported item",
      asset: text(cell(columns.asset)) ?? "Imported asset",
      threat: threat ?? "",
      path: text(cell(columns.path)),
      ref: text(cell(columns.ref)),
      threatRef: text(cell(columns.threatRef)),
      stride: text(cell(columns.stride)),
      rationale: text(cell(columns.rationale)),
      warnings: [],
    };
    if (!threat) {
      row.warnings.push("Row has no threat — skipped.");
      skipped.push(row);
      return;
    }
    if (row.stride && !strideOf(row.stride)) {
      row.warnings.push(`STRIDE “${row.stride}” not recognized; a new threat defaults to ${STRIDE_LABELS[newThreat().stride]}.`);
    }
    rows.push(row);
  });
  return { rows, skipped, warnings };
}

interface Chain {
  itemId: string;
  assetId: string;
  threatId: string;
  pathId?: string;
}

function chainsOf(project: Project): Chain[] {
  const chains: Chain[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        if (threat.attackPaths.length === 0) chains.push({ itemId: item.id, assetId: asset.id, threatId: threat.id });
        for (const path of threat.attackPaths) chains.push({ itemId: item.id, assetId: asset.id, threatId: threat.id, pathId: path.id });
      }
    }
  }
  return chains;
}

function planRow(project: Project, row: RegisterImportRow, simulated: SimulatedNames): RegisterImportPlanRow {
  const ref = (id: string) => project.recordRefs?.byId[id];
  const chains = chainsOf(project);
  const byName = (chain: Chain): boolean => {
    const item = project.items.find((candidate) => candidate.id === chain.itemId)!;
    const asset = item.assets.find((candidate) => candidate.id === chain.assetId)!;
    const threat = asset.threatScenarios.find((candidate) => candidate.id === chain.threatId)!;
    const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
    if (!same(item.name, row.item) || !same(asset.name, row.asset) || !same(threat.title, row.threat)) return false;
    const path = chain.pathId ? threat.attackPaths.find((candidate) => candidate.id === chain.pathId) : undefined;
    return row.path ? !!path && same(path.title, row.path) : !chain.pathId && threat.attackPaths.length === 0;
  };
  // Reference match first: a TS/AP reference is the file's own claim of identity.
  const byRef = row.ref
    ? chains.find((chain) => (chain.pathId ? ref(chain.pathId) : ref(chain.threatId)) === row.ref)
    : row.threatRef
      ? chains.find((chain) => ref(chain.threatId) === row.threatRef)
      : undefined;
  const matched = byRef ?? chains.find(byName);
  if (matched) {
    if (row.path && !matched.pathId) {
      // A named path on a matched path-less threat row: the path may still be new.
      const threat = threatOf(project, matched.threatId);
      const exists = threat.attackPaths.some((path) => path.title.trim().toLocaleLowerCase() === row.path!.trim().toLocaleLowerCase());
      if (!exists) return { row, matchedKind: null, matchedRef: ref(matched.threatId) ?? null, creates: ["path"] };
    }
    const matchedRef = matched.pathId ? ref(matched.pathId) : ref(matched.threatId);
    return { row, matchedKind: matched.pathId ? "path" : "threat", matchedRef: matchedRef ?? null, creates: [] };
  }
  // Creation levels against the project *plus* what earlier rows in this same import will
  // have created, so a shared item/asset/threat is only "created" by its first row.
  const creates: RegisterImportPlanRow["creates"] = [];
  if (!simulated.items.has(itemKey(row))) creates.push("item");
  if (!simulated.assets.has(assetKey(row))) creates.push("asset");
  if (!simulated.threats.has(threatKey(row))) creates.push("threat");
  if (row.path) creates.push("path");
  return { row, matchedKind: null, matchedRef: null, creates };
}

/** Name keys for the import's own simulated creations (lowercased, chain-scoped). */
interface SimulatedNames {
  items: Set<string>;
  assets: Set<string>;
  threats: Set<string>;
}

const itemKey = (row: RegisterImportRow): string => row.item.trim().toLocaleLowerCase();
const assetKey = (row: RegisterImportRow): string => `${row.item}\u0000${row.asset}`.trim().toLocaleLowerCase();
const threatKey = (row: RegisterImportRow): string => `${row.item}\u0000${row.asset}\u0000${row.threat}`.trim().toLocaleLowerCase();

function simulatedNames(project: Project): SimulatedNames {
  return {
    items: new Set(project.items.map((item) => item.name.trim().toLocaleLowerCase())),
    assets: new Set(project.items.flatMap((item) => item.assets.map((asset) => `${item.name}\u0000${asset.name}`.trim().toLocaleLowerCase()))),
    threats: new Set(project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.map((threat) => `${item.name}\u0000${asset.name}\u0000${threat.title}`.trim().toLocaleLowerCase())))),
  };
}

function threatOf(project: Project, threatId: string): ThreatScenario {
  const threat = project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios)).find((candidate) => candidate.id === threatId);
  if (!threat) throw new Error(`threat ${threatId} vanished mid-import`);
  return threat;
}

/** Computes what an import would do, without touching the project. */
export function planRegisterImport(project: Project, rows: RegisterImportRow[]): RegisterImportPlan {
  const simulated = simulatedNames(project);
  const createCounts = { item: 0, asset: 0, threat: 0, path: 0 };
  const planned = rows.map((row) => {
    const plan = planRow(project, row, simulated);
    for (const level of plan.creates) {
      if (level === "item") simulated.items.add(itemKey(row));
      if (level === "asset") simulated.assets.add(assetKey(row));
      if (level === "threat") simulated.threats.add(threatKey(row));
      if (level === "path") createCounts.path++;
    }
    if (plan.creates.includes("item")) createCounts.item++;
    if (plan.creates.includes("asset")) createCounts.asset++;
    if (plan.creates.includes("threat")) createCounts.threat++;
    return plan;
  });
  const warnings = [...new Set(rows.flatMap((row) => row.warnings))];
  return { rows: planned, warnings, createCounts };
}

/**
 * Applies the planned import to the project in place (inside one store mutation): creates the
 * missing records with their unassessed defaults, reusing records created earlier in the same
 * import. Existing records are never edited; an existing threat may gain new attack paths.
 */
export function applyRegisterImport(project: Project, rows: RegisterImportRow[]): void {
  for (const row of rows) {
    const itemKey = row.item.trim().toLocaleLowerCase();
    let item = project.items.find((candidate) => candidate.name.trim().toLocaleLowerCase() === itemKey);
    if (!item) {
      item = newItem({ name: row.item });
      project.items.push(item);
    }
    const assetKey = row.asset.trim().toLocaleLowerCase();
    let asset = item.assets.find((candidate) => candidate.name.trim().toLocaleLowerCase() === assetKey);
    if (!asset) {
      asset = newAsset({ name: row.asset });
      item.assets.push(asset);
    }
    const threatKey = row.threat.trim().toLocaleLowerCase();
    let threat = asset.threatScenarios.find((candidate) => candidate.title.trim().toLocaleLowerCase() === threatKey);
    if (!threat) {
      const stride = strideOf(row.stride);
      threat = newThreat({ title: row.threat, ...(stride ? { stride } : {}) });
      asset.threatScenarios.push(threat);
    }
    if (row.path) {
      const pathKey = row.path.trim().toLocaleLowerCase();
      const exists = threat.attackPaths.some((path) => path.title.trim().toLocaleLowerCase() === pathKey);
      if (!exists) {
        const path = newAttackPath({ title: row.path });
        if (row.rationale) path.feasibilityRationale = row.rationale;
        threat.attackPaths.push(path);
      }
    }
  }
}
