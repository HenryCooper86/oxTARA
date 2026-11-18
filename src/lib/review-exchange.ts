import { assessmentRecords } from "./assessment-changes";
import { assessmentFieldChanges, type AssessmentFieldChange } from "./assessment-diff";
import { canonicalJson } from "./governance";
import { feasibilityMethodOf } from "./feasibility-method";
import { riskModelOf } from "./risk-model";
import { recordRef } from "./record-refs";
import { recordedResidualAssessment, recordedResidualRisk, TREATMENT_LABELS } from "./treatment";
import type { AttackPath, FeasibilityMethod, Project, RiskValue } from "./types";
import type { SearchHit } from "./search";

export interface ReviewerDecisionChange {
  pathId: string;
  ref: string | undefined;
  threatTitle: string;
  pathTitle: string;
  kind: "added" | "changed";
  before: string | null;
  after: string;
  target: SearchHit;
  details: AssessmentFieldChange[];
  basisChanged: boolean;
  replacesResidualRatings: boolean;
  residual: { current: RiskValue | null; proposed: RiskValue | null; currentRated: boolean; proposedRated: boolean } | null;
  returnedResidual: ReturnType<typeof recordedResidualAssessment> | null;
  /** A selection expires if the comparison the engineer saw changes. */
  selectionKey: string;
}

const sentenceOf = (treatment: AttackPath["treatment"]): string | null =>
  treatment ? `${TREATMENT_LABELS[treatment.option]} — ${treatment.rationale.trim() || "No rationale recorded"}` : null;

type FollowUpReason = "missing-local-path" | "missing-returned-path" | "missing-rationale" | "local-decision-only";

interface ReviewPathCopy {
  target: SearchHit;
  decision: string | null;
  decidedBy?: string;
  decidedAt?: string;
}

export interface ReviewFollowUp {
  pathId: string;
  reason: FollowUpReason;
  local: ReviewPathCopy | null;
  returned: ReviewPathCopy | null;
}

type PathRecord = { target: SearchHit; decision: AttackPath["treatment"] };

function describeCopy(project: Project, record?: PathRecord): ReviewPathCopy | null {
  if (!record) return null;
  return {
    target: { ...record.target, ref: recordRef(project, record.target.id) },
    decision: sentenceOf(record.decision),
    decidedBy: record.decision?.decidedBy,
    decidedAt: record.decision?.decidedAt,
  };
}

export interface ReviewResponseDiff {
  error: string | null;
  decisions: ReviewerDecisionChange[];
  otherChanges: number;
  incomplete: number;
  missingPaths: number;
  followUp: ReviewFollowUp[];
}

function indexedRecords(project: Project) {
  const records = [...assessmentRecords(project).values()];
  return new Map(records.map((record) => [record.target.kind + "/" + record.target.id, record]));
}

const location = (target: SearchHit) => ({ itemId: target.itemId, assetId: target.assetId, threatId: target.threatId });

/** Two snapshots from the same analysis. Their differences have no implied edit chronology. */
export function reviewResponseDiff(current: Project, returned: Project, fallbackMethod?: FeasibilityMethod): ReviewResponseDiff {
  const result: ReviewResponseDiff = { error: null, decisions: [], otherChanges: 0, incomplete: 0, missingPaths: 0, followUp: [] };
  if (current.id !== returned.id) {
    result.error = "The file belongs to a different analysis. Choose a returned copy of this analysis.";
    return result;
  }
  const method = feasibilityMethodOf(current, fallbackMethod);
  const model = riskModelOf(current);
  const returnedModel = riskModelOf(returned);
  const here = indexedRecords(current);
  const there = indexedRecords(returned);
  for (const key of new Set([...here.keys(), ...there.keys()])) {
    const local = here.get(key);
    const incoming = there.get(key);
    if (!local || !incoming) {
      result.otherChanges++;
      if (incoming?.decision?.rationale.trim()) result.missingPaths++;
      const only = local ?? incoming;
      if (only?.decision) result.followUp.push({
        pathId: only.target.id, reason: local ? "missing-returned-path" : "missing-local-path",
        local: describeCopy(current, local), returned: describeCopy(returned, incoming),
      });
      continue;
    }
    const mine = local.decision;
    const theirs = incoming.decision;
    const changedGroups = Object.keys(local.groups).filter((group) => canonicalJson(local.groups[group]) !== canonicalJson(incoming.groups[group]));
    const moved = canonicalJson(location(local.target)) !== canonicalJson(location(incoming.target));
    const basisChanged = moved || changedGroups.length > 0;
    if (basisChanged) result.otherChanges++;
    if (!local.pathSource || !incoming.pathSource || canonicalJson(mine) === canonicalJson(theirs)) continue;
    if (!theirs?.rationale.trim()) {
      if (theirs) result.incomplete++;
      result.followUp.push({
        pathId: local.target.id, reason: theirs ? "missing-rationale" : "local-decision-only",
        local: describeCopy(current, local), returned: describeCopy(returned, incoming),
      });
      continue;
    }
    const details = changedGroups.flatMap((group) => assessmentFieldChanges(group, local.groups[group], incoming.groups[group]));
    if (moved) details.push(...assessmentFieldChanges("Record location", location(local.target), location(incoming.target)));
    details.push(...assessmentFieldChanges("Treatment decision", mine, theirs));
    const { asset, path } = local.pathSource;
    const currentRated = !!(mine?.residualImpact || mine?.residualFeasibility);
    const proposedRated = !!(theirs.residualImpact || theirs.residualFeasibility);
    const replacesResidualRatings = (["residualImpact", "residualFeasibility"] as const)
      .some(field => mine?.[field] !== undefined && canonicalJson(mine[field]) !== canonicalJson(theirs[field]));
    const residual = currentRated || proposedRated ? {
      current: recordedResidualRisk(asset, path, method, model),
      proposed: recordedResidualRisk(asset, { ...path, treatment: theirs }, method, model),
      currentRated, proposedRated,
    } : null;
    let returnedResidual: ReviewerDecisionChange["returnedResidual"] = null;
    if (basisChanged && proposedRated) {
      returnedResidual = returned.feasibilityMethod
        ? recordedResidualAssessment(incoming.pathSource.asset, incoming.pathSource.path, returned.feasibilityMethod, returnedModel)
        : { risk: null, note: "Feasibility method not recorded" };
    }
    const target = local.target;
    result.decisions.push({
      pathId: target.id, ref: recordRef(current, target.id), pathTitle: target.label,
      threatTitle: here.get("threat/" + target.threatId)?.target.label ?? target.context,
      kind: mine ? "changed" : "added", before: sentenceOf(mine), after: sentenceOf(theirs)!,
      target, details, basisChanged, replacesResidualRatings, residual, returnedResidual,
      selectionKey: canonicalJson([target.id, mine, theirs, details, residual, returnedResidual]),
    });
  }
  return result;
}

function allPaths(project: Project) {
  return project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.flatMap((threat) => threat.attackPaths)));
}

/** Copy only complete, selected treatments on matching records, at most once per path. */
export function applyReviewerDecisions(project: Project, returned: Project, pathIds: string[]): number {
  if (project.id !== returned.id || !pathIds.length) return 0;
  const selected = new Set(pathIds);
  const treatments = new Map(allPaths(returned).filter((path) => selected.has(path.id)).map((path) => [path.id, path.treatment]));
  let adopted = 0;
  for (const path of allPaths(project)) {
    const treatment = treatments.get(path.id);
    if (!treatment?.rationale.trim() || canonicalJson(path.treatment) === canonicalJson(treatment)) continue;
    path.treatment = structuredClone(treatment);
    adopted++;
  }
  return adopted;
}
