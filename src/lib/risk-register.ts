import { attackPathRisk, isRiskAcceptable, RISK_NAMES, STRIDE_LABELS, FEAS_METRIC_LABELS, IMPACT_CATEGORY_LABELS } from "./engine";
import { residualRisk, treatmentComplete, TREATMENT_LABELS } from "./treatment";
import type { SearchHit } from "./search";
import type { FeasibilityMethod, Project, RiskValue } from "./types";

export type RegisterStatus = "assessment" | "treatment" | "recorded" | "acceptable";
export type RegisterRiskFilter = "all" | "unassessed" | "1" | "2" | "3" | "4" | "5";
export type RegisterFilter = RegisterStatus | "all";
export const REGISTER_STATUS_LABELS: Record<RegisterStatus, string> = {
  assessment: "Needs assessment", treatment: "Needs decision", recorded: "Decision recorded", acceptable: "Within threshold",
};
export interface RiskRegisterRow {
  id: string;
  method: FeasibilityMethod;
  item: string;
  asset: string;
  threat: string;
  path: string;
  stride: string;
  impactBasis: string;
  risk: RiskValue | null;
  residual: RiskValue | null;
  residualNote: string;
  status: RegisterStatus;
  assessmentGap: string | null;
  decision: string;
  target: SearchHit;
}
/** A read-only projection; missing evidence never becomes a calculated low risk. */
export function buildRiskRegister(project: Project, method: FeasibilityMethod): RiskRegisterRow[] {
  const rows: RiskRegisterRow[] = [];
  const valid = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    for (const path of threat.attackPaths.length ? threat.attackPaths : [null]) {
      const linked = path?.damageScenarioId ? asset.damageScenarios.find((damage) => damage.id === path.damageScenarioId) : undefined;
      const damageCandidates = linked ? [linked] : asset.damageScenarios;
      const assessmentGap = !path ? "No attack path"
        : path.damageScenarioId && !linked ? "Linked damage scenario is missing"
        : !damageCandidates.length ? "No damage scenario"
        : damageCandidates.some((damage) => IMPACT_CATEGORY_LABELS.some(({ key }) => !valid(damage.impact[key], 0, 4))) ? "Impact ratings need review"
        : FEAS_METRIC_LABELS.some(({ key }) => !valid(path.feasibility[key], 1, 5)) ? "Feasibility ratings need review"
        : null;
      const risk = path && !assessmentGap ? attackPathRisk(asset, path, method) : null;
      const complete = path ? treatmentComplete(path) : false;
      const residualRatings = path?.treatment;
      const hasResidual = !!(residualRatings?.residualImpact || residualRatings?.residualFeasibility);
      const validResidual = (!residualRatings?.residualImpact || IMPACT_CATEGORY_LABELS.every(({ key }) => valid(residualRatings.residualImpact![key], 0, 4)))
        && (!residualRatings?.residualFeasibility || FEAS_METRIC_LABELS.every(({ key }) => valid(residualRatings.residualFeasibility![key], 1, 5)));
      const status: RegisterStatus = risk === null ? "assessment" : complete ? "recorded" : isRiskAcceptable(risk) ? "acceptable" : "treatment";
      rows.push({
        id: `${item.id}/${asset.id}/${threat.id}/${path?.id ?? "unassessed"}`,
        method, item: item.name, asset: asset.name, threat: threat.title, path: path?.title ?? "No attack path",
        stride: STRIDE_LABELS[threat.stride],
        impactBasis: assessmentGap ?? (linked ? linked.title : "Maximum impact across asset damage scenarios"),
        risk, residual: path && risk !== null && complete && hasResidual && validResidual ? residualRisk(asset, path, method) : null,
        residualNote: !validResidual ? "Ratings need review" : hasResidual && !complete ? "Decision incomplete" : "Not rated",
        status, assessmentGap, decision: path?.treatment ? TREATMENT_LABELS[path.treatment.option] : "Not recorded",
        target: { kind: path ? "attackPath" : "threat", id: path?.id ?? threat.id, label: path?.title ?? threat.title,
          context: `${item.name} › ${asset.name} › ${threat.title}`, view: "tara", itemId: item.id, assetId: asset.id, threatId: threat.id },
      });
    }
  }
  const order: Record<RegisterStatus, number> = { assessment: 0, treatment: 1, recorded: 2, acceptable: 3 };
  return rows.sort((a, b) => order[a.status] - order[b.status] || (b.risk ?? 0) - (a.risk ?? 0));
}

export function filterRiskRegister(rows: RiskRegisterRow[], query: string, filter: RegisterFilter, riskFilter: RegisterRiskFilter = "all"): RiskRegisterRow[] {
  const normalized = query.trim().toLocaleLowerCase();
  return rows.filter((row) => (filter === "all" || row.status === filter)
    && (riskFilter === "all" || (riskFilter === "unassessed" ? row.risk === null : row.risk === Number(riskFilter)))
    && [row.item, row.asset, row.threat, row.path, row.stride, row.target.id].some((value) => value.toLocaleLowerCase().includes(normalized)));
}

/** Quote every field and neutralize spreadsheet formulas in user-authored text. */
export function riskRegisterCsv(rows: RiskRegisterRow[]): string {
  const cell = (value: string | number) => {
    let text = String(value);
    if (/^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const headers = ["Item", "Asset", "Threat", "Attack path", "STRIDE", "Initial risk", "Residual risk", "Review status", "Treatment", "Impact basis", "Feasibility method", "Item ID", "Asset ID", "Threat ID", "Record ID"];
  const values = rows.map((row) => [row.item, row.asset, row.threat, row.path, row.stride,
    row.risk === null ? "Needs assessment" : `${row.risk} — ${RISK_NAMES[row.risk]}`,
    row.residual === null ? row.residualNote : `${row.residual} — ${RISK_NAMES[row.residual]}`,
    REGISTER_STATUS_LABELS[row.status], row.decision, row.impactBasis, row.method,
    row.target.itemId ?? "", row.target.assetId ?? "", row.target.threatId ?? "", row.target.id]);
  return [headers, ...values].map((row) => row.map(cell).join(",")).join("\r\n");
}
