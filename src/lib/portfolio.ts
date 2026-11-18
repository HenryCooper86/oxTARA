import type { ProjectMeta } from "./types";

export type PortfolioFilter = "all" | "assessments" | "training" | "attention";
type CountField = "itemCount" | "assetCount" | "threatCount" | "attackPathCount" | "highRiskCount" | "criticalRiskCount" | "pendingDecisionCount" | "incompleteDamageCount" | "unassessedThreatCount" | "aboveThresholdPathCount" | "residualAboveThresholdCount";
const summaryFields: CountField[] = ["itemCount", "assetCount", "threatCount", "attackPathCount", "highRiskCount", "criticalRiskCount", "pendingDecisionCount", "incompleteDamageCount", "unassessedThreatCount", "aboveThresholdPathCount", "residualAboveThresholdCount"];

export const isKnownCount = (value: number | undefined): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const projectCountLabel = (value: number | undefined): string => isKnownCount(value) ? String(value) : "Not calculated";
const positive = (value: number | undefined) => isKnownCount(value) && value > 0;
const incomplete = (project: ProjectMeta) => summaryFields.some(field => !isKnownCount(project[field]));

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
    residual: sumCounts(assessments, ["residualAboveThresholdCount"]),
    treatment: sumCounts(assessments, ["pendingDecisionCount"]),
    impacts: sumCounts(assessments, ["incompleteDamageCount"]),
    unassessed: sumCounts(assessments, ["unassessedThreatCount"]),
  };
}

export function needsAttention(project: ProjectMeta): boolean {
  return !project.trainingExample && (incomplete(project) || [project.highRiskCount, project.criticalRiskCount,
    project.pendingDecisionCount, project.incompleteDamageCount, project.unassessedThreatCount, project.aboveThresholdPathCount, project.residualAboveThresholdCount].some(positive));
}

export function filterPortfolio(projects: ProjectMeta[], query: string, filter: PortfolioFilter): ProjectMeta[] {
  const term = query.trim().toLocaleLowerCase();
  return projects.filter(project => {
    if (filter === "assessments" && project.trainingExample) return false;
    if (filter === "training" && !project.trainingExample) return false;
    if (filter === "attention" && !needsAttention(project)) return false;
    return !term || [project.name, project.description, project.vehicleType ?? ""].some(text => text.toLocaleLowerCase().includes(term));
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
  if (incomplete(project)) return { label: "Open to review", tone: "default" };
  if (project.threatCount === 0) return { label: "Scoping", tone: "accent" };
  return { label: "Within threshold", tone: "success" };
}
