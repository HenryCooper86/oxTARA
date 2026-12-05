// Pure draft and feasibility helpers for TreatmentPanel
import { attackFeasibility, FEAS_METRIC_LABELS, IMPACT_CATEGORY_LABELS } from "../../lib/engine";
import type { AttackPath, FeasibilityMethod, FeasibilityMetrics, ImpactRating, Project, RiskTreatmentOption } from "../../lib/types";

export function treatmentAttackFeasibility(path: AttackPath, method: FeasibilityMethod): number | null {
  return attackFeasibility(path.feasibility, method);
}

export interface TreatmentDraft {
  option: RiskTreatmentOption;
  rationale: string;
  decidedBy: string;
  residualFeasibility?: FeasibilityMetrics;
  residualImpact?: ImpactRating;
}

export const draftKey = (projectId: string, pathId: string) => `${projectId}::${pathId}`;

function projectPathIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) ids.add(path.id);
      }
    }
  }
  return ids;
}

export function pruneDrafts(drafts: Record<string, TreatmentDraft>, project: Project): Record<string, TreatmentDraft> {
  const prefix = `${project.id}::`;
  const validKeys = new Set(Array.from(projectPathIds(project), (pathId) => draftKey(project.id, pathId)));
  let changed = false;
  const next: Record<string, TreatmentDraft> = {};
  for (const [key, draft] of Object.entries(drafts)) {
    if (key.startsWith(prefix) && !validKeys.has(key)) { changed = true; continue; }
    next[key] = draft;
  }
  return changed ? next : drafts;
}

const FEAS_KEYS = FEAS_METRIC_LABELS.map((metric) => metric.key);
const IMPACT_KEYS = IMPACT_CATEGORY_LABELS.map((category) => category.key);

function sameFeasibility(a?: FeasibilityMetrics, b?: FeasibilityMetrics): boolean {
  if (!a || !b) return !a && !b;
  return FEAS_KEYS.every((key) => a[key] === b[key]);
}

function sameImpact(a?: ImpactRating, b?: ImpactRating): boolean {
  if (!a || !b) return !a && !b;
  return IMPACT_KEYS.every((key) => a[key] === b[key]);
}

export function treatmentDraftFromPath(path: AttackPath): TreatmentDraft {
  const treatment = path.treatment;
  return {
    option: treatment?.option ?? "reduce",
    rationale: treatment?.rationale ?? "",
    decidedBy: treatment?.decidedBy ?? "",
    residualFeasibility: treatment?.residualFeasibility,
    residualImpact: treatment?.residualImpact,
  };
}

export function treatmentDraftDiffers(draft: TreatmentDraft, path: AttackPath): boolean {
  const recorded = treatmentDraftFromPath(path);
  return draft.option !== recorded.option
    || draft.rationale !== recorded.rationale
    || draft.decidedBy !== recorded.decidedBy
    || !sameFeasibility(draft.residualFeasibility, recorded.residualFeasibility)
    || !sameImpact(draft.residualImpact, recorded.residualImpact);
}
