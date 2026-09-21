// oxTARA — the return leg of review-by-file: a colleague records treatment decisions in
// their copy of an exported package and sends it back; this module turns that file into a
// verified diff and an adoption the engineer controls. The returned project never replaces
// anything and never touches ratings — only its *decisions* can be adopted, one undo-able
// edit, matched by path id (stable across package exchange).
//
// Integrity, not identity: the digest proves the snapshot's bytes are what the exporter
// wrote (a hand-edited file fails `compareAssessmentBaseline`'s verification); who exported
// it remains the file's provenance, consistent with the app's local-first, no-account pose.
import { compareAssessmentBaseline } from "./assessment-changes";
import { canonicalJson } from "./governance";
import { recordRef } from "./record-refs";
import { TREATMENT_LABELS } from "./treatment";
import { sha256 } from "./governance";
import type { AttackPath, Project, ProjectBaseline } from "./types";
import type { SearchHit } from "./search";

/** The returned project as an in-memory baseline — the shape compareAssessmentBaseline validates. */
export function reviewResponseBaseline(returned: Project): ProjectBaseline {
  const { governance, ...snapshot } = returned;
  void governance;
  return {
    id: "review-response",
    name: "Review response",
    createdBy: "review exchange",
    createdAt: returned.updatedAt ?? new Date().toISOString(),
    digest: sha256(canonicalJson(snapshot)),
    snapshot,
  };
}

export interface ReviewerDecisionChange {
  pathId: string;
  ref: string | undefined;
  threatTitle: string;
  pathTitle: string;
  kind: "added" | "changed";
  /** Today's recorded decision, as a plain sentence; null when none is recorded. */
  before: string | null;
  /** The reviewer's decision, as a plain sentence. */
  after: string;
  target: SearchHit;
}

const sentenceOf = (treatment: AttackPath["treatment"]): string | null =>
  treatment
    ? `${TREATMENT_LABELS[treatment.option]}${treatment.rationale?.trim() ? ` — ${treatment.rationale.trim()}` : " — no rationale recorded"}`
    : null;

interface PathContext {
  path: AttackPath;
  threatTitle: string;
  target: SearchHit;
}

function pathsOf(project: Project): Map<string, PathContext> {
  const out = new Map<string, PathContext>();
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          out.set(path.id, {
            path,
            threatTitle: threat.title,
            target: {
              kind: "attackPath", id: path.id, label: path.title,
              context: `${item.name} › ${asset.name}`, view: "tara",
              itemId: item.id, assetId: asset.id, threatId: threat.id,
              ref: recordRef(project, path.id),
            },
          });
        }
      }
    }
  }
  return out;
}

export interface ReviewResponseDiff {
  /** null when the file is not the same analysis or fails digest verification. */
  error: string | null;
  decisions: ReviewerDecisionChange[];
  /** Assessment records that changed for reasons other than the listed decisions. */
  otherChanges: number;
}

/** Diffs the returned package against the current analysis; adoption is a separate step. */
export function reviewResponseDiff(current: Project, returned: Project): ReviewResponseDiff {
  if (returned.id !== current.id) {
    return { error: "The file is a different analysis — a review response must be the exported copy of this analysis.", decisions: [], otherChanges: 0 };
  }
  const baseline = reviewResponseBaseline(returned);
  const comparison = compareAssessmentBaseline(current, baseline);
  if (!comparison.valid) {
    return { error: "The returned file fails digest verification — its content changed after export.", decisions: [], otherChanges: 0 };
  }
  const here = pathsOf(current);
  const there = pathsOf(returned);
  const decisions: ReviewerDecisionChange[] = [];
  for (const [pathId, context] of here) {
    const other = there.get(pathId);
    if (!other) continue;
    const mine = context.path.treatment;
    const theirs = other.path.treatment;
    const differs = (mine?.option ?? null) !== (theirs?.option ?? null)
      || (mine?.rationale?.trim() ?? "") !== (theirs?.rationale?.trim() ?? "")
      || (mine?.residualImpact ?? null) !== (theirs?.residualImpact ?? null)
      || (mine?.residualFeasibility ?? null) !== (theirs?.residualFeasibility ?? null);
    if (!differs) continue;
    decisions.push({
      pathId,
      ref: context.target.ref,
      threatTitle: context.threatTitle,
      pathTitle: context.path.title,
      kind: mine ? "changed" : "added",
      before: sentenceOf(mine),
      after: sentenceOf(theirs) ?? "No decision recorded",
      target: context.target,
    });
  }
  // Records that changed beyond the decisions listed (the full table lives in this same tab).
  const decisionish = new Set(decisions.map((decision) => decision.pathId));
  const otherChanges = comparison.changes.filter((change) => {
    const targetId = change.target?.id;
    return !(targetId && decisionish.has(targetId));
  }).length;
  return { error: null, decisions, otherChanges };
}

/**
 * Adopts the selected decisions onto the current project (in place, inside one store
 * mutation): each chosen path receives the returned decision verbatim — option, rationale,
 * residual ratings — and nothing else. Paths that vanished or already match are skipped;
 * returns the number of decisions actually adopted.
 */
export function applyReviewerDecisions(project: Project, returned: Project, pathIds: string[]): number {
  const there = pathsOf(returned);
  let adopted = 0;
  for (const pathId of pathIds) {
    const mine = pathsOf(project).get(pathId);
    const theirs = there.get(pathId);
    if (!mine || !theirs?.path.treatment) continue;
    mine.path.treatment = structuredClone(theirs.path.treatment);
    adopted++;
  }
  return adopted;
}
