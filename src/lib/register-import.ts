// oxTARA — the semantic layer of register import: what a flat CSV/XLSX row means to a TARA
// model, and what importing it may and may not do. Both readers (csv.ts, xlsx-reader.ts)
// produce plain grids; this module owns every judgement:
//
//   * Header columns are located by name (oxTARA's own export headers plus common synonyms).
//   * A row hangs on its threat: matched by stable export IDs, by legacy TS/AP references when IDs
//     are absent, or by the exact item+asset+threat(+path) name chain.
//   * Importing creates records (items, assets, threats, attack paths) in their unassessed
//     default state. It NEVER imports risk values, impact ratings or feasibility metrics:
//     risk in oxTARA is computed from evidence a flat register does not carry, and a number
//     without evidence would launder someone else's rating into the risk claims. It never
//     records treatment decisions either — those need an engineer's rationale.
//   * Values from the file apply only to records the import itself creates; an existing,
//     matched record is never edited except by gaining a genuinely new attack path.
import { newAsset, newAttackPath, newItem, newThreat, STRIDE_LABELS } from "./engine";
import type { Asset, AttackPath, Item, StrideCat, ThreatScenario, Project } from "./types";
import { columnLetter } from "./xlsx";
import type { SheetCell } from "./xlsx-reader";

export interface RegisterImportRow {
  index: number;
  item: string;
  asset: string;
  threat: string;
  path?: string;
  ref?: string;
  threatRef?: string;
  itemId?: string;
  assetId?: string;
  threatId?: string;
  recordId?: string;
  stride?: string;
  rationale?: string;
  warnings: string[];
}

export type ImportRecordKind = "item" | "asset" | "threat" | "path";
export type ImportSelections = Record<number, Partial<Record<ImportRecordKind, string>>>;
interface MatchChoice {
  kind: ImportRecordKind;
  options: { value: string; label: string }[];
  selectedId: string;
}

export interface RegisterImportPlanRow {
  row: RegisterImportRow;
  /** The path (or threat, for path-less rows) this row resolves to, when it already exists. */
  matchedKind: "path" | "threat" | null;
  matchedRef: string | null;
  alreadyInFile?: boolean;
  choices: MatchChoice[];
  projectLocation?: string;
  /** Records this row would create, outermost first. */
  creates: ImportRecordKind[];
}

export interface RegisterImportPlan {
  /** One destination per newly added spreadsheet row, in worksheet order. */
  createdRowIds: string[];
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
  itemId: ["item id"], assetId: ["asset id"], threatId: ["threat id"], recordId: ["record id"],
  stride: ["stride", "stride category"],
  rationale: ["feasibility rationale", "attack rationale", "rationale"],
};

const IGNORED_COLUMNS: { aliases: string[]; warning: string }[] = [
  { aliases: ["initial risk", "risk", "risk value", "residual risk", "impact", "impact value", "attack feasibility"], warning: "Risk and rating columns are not imported — oxTARA computes risk from recorded evidence." },
  { aliases: ["treatment", "treatment decision", "review status", "decision", "decision rationale", "decided by", "decided at"], warning: "Treatment and review columns are not imported — record decisions in oxTARA with a rationale." },
];

function normalizeHeader(cell: SheetCell): string {
  return String(cell ?? "").trim().toLocaleLowerCase();
}

const strideOf = (label: string | undefined): StrideCat | undefined => {
  if (!label) return undefined;
  const normalized = label.trim().toLocaleLowerCase();
  return (Object.keys(STRIDE_LABELS) as StrideCat[]).find((category) => STRIDE_LABELS[category].toLocaleLowerCase() === normalized);
};

/** A worksheet can supply register rows when its header identifies a threat column. */
export function hasRegisterHeader(grid: SheetCell[][]): boolean {
  return grid[0]?.some((cell) => COLUMN_ALIASES.threat.includes(normalizeHeader(cell))) ?? false;
}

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
export function parseRegisterGrid(grid: SheetCell[][], { useGenericRationale = false } = {}) {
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
  const rationaleIndex = columns.rationale;
  const rationaleColumn = rationaleIndex === undefined ? null : {
    index: rationaleIndex, name: String(header[rationaleIndex]).trim(), generic: normalizeHeader(header[rationaleIndex]) === "rationale",
  };
  if (rationaleColumn?.generic && !useGenericRationale) columns.rationale = undefined;
  const usedColumns = new Set(Object.values(columns));
  const unusedColumns = header.flatMap((cell, i) =>
    text(cell) && !usedColumns.has(i) ? [`${columnLetter(i)} · ${text(cell)}`] : []);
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
      itemId: text(cell(columns.itemId)), assetId: text(cell(columns.assetId)),
      threatId: text(cell(columns.threatId)), recordId: text(cell(columns.recordId)),
      stride: text(cell(columns.stride)),
      rationale: text(cell(columns.rationale)),
      warnings: [],
    };
    // Older exports printed the UI placeholder in a threat-only row. A real path
    // can have that same title, so require the export's record identity as well.
    if (row.path === "No attack path" && ((row.recordId && row.recordId === row.threatId)
      || (!row.recordId && row.ref?.startsWith("TS-") && row.ref === row.threatRef))) row.path = undefined;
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
  return { rows, skipped, warnings, rationaleColumn, unusedColumns };
}

/** Preview needs only the editable hierarchy. Sealed evidence, reports and other project
 * data are never cloned; the same merge runs on these arrays and on the real transaction. */
export function planRegisterImport(project: Project, rows: RegisterImportRow[], selections: ImportSelections = {}): RegisterImportPlan {
  const items = project.items.map((item) => ({ ...item, assets: item.assets.map((asset) => ({
    ...asset, threatScenarios: asset.threatScenarios.map((threat) => ({ ...threat, attackPaths: [...threat.attackPaths] })),
  })) }));
  return applyRegisterImport({ ...project, items }, rows, selections);
}

type ThreatLocation = { item: Item; asset: Asset; threat: ThreatScenario };
const nameKey = (name: string) => name.trim().toLocaleLowerCase();

/** Stable IDs identify an exported record across renames. Bare short references from legacy
 * sheets are project-local. When an exported ID is foreign, match by names or create. */
export function applyRegisterImport(project: Project, rows: RegisterImportRow[], selections: ImportSelections = {}): RegisterImportPlan {
  const ref = (id: string) => project.recordRefs?.byId[id];
  const items = new Map(project.items.map((item) => [item.id, item]));
  const assets = new Map<string, { item: Item; asset: Asset }>();
  const threats = new Map<string, ThreatLocation>();
  const paths = new Map<string, { threat: ThreatScenario; path: AttackPath }>();
  const refs = new Map(Object.entries(project.recordRefs?.byId ?? {}).map(([id, label]) => [label, id]));
  for (const item of project.items) for (const asset of item.assets) {
    assets.set(asset.id, { item, asset });
    for (const threat of asset.threatScenarios) {
      threats.set(threat.id, { item, asset, threat });
      for (const path of threat.attackPaths) paths.set(path.id, { threat, path });
    }
  }

  const createdHere = new Set<string>();
  const createdRowIds: string[] = [];
  const planned: RegisterImportPlanRow[] = [];
  const createCounts = { item: 0, asset: 0, threat: 0, path: 0 };
  for (const row of rows) {
    const creates: RegisterImportPlanRow["creates"] = [];
    // A standalone “Record ID” column is also a legacy alias for a short reference.
    const recordId = row.recordId ? refs.get(row.recordId) ?? row.recordId : refs.get(row.ref ?? "");
    const pathHit = recordId ? paths.get(recordId) : undefined;
    const threatId = row.threatId ?? (!row.recordId ? refs.get(row.threatRef ?? "") : undefined);
    const location = threats.get(pathHit?.threat.id ?? recordId ?? "") ?? threats.get(threatId ?? "");
    const assetLocation = location ?? assets.get(row.assetId ?? "");
    const choices: MatchChoice[] = [];
    function byName<T extends Item | Asset | ThreatScenario | AttackPath>(kind: ImportRecordKind, records: T[] | undefined): T | undefined {
      const name = row[kind];
      if (!name || !records) return undefined;
      const key = nameKey(name);
      const candidates = records.filter(record => nameKey("name" in record ? record.name : record.title) === key);
      const chosenId = selections[row.index]?.[kind];
      const selected = chosenId ? candidates.find(record => record.id === chosenId) : undefined;
      if (candidates.length < 2 && (!chosenId || selected)) return candidates[0];
      choices.push({
        kind, selectedId: selected?.id ?? "",
        options: candidates.map(record => ({
          value: record.id, label: [ref(record.id) ?? record.id, record.description?.trim()].filter(Boolean).join(" · "),
        })),
      });
      return selected;
    }
    let item = assetLocation?.item ?? items.get(row.itemId ?? "") ?? byName("item", project.items);
    let asset = assetLocation?.asset ?? byName("asset", item?.assets);
    let threat = location?.threat ?? byName("threat", asset?.threatScenarios);
    let path = pathHit?.path ?? byName("path", threat?.attackPaths);
    if (choices.some(choice => !choice.selectedId)) {
      planned.push({ row, creates, choices, matchedKind: null, matchedRef: null });
      continue;
    }
    if (!item) {
      item = newItem({ name: row.item });
      project.items.push(item);
      creates.push("item");
    }
    if (!asset) {
      asset = newAsset({ name: row.asset });
      item.assets.push(asset);
      creates.push("asset");
    }
    if (!threat) {
      threat = newThreat({ title: row.threat, stride: strideOf(row.stride) });
      asset.threatScenarios.push(threat);
      createdHere.add(threat.id);
      creates.push("threat");
    }
    if (!path && row.path) {
      path = newAttackPath({ title: row.path });
      if (row.rationale) path.feasibilityRationale = row.rationale;
      threat.attackPaths.push(path);
      createdHere.add(path.id);
      creates.push("path");
    }
    for (const level of creates) createCounts[level]++;
    const id = path?.id ?? threat.id;
    if (creates.length) createdRowIds.push(id);
    const namesChanged = item.name !== row.item || asset.name !== row.asset || threat.title !== row.threat || path?.title !== row.path;
    const projectLocation = namesChanged ? [item.name, asset.name, threat.title, path?.title].filter(Boolean).join(" › ") : undefined;
    planned.push({ row, creates, choices, projectLocation, matchedKind: creates.length ? null : path ? "path" : "threat",
      matchedRef: ref(id) ?? null, alreadyInFile: !creates.length && createdHere.has(id) });
  }
  return { rows: planned, createdRowIds, warnings: [...new Set(rows.flatMap((row) => row.warnings))], createCounts };
}
