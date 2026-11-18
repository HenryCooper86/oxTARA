import { assessmentRecords } from "./assessment-changes";
import { assessmentFieldChanges, type AssessmentFieldChange } from "./assessment-diff";
import { canonicalJson } from "./governance";
import { recordRef } from "./record-refs";
import { TREATMENT_LABELS } from "./treatment";
import type { AttackPath, Project } from "./types";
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
  /** A selection expires if the comparison the engineer saw changes. */
  selectionKey: string;
}

const sentenceOf = (treatment: AttackPath["treatment"]): string | null =>
  treatment ? `${TREATMENT_LABELS[treatment.option]} — ${treatment.rationale.trim() || "No rationale recorded"}` : null;

export interface ReviewResponseDiff {
  error: string | null;
  decisions: ReviewerDecisionChange[];
  otherChanges: number;
  incomplete: number;
  missingPaths: number;
}

function indexedRecords(project: Project) {
  const records = [...assessmentRecords(project).values()];
  return new Map(records.map((record) => [record.target.kind + "/" + record.target.id, record]));
}

const location = (target: SearchHit) => ({ itemId: target.itemId, assetId: target.assetId, threatId: target.threatId });

/** Two snapshots from the same analysis. Their differences have no implied edit chronology. */
export function reviewResponseDiff(current: Project, returned: Project): ReviewResponseDiff {
  const result: ReviewResponseDiff = { error: null, decisions: [], otherChanges: 0, incomplete: 0, missingPaths: 0 };
  if (current.id !== returned.id) {
    result.error = "The file belongs to a different analysis. Choose a returned copy of this analysis.";
    return result;
  }
  const here = indexedRecords(current);
  const there = indexedRecords(returned);
  for (const key of new Set([...here.keys(), ...there.keys()])) {
    const local = here.get(key);
    const incoming = there.get(key);
    if (!local || !incoming) {
      result.otherChanges++;
      if (incoming?.decision?.rationale.trim()) result.missingPaths++;
      continue;
    }
    const mine = local.decision;
    const theirs = incoming.decision;
    const changedGroups = Object.keys(local.groups).filter((group) => canonicalJson(local.groups[group]) !== canonicalJson(incoming.groups[group]));
    const moved = canonicalJson(location(local.target)) !== canonicalJson(location(incoming.target));
    const basisChanged = moved || changedGroups.length > 0;
    if (basisChanged) result.otherChanges++;
    if (!theirs || canonicalJson(mine) === canonicalJson(theirs)) continue;
    if (!theirs.rationale.trim()) { result.incomplete++; continue; }
    const details = changedGroups.flatMap((group) => assessmentFieldChanges(group, local.groups[group], incoming.groups[group]));
    if (moved) details.push(...assessmentFieldChanges("Record location", location(local.target), location(incoming.target)));
    details.push(...assessmentFieldChanges("Treatment decision", mine, theirs));
    const target = local.target;
    result.decisions.push({
      pathId: target.id, ref: recordRef(current, target.id), pathTitle: target.label,
      threatTitle: here.get("threat/" + target.threatId)?.target.label ?? target.context,
      kind: mine ? "changed" : "added", before: sentenceOf(mine), after: sentenceOf(theirs)!,
      target, details, basisChanged, selectionKey: canonicalJson([target.id, mine, theirs, details]),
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
