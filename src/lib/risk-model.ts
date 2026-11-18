// oxTARA — a project's risk rating policy: the 5x5 matrix and the acceptance threshold.
// Absent on a project means the ISO/SAE 21434-style default below, so nothing migrates.
import { RISK_NAMES } from "./risk-labels";
import type { AcceptableRiskMax, Project, RiskModel, RiskValue } from "./types";

/** Deep-freezes a matrix so a shared model cannot be edited in place. */
const freezeMatrix = (rows: RiskValue[][]): RiskValue[][] => {
  rows.forEach((row) => Object.freeze(row));
  // `RiskValue[][]` keeps `RiskModel.matrix` one type for stored and default models alike;
  // the freeze is the guarantee, not the declared type.
  return Object.freeze(rows) as RiskValue[][];
};

// ISO/SAE 21434 style 5x5 risk matrix: rows = attack feasibility, cols = impact value.
export const DEFAULT_RISK_MATRIX: RiskValue[][] = freezeMatrix([
  [1, 1, 1, 2, 2],
  [1, 1, 2, 2, 3],
  [1, 2, 2, 3, 3],
  [2, 2, 3, 3, 4],
  [2, 3, 3, 4, 5],
]);

/**
 * Frozen, rows included: `riskModelOf` hands this exact object to every caller that has no
 * project model of its own, so an editor seeded from it — or any other in-place edit — would
 * otherwise rewrite the ISO default for the rest of the session. Callers building a custom
 * model copy the rows (`matrix.map((row) => [...row])`) rather than mutating this one.
 */
export const DEFAULT_RISK_MODEL: RiskModel = Object.freeze<RiskModel>({ matrix: DEFAULT_RISK_MATRIX, acceptableMax: 2 });
export const ACCEPTABLE_MAX_OPTIONS: AcceptableRiskMax[] = [1, 2, 3, 4];

const isRiskValue = (v: unknown): v is RiskValue => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;

/** A sentence naming the first rule the model breaks, or null when it is valid. */
export function validateRiskModel(model: unknown): string | null {
  if (typeof model !== "object" || model === null) return "The risk model must be an object.";
  const { matrix, acceptableMax } = model as Partial<RiskModel>;
  if (!Array.isArray(matrix) || matrix.length !== 5) return "The matrix must have 5 rows.";
  for (const [r, row] of matrix.entries()) {
    if (!Array.isArray(row) || row.length !== 5) return `Row ${r + 1} must have 5 cells.`;
    for (const [c, cell] of row.entries()) {
      if (!isRiskValue(cell)) return `Row ${r + 1}, column ${c + 1} must be a risk value from 1 to 5.`;
      if (c > 0 && cell < row[c - 1]) return `Row ${r + 1}, column ${c + 1} is lower than the cell to its left.`;
      if (r > 0 && cell < matrix[r - 1][c]) return `Row ${r + 1}, column ${c + 1} is lower than the cell above it.`;
    }
  }
  if (!Number.isInteger(acceptableMax) || (acceptableMax as number) < 1 || (acceptableMax as number) > 4) return "The acceptable maximum must be a risk value from 1 to 4.";
  return null;
}

/** The project's model when present and valid, else the default. */
export function riskModelOf(project: Pick<Project, "riskModel"> | null | undefined): RiskModel {
  const model = project?.riskModel;
  return model && validateRiskModel(model) === null ? model : DEFAULT_RISK_MODEL;
}

export function isDefaultRiskModel(model: RiskModel): boolean {
  return model.acceptableMax === DEFAULT_RISK_MODEL.acceptableMax
    && model.matrix.every((row, r) => row.every((cell, c) => cell === DEFAULT_RISK_MATRIX[r][c]));
}

export function riskModelSummary(model: RiskModel): string {
  // Lower-cased: RISK_NAMES is title case for standalone labels ("Low"), and this reads
  // mid-sentence. One source for the word either way, so a renamed level renames here too.
  const threshold = `acceptable up to ${RISK_NAMES[model.acceptableMax].toLowerCase()} (${model.acceptableMax})`;
  return `${isDefaultRiskModel(model) ? "oxTARA built-in matrix" : "Custom matrix"} · ${threshold}`;
}


/** Applies an organisation default to a freshly created project. The default is captured
 *  from an existing analysis, so this is a deep copy of an already-validated model — never
 *  a second construction site. An absent default, or the ISO default itself, leaves the
 *  field unwritten so untouched projects keep their pre-feature fingerprints. */
export function applyDefaultRiskModel<P extends Project>(project: P, defaultModel: RiskModel | null | undefined): P {
  if (!defaultModel || isDefaultRiskModel(defaultModel)) return project;
  const riskModel: RiskModel = {
    matrix: defaultModel.matrix.map((row) => [...row]) as RiskModel["matrix"],
    acceptableMax: defaultModel.acceptableMax,
  };
  return { ...project, riskModel };
}
