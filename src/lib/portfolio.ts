import type { ProjectMeta } from "./types";

export type PortfolioFilter = "all" | "assessments" | "training" | "attention" | AttentionReason;
type CountField = "itemCount" | "assetCount" | "threatCount" | "attackPathCount" | "highRiskCount" | "criticalRiskCount" | "pendingDecisionCount" | "incompleteDamageCount" | "unassessedThreatCount" | "aboveThresholdPathCount" | "residualAboveThresholdCount" | "unresolvedResidualCount";
const summaryFields: CountField[] = ["itemCount", "assetCount", "threatCount", "attackPathCount", "highRiskCount", "criticalRiskCount", "pendingDecisionCount", "incompleteDamageCount", "unassessedThreatCount", "aboveThresholdPathCount", "residualAboveThresholdCount", "unresolvedResidualCount"];

export const isKnownCount = (value: number | undefined): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const projectCountLabel = (value: number | undefined): string => isKnownCount(value) ? String(value) : "Not calculated";
const positive = (value: number | undefined) => isKnownCount(value) && value > 0;
const incomplete = (project: ProjectMeta) => summaryFields.some(field => !isKnownCount(project[field]));

export const attentionReasons = {
  priority: { label: "High or critical scenario risk", matches: (p: ProjectMeta) => positive(p.highRiskCount) || positive(p.criticalRiskCount) },
  initial: { label: "Initial risk above threshold", matches: (p: ProjectMeta) => positive(p.aboveThresholdPathCount) },
  treatment: { label: "Pending treatment decisions", matches: (p: ProjectMeta) => positive(p.pendingDecisionCount) },
  "residual-review": { label: "Recorded decisions without residual results", matches: (p: ProjectMeta) => positive(p.unresolvedResidualCount) },
  residual: { label: "Residual risk above threshold", matches: (p: ProjectMeta) => positive(p.residualAboveThresholdCount) },
  unassessed: { label: "Incomplete threat assessments", matches: (p: ProjectMeta) => positive(p.unassessedThreatCount) },
  impacts: { label: "Incomplete impact ratings", matches: (p: ProjectMeta) => positive(p.incompleteDamageCount) },
  incomplete: { label: "Incomplete summaries", matches: incomplete },
};
export type AttentionReason = keyof typeof attentionReasons;

export interface PortfolioCount { value: number; known: number; expected: number }
function sumCounts(projects: ProjectMeta[], fields: CountField[]): PortfolioCount {
  let value = 0, known = 0;
  for (const project of projects) for (const field of fields) {
    const count = project[field];
    if (isKnownCount(count)) { value += count; known++; }
  }
  return { value, known, expected: projects.length * fields.length };
}

export function countLabel(count: PortfolioCount): string {
  if (count.known === count.expected) return String(count.value);
  return count.known === 0 ? "Not calculated" : `At least ${count.value}`;
}

export function portfolioSummary(projects: ProjectMeta[]) {
  const assessments = projects.filter(project => !project.trainingExample);
  return {
    assessments: assessments.length,
    training: projects.length - assessments.length,
    incomplete: assessments.filter(incomplete).length,
    assets: sumCounts(assessments, ["assetCount"]),
    threats: sumCounts(assessments, ["threatCount"]),
    priority: sumCounts(assessments, ["highRiskCount", "criticalRiskCount"]),
    initial: sumCounts(assessments, ["aboveThresholdPathCount"]),
    "residual-review": sumCounts(assessments, ["unresolvedResidualCount"]),
    residual: sumCounts(assessments, ["residualAboveThresholdCount"]),
    treatment: sumCounts(assessments, ["pendingDecisionCount"]),
    impacts: sumCounts(assessments, ["incompleteDamageCount"]),
    unassessed: sumCounts(assessments, ["unassessedThreatCount"]),
  };
}

export function needsAttention(project: ProjectMeta): boolean {
  return !project.trainingExample && Object.values(attentionReasons).some(reason => reason.matches(project));
}

export function filterPortfolio(projects: ProjectMeta[], query: string, filter: PortfolioFilter): ProjectMeta[] {
  const term = query.trim().toLocaleLowerCase();
  return projects.filter(project => {
    if (term && ![project.name, project.description, project.vehicleType ?? ""].some(text => text.toLocaleLowerCase().includes(term))) return false;
    switch (filter) {
      case "all": return true;
      case "assessments": return !project.trainingExample;
      case "training": return !!project.trainingExample;
      case "attention": return needsAttention(project);
      default: return !project.trainingExample && attentionReasons[filter].matches(project);
    }
  });
}

export function projectStatus(project: ProjectMeta): { label: string; tone: "default" | "accent" | "success" | "warn" | "danger" } {
  if (positive(project.criticalRiskCount)) return { label: `${project.criticalRiskCount} critical`, tone: "danger" };
  if (positive(project.highRiskCount)) return { label: `${project.highRiskCount} high risk`, tone: "warn" };
  if (positive(project.unassessedThreatCount)) return { label: `${project.unassessedThreatCount} need assessment`, tone: "warn" };
  if (positive(project.pendingDecisionCount)) return { label: `${project.pendingDecisionCount} decision${project.pendingDecisionCount === 1 ? "" : "s"} needed`, tone: "warn" };
  if (positive(project.residualAboveThresholdCount)) return { label: `${project.residualAboveThresholdCount} residual risk${project.residualAboveThresholdCount === 1 ? "" : "s"} above threshold`, tone: "warn" };
  if (positive(project.aboveThresholdPathCount)) return { label: `${project.aboveThresholdPathCount} above threshold`, tone: "warn" };
  if (positive(project.incompleteDamageCount)) return { label: "Impact ratings incomplete", tone: "warn" };
  if (positive(project.unresolvedResidualCount)) return { label: "Residual risk needs review", tone: "warn" };
  if (incomplete(project)) return { label: "Open to review", tone: "default" };
  if (project.threatCount === 0) return { label: "Scoping", tone: "accent" };
  return { label: "Within threshold", tone: "success" };
}
