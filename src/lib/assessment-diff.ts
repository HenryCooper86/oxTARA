import { canonicalJson } from "./governance";

export interface AssessmentFieldChange {
  group: string;
  field: string;
  before: string;
  after: string;
}

const FIELD_LABELS: Record<string, string> = {
  id: "Record ID", damageScenarioId: "Damage scenario ID", safetyGoalId: "Safety goal ID",
  specialistExpertise: "Specialist expertise", windowOfOpportunity: "Window of opportunity",
  knowledge: "Knowledge of item", decidedBy: "Decided by", decidedAt: "Decided at",
  ruleId: "Rule ID", rulePackId: "Rule pack ID", flowId: "Flow ID", assetId: "Asset ID",
  sourceId: "Source ID", targetId: "Target ID", elementIds: "Element IDs", generatedThreatId: "Generated threat ID",
  impactRationale: "Impact rationale", feasibilityRationale: "Feasibility rationale",
  attackPathIds: "Linked attack paths",
  riskModel: "Risk model", acceptableMax: "Acceptable up to", matrix: "Matrix",
  controlLinks: "Controls", controlId: "Control",
};
const label = (key: string) => FIELD_LABELS[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (first) => first.toUpperCase());
const objectValue = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const isPrimitive = (value: unknown): boolean => value === null || typeof value !== "object";

function displayValue(value: unknown): string {
  if (value === undefined || value === null) return "Not recorded";
  if (value === "") return "Blank";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    if (!value.length) return "Empty list";
    // A matrix -- an array whose every element is itself an array of primitives, e.g. a risk
    // model's 5x5 grid -- reads as one row per line, cells comma-separated. Without this, each
    // of the 25 cells would print on its own line via the recursive `displayValue` call below.
    if (value.every((row) => Array.isArray(row) && row.every(isPrimitive))) {
      return (value as unknown[][]).map((row) => row.join(", ")).join("\n");
    }
    return value.map(displayValue).join("\n");
  }
  if (objectValue(value)) return Object.keys(value).length ? JSON.stringify(value, null, 2) : "Empty record";
  return String(value);
}

/** Identity-aware comparison keeps reordered damage/architecture records paired correctly.
 * `refOf` maps an internal record id to its display reference (MT-004, DS-002…) so field labels
 * never expose the raw id; a record with no reference is labelled by name alone. */
export function assessmentFieldChanges(group: string, before: unknown, after: unknown, refOf?: (id: string) => string | undefined): AssessmentFieldChange[] {
  const changes: AssessmentFieldChange[] = [];
  const visit = (oldValue: unknown, newValue: unknown, path: string[]) => {
    if (canonicalJson(oldValue) === canonicalJson(newValue)) return;
    const oldArray = Array.isArray(oldValue) ? oldValue : [];
    const newArray = Array.isArray(newValue) ? newValue : [];
    const combined = [...oldArray, ...newArray];
    if (combined.length && (oldValue === undefined || Array.isArray(oldValue)) && (newValue === undefined || Array.isArray(newValue))
      && combined.every((entry) => objectValue(entry) && typeof entry.id === "string")
      && new Set(oldArray.map((entry) => entry.id)).size === oldArray.length
      && new Set(newArray.map((entry) => entry.id)).size === newArray.length) {
      const previous = new Map(oldArray.map((entry) => [entry.id as string, entry as Record<string, unknown>]));
      const current = new Map(newArray.map((entry) => [entry.id as string, entry as Record<string, unknown>]));
      for (const id of [...new Set([...previous.keys(), ...current.keys()])].sort()) {
        const record = current.get(id) ?? previous.get(id)!;
        const name = record.title ?? record.name;
        const ref = refOf?.(id);
        const hasName = typeof name === "string" && name;
        visit(previous.get(id), current.get(id), [...path, hasName ? (ref ? `${name} [${ref}]` : refOf ? name : `${name} [${id}]`) : ref ?? id]);
      }
      return;
    }
    if ((oldValue === undefined || objectValue(oldValue)) && (newValue === undefined || objectValue(newValue))) {
      const oldRecord = oldValue as Record<string, unknown> | undefined;
      const newRecord = newValue as Record<string, unknown> | undefined;
      const keys = [...new Set([...Object.keys(oldRecord ?? {}), ...Object.keys(newRecord ?? {})])].sort();
      if (keys.length) {
        for (const key of keys) visit(oldRecord?.[key], newRecord?.[key], [...path, label(key)]);
        return;
      }
    }
    changes.push({ group, field: path.join(" › ") || group, before: displayValue(oldValue), after: displayValue(newValue) });
  };
  visit(before, after, []);
  return changes;
}
