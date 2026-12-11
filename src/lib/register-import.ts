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
import { csvRecords, type ColumnSeparator } from "./csv";
import { columnLetter } from "./xlsx";
import { readWorkbookSheets, type SheetCell, type WorkbookSheet } from "./xlsx-reader";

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

function isComparisonHeader(headers: string[]): boolean {
  return headers.includes("baseline value") && headers.includes("current value")
    && (headers.includes("checkpoint") || headers.includes("checkpoint id"))
    && (headers.includes("decision flagged for review") || headers.includes("decisions to revisit only"));
}

const supportingHeaders = new Set([
  ...Object.entries(COLUMN_ALIASES).filter(([key]) => key !== "threat").flatMap(([, aliases]) => aliases),
  ...IGNORED_COLUMNS.flatMap(column => column.aliases),
]);

export type RegisterImportFile = { name: string; sheets: WorkbookSheet[] } | {
  name: string; text: string; separator: ColumnSeparator;
};

/** Prefer a comparison signature or a corroborated register heading over a lone
 * "Scenario" in a cover note. For equally specific headings, prefer the earlier row. */
function detectSeparator(source: string, preferred: ColumnSeparator): ColumnSeparator {
  let best = { separator: preferred, strength: 0, index: Infinity };
  const mayContainComparison = /baseline value/i.test(source) && /current value/i.test(source);
  for (const separator of new Set<ColumnSeparator>([preferred, ",", ";", "\t"])) {
    if (!source.includes(separator)) continue;
    let index = 0;
    try {
      for (const row of csvRecords(source, { separator, keepBlankRows: true })) {
        const headers = row.map(normalizeHeader);
        if (isComparisonHeader(headers)) return separator;
        if (row.length > 1 && headers.some(name => COLUMN_ALIASES.threat.includes(name))) {
          const strength = headers.some(name => supportingHeaders.has(name)) ? 2 : 1;
          if (strength > best.strength || (strength === best.strength && index < best.index)) {
            best = { separator, strength, index };
          }
        }
        if (!mayContainComparison && best.strength === 2 && index >= best.index) break;
        index++;
      }
    } catch {
      // The preview reports quoting errors using the selected separator.
    }
    if (!mayContainComparison && best.strength === 2 && best.index === 0) break;
  }
  return best.separator;
}

export function readRegisterFile({ name, bytes }: { name: string; bytes: Uint8Array }): RegisterImportFile {
  if (/\.xlsx$/i.test(name)) {
    try {
      return { name, sheets: readWorkbookSheets(bytes) };
    } catch (error) {
      // Keep the zip/XML library's wording out of the sentence the engineer reads first.
      const detail = error instanceof Error ? error.message.trim() : "";
      // eslint-disable-next-line preserve-caught-error -- the detail is carried in the message; this TS lib target has no Error `cause` option
      throw new Error(`This file is not a valid Excel workbook (.xlsx).${detail ? ` Detail: ${detail}` : ""}`);
    }
  }
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  let source: string;
  try {
    source = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Save the register as UTF-8 text or an Excel workbook, then try again.");
  }
  const declaration = /^(?:"sep=([,;\t])"|sep=([,;\t]))(?=\r|\n|$)/i.exec(source);
  if (declaration) {
    // Keep the line ending so the preview retains the source row numbers.
    return { name, text: source.slice(declaration[0].length), separator: (declaration[1] ?? declaration[2]) as ColumnSeparator };
  }
  return { name, text: source, separator: detectSeparator(source, /\.tsv$/i.test(name) ? "\t" : ",") };
}

/** Keep a normal register's data intact. Below a title, a lone word such as
 * "Scenario" may be a revision note, so let the engineer identify that header. */
export function worksheetHeadings(grid: SheetCell[][]) {
  const candidates: number[] = [];
  let firstContent = -1;
  let supportedHeader: number | null = null;
  for (let i = 0; i < grid.length; i++) {
    const headers = grid[i].map(normalizeHeader);
    // Comparison exports remain read-only even when the cover uses register terminology.
    if (isComparisonHeader(headers)) return { selected: i, candidates: [i] };
    if (supportedHeader !== null || !headers.some(Boolean)) continue;
    if (firstContent < 0) firstContent = i;
    if (!headers.some(name => COLUMN_ALIASES.threat.includes(name))) continue;
    candidates.push(i);
    if (headers.some(name => supportingHeaders.has(name))) supportedHeader = i;
  }
  if (supportedHeader !== null) {
    if (candidates.length > 1 && candidates[0] === firstContent) return { selected: null, candidates };
    return { selected: supportedHeader, candidates: [supportedHeader] };
  }
  if (candidates[0] === firstContent) return { selected: firstContent, candidates: [firstContent] };
  return { selected: null, candidates };
}

/** An annotated field comparison can also contain a column named "Threat". */
export function comparisonWorksheet(grid: SheetCell[][], headerIndex = worksheetHeadings(grid).selected) {
  if (headerIndex === null) return null;
  const headers = (grid[headerIndex] ?? []).map(normalizeHeader);
  if (!isComparisonHeader(headers)) return null;
  const idColumn = headers.indexOf("checkpoint id");
  if (idColumn < 0 || headers.lastIndexOf("checkpoint id") !== idColumn) return { checkpointId: null };
  let checkpointId: string | null = null;
  for (let index = headerIndex + 1; index < grid.length; index++) {
    const row = grid[index];
    if (!row.some(cell => text(cell))) continue;
    const id = text(row[idColumn]);
    if (!id || (checkpointId !== null && id !== checkpointId)) return { checkpointId: null };
    checkpointId = id;
  }
  return { checkpointId };
}

export function hasRegisterHeader(grid: SheetCell[][]): boolean {
  const { selected } = worksheetHeadings(grid);
  return selected !== null && !isComparisonHeader(grid[selected].map(normalizeHeader));
}

function text(cell: SheetCell | undefined): string | undefined {
  if (cell === null || cell === undefined) return undefined;
  const value = String(cell).trim();
  return value === "" ? undefined : value;
}

const THREAT_HEADER_HINT = "a header like “Threat scenario”, “Threat” or “Scenario”";

/** Say what is actually wrong: nothing in the file, or headers that lack a threat column. */
export function missingThreatColumnMessage(grid: SheetCell[][], headerIndex?: number): string {
  const rowIndex = headerIndex ?? grid.findIndex(row => row.some(cell => text(cell)));
  if (rowIndex < 0) return "This file is empty, so there are no rows to import. Choose a register exported from oxTARA, or a spreadsheet with a threat scenario column.";
  const found = (grid[rowIndex] ?? []).flatMap(cell => text(cell) ?? []);
  const list = `Columns found: ${found.map(name => `“${name}”`).join(", ")}.`;
  const referenceOnly = found.some(name => {
    const key = name.toLocaleLowerCase();
    return COLUMN_ALIASES.ref.includes(key) || COLUMN_ALIASES.threatRef.includes(key);
  });
  if (referenceOnly) {
    // Every row hangs on a threat scenario title, which is also what a new record is created
    // from when the reference matches nothing; a reference-only row has nothing to fall back on.
    return `A threat scenario name column is required. References alone cannot be imported, because a row whose reference matches nothing would have no threat name to create a record from. Add a column with ${THREAT_HEADER_HINT}. ${list}`;
  }
  return `No threat scenario column found. Expected ${THREAT_HEADER_HINT}. ${list}`;
}

/**
 * Maps a header row + data rows onto typed import rows. Unrecognized headers are ignored;
 * recognized-but-unimportable ones produce one warning each; rows without a threat are
 * returned as `skipped` (there is nothing to hang them on).
 */
export function parseRegisterGrid(grid: SheetCell[][], { useGenericRationale = false, headerIndex = worksheetHeadings(grid).selected }: {
  useGenericRationale?: boolean; headerIndex?: number | null;
} = {}) {
  if (headerIndex === null) throw new Error(missingThreatColumnMessage(grid));
  const header = grid[headerIndex] ?? [];
  if (isComparisonHeader(header.map(normalizeHeader))) {
    throw new Error("This worksheet lists baseline changes. Open Changes since baseline to review the checkpoint.");
  }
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
  if (columns.threat === undefined) throw new Error(missingThreatColumnMessage(grid, headerIndex));
  const rows: RegisterImportRow[] = [];
  const skipped: RegisterImportRow[] = [];
  grid.slice(headerIndex + 1).forEach((gridRow, rowIndex) => {
    if (!gridRow.some(cell => text(cell))) return;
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
  return { rows, skipped, warnings, rationaleColumn, unusedColumns, headerIndex };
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
