import { assessPathRisks, attackPathRisk, pathImpactSources, isRiskAcceptable, RISK_NAMES, STRIDE_LABELS, assessmentGap as findAssessmentGap, hasRationale } from "./engine";
import { recordRef, parseRecordRefQuery, recordRefMatches } from "./record-refs";
import { riskModelOf } from "./risk-model";
import { recordedResidualAssessment, treatmentComplete, TREATMENT_LABELS } from "./treatment";
import { buildXlsx } from "./xlsx";
import { feasibilityMethodOf } from "./feasibility-method";
import { damageSearchHit, type SearchHit } from "./search";
import type { FeasibilityMethod, Project, RiskValue } from "./types";

export type RegisterStatus = "assessment" | "treatment" | "recorded" | "acceptable";
export type RegisterRiskFilter = "all" | "unassessed" | "1" | "2" | "3" | "4" | "5";
export type RegisterFilter = RegisterStatus | "all" | "residual-review" | "initial-above" | "residual-above" | "priority-scenarios";
export interface RegisterImportReview {
  projectId: string;
  fileName: string;
  recordIds: string[];
  selectedId: string;
}

export interface RegisterReviewPosition {
  action: "decision" | "record" | "imported" | { rationaleId: string };
  projectId: string;
  query: string;
  filter: RegisterFilter;
  riskFilter: RegisterRiskFilter;
  needsRationale: boolean;
  rowId: string;
  rowIndex: number;
}
export const REGISTER_STATUS_LABELS: Record<RegisterStatus, string> = {
  assessment: "Needs assessment", treatment: "Needs decision", recorded: "Decision recorded", acceptable: "Within threshold",
};
export type RationaleGap = "impact" | "feasibility";
export interface RiskRegisterRow {
  id: string;
  method: FeasibilityMethod;
  item: string;
  asset: string;
  threat: string;
  path: string;
  ref: string;
  threatRef: string;
  stride: string;
  impactBasis: string;
  risk: RiskValue | null;
  scenarioRisk: RiskValue | null;
  residual: RiskValue | null;
  residualNote: string;
  residualAboveThreshold: boolean;
  decisionComplete: boolean;
  /** `risk !== null && isRiskAcceptable(risk, model)`, against the project's own risk model. */
  acceptable: boolean;
  status: RegisterStatus;
  assessmentGap: string | null;
  rationaleGaps: RationaleGap[];
  missingImpactSources: SearchHit[];
  impactRationale: string;
  feasibilityRationale: string;
  decision: string;
  decisionAction: "Review decision" | "Complete decision" | "Record decision" | null;
  decisionRationale: string;
  decidedBy: string;
  decidedAt: string;
  target: SearchHit;
}
function decisionAction(status: RegisterStatus, hasTreatment: boolean): RiskRegisterRow["decisionAction"] {
  if (status === "assessment") return null;
  if (status === "recorded") return "Review decision";
  if (hasTreatment) return "Complete decision";
  return status === "treatment" ? "Record decision" : null;
}

/** A read-only projection; missing evidence never becomes a calculated low risk. */
export function buildRiskRegister(project: Project, method: FeasibilityMethod): RiskRegisterRow[] {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const model = riskModelOf(project);
  const rows: RiskRegisterRow[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const ratedPaths = threat.attackPaths.map(path => ({ path, risk: attackPathRisk(asset, path, method, model) }));
    const { risk: scenarioRisk } = assessPathRisks(ratedPaths, entry => entry.risk);
    for (const { path, risk } of ratedPaths.length ? ratedPaths : [{ path: null, risk: null }]) {
      const sources = path ? pathImpactSources(asset, path) : [];
      const missingImpactSources = sources.filter((damage) => !hasRationale(damage.impactRationale))
        .map((damage) => damageSearchHit(project, item, asset, damage));
      const sourceLabels = sources.map((damage) => [recordRef(project, damage.id), damage.title].filter(Boolean).join(" "));
      const assessmentGap = findAssessmentGap(asset, path);
      const complete = path ? treatmentComplete(path) : false;
      const residual = recordedResidualAssessment(asset, path, method, model);
      const acceptable = risk !== null && isRiskAcceptable(risk, model);
      const status: RegisterStatus = risk === null ? "assessment" : complete ? "recorded" : acceptable ? "acceptable" : "treatment";
      const rationaleGaps: RationaleGap[] = [];
      if (path && !hasRationale(path.feasibilityRationale)) rationaleGaps.push("feasibility");
      if (missingImpactSources.length) rationaleGaps.push("impact");
      const threatRef = recordRef(project, threat.id) ?? "";
      rows.push({
        id: `${item.id}/${asset.id}/${threat.id}/${path?.id ?? "unassessed"}`,
        method, item: item.name, asset: asset.name, threat: threat.title, path: path?.title ?? "No attack path",
        ref: (path ? recordRef(project, path.id) : undefined) ?? threatRef, threatRef,
        stride: STRIDE_LABELS[threat.stride],
        impactBasis: assessmentGap ?? (path?.damageScenarioId ? sourceLabels[0] : `Asset maximum · ${sourceLabels.join(", ")}`),
        risk, scenarioRisk, residual: residual.risk, residualNote: residual.note,
        residualAboveThreshold: residual.risk !== null && !isRiskAcceptable(residual.risk, model),
        decisionComplete: complete, acceptable, status, assessmentGap,
        rationaleGaps,
        missingImpactSources,
        impactRationale: sources.length > 1
          ? sources.map((damage, index) => `${sourceLabels[index]} — ${damage.impactRationale?.trim() || "Missing rationale"}`).join("\n")
          : sources[0]?.impactRationale?.trim() ?? "",
        feasibilityRationale: path?.feasibilityRationale?.trim() ?? "",
        decision: path?.treatment ? TREATMENT_LABELS[path.treatment.option] : "Not recorded",
        decisionAction: decisionAction(status, !!path?.treatment),
        decisionRationale: path?.treatment?.rationale ?? "",
        decidedBy: path?.treatment?.decidedBy ?? "",
        decidedAt: path?.treatment?.decidedAt ?? "",
        target: { kind: path ? "attackPath" : "threat", id: path?.id ?? threat.id, label: path?.title ?? threat.title,
          context: `${item.name} › ${asset.name} › ${threat.title}`, view: "tara", itemId: item.id, assetId: asset.id, threatId: threat.id },
      });
    }
  }
  const order: Record<RegisterStatus, number> = { assessment: 0, treatment: 1, recorded: 2, acceptable: 3 };
  return rows.sort((a, b) => order[a.status] - order[b.status] || (b.risk ?? 0) - (a.risk ?? 0));
}

export function filterRiskRegister(rows: RiskRegisterRow[], query: string, filter: RegisterFilter, riskFilter: RegisterRiskFilter = "all", needsRationale = false): RiskRegisterRow[] {
  const normalized = query.trim().toLocaleLowerCase();
  // "ap-1" is a reference query and must find AP-001 even though it is not a substring of it.
  const refQuery = parseRecordRefQuery(query);
  const visible = rows.filter((row) => (filter === "all" || row.status === filter || (filter === "recorded" && row.decisionComplete)
      || (filter === "residual-review" && row.decisionComplete && row.residual === null)
      || (filter === "initial-above" && row.risk !== null && !row.acceptable)
      || (filter === "priority-scenarios" && row.scenarioRisk !== null && row.scenarioRisk >= 4 && row.scenarioRisk === row.risk)
      || (filter === "residual-above" && row.residualAboveThreshold))
    && (riskFilter === "all" || (riskFilter === "unassessed" ? row.risk === null : row.risk === Number(riskFilter)))
    && (!needsRationale || row.rationaleGaps.length > 0)
    && ((refQuery !== null && [row.ref, row.threatRef].some((ref) => ref !== "" && recordRefMatches(ref, refQuery)))
      || [row.item, row.asset, row.threat, row.path, row.stride, row.target.id, row.ref, row.threatRef].some((value) => value.toLocaleLowerCase().includes(normalized))));
  if (filter === "initial-above" || filter === "priority-scenarios" || filter === "residual-review") return visible.sort((a, b) => (b.risk ?? 0) - (a.risk ?? 0));
  if (filter === "residual-above") return visible.sort((a, b) => (b.residual ?? 0) - (a.residual ?? 0));
  return visible;
}

/** Quote a field and neutralize spreadsheet formulas in user-authored text — shared by every CSV export. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function registerExportRow(row: RiskRegisterRow, initial: string | number, residual: string | number) {
  return [row.item, row.asset, row.threat, row.target.kind === "attackPath" ? row.path : "", row.ref, row.threatRef, row.stride,
    initial, residual, REGISTER_STATUS_LABELS[row.status], row.decision, row.impactBasis, row.feasibilityRationale, row.impactRationale,
    row.method, row.target.itemId ?? "", row.target.assetId ?? "", row.target.threatId ?? "", row.target.id,
    row.decisionRationale, row.decidedBy, row.decidedAt];
}

export function riskRegisterCsv(rows: RiskRegisterRow[]): string {
  const headers = RISK_REGISTER_COLUMNS.map((column) => column.header);
  const values = rows.map((row) => registerExportRow(row,
    row.risk === null ? "Needs assessment" : `${row.risk} — ${RISK_NAMES[row.risk]}`,
    row.residual === null ? row.residualNote : `${row.residual} — ${RISK_NAMES[row.residual]}`));
  return [headers, ...values].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/** The workbook keeps assessed risk values numeric for sorting. */
export function riskRegisterXlsx(rows: RiskRegisterRow[]): Uint8Array {
  return buildXlsx([{
    name: "Risk register",
    columns: RISK_REGISTER_COLUMNS,
    rows: rows.map((row) => registerExportRow(row, row.risk ?? "Needs assessment", row.residual ?? row.residualNote)),
  }]);
}

const RISK_REGISTER_COLUMNS = [
  { header: "Item" }, { header: "Asset" }, { header: "Threat" }, { header: "Attack path" },
  { header: "Record ref" }, { header: "Threat ref" }, { header: "STRIDE" },
  { header: "Initial risk" }, { header: "Residual risk" }, { header: "Review status" }, { header: "Treatment" },
  { header: "Impact basis", wrap: true }, { header: "Feasibility rationale", wrap: true }, { header: "Impact rationale", wrap: true },
  { header: "Feasibility method" }, { header: "Item ID" }, { header: "Asset ID" }, { header: "Threat ID" }, { header: "Record ID" },
  { header: "Decision rationale", wrap: true }, { header: "Decided by" }, { header: "Decided at" },
];
