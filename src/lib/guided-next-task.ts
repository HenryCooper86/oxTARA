import { activeControls } from "./controls";
import { assessmentGap, attackPathRisk, isRiskAcceptable, validImpact } from "./engine";
import { isTreated, readinessPolicyOf } from "./readiness-policy";
import { riskModelOf } from "./risk-model";
import { treatmentComplete } from "./treatment";
import { feasibilityMethodOf } from "./feasibility-method";
import type { SearchHit } from "./search";
import type { Asset, FeasibilityMethod, Item, Project, ThreatScenario } from "./types";

export type GuidedEditorAction = "edit-boundary" | "add-asset" | "add-damage" | "edit-damage" | "add-threat" | "add-path" | "edit-path" | "add-control" | "review-controls";
export interface GuidedEditorRequest { projectId: string; action: GuidedEditorAction; target: SearchHit; focusRationale?: boolean }
const ACTION_LABELS: Record<GuidedEditorAction, string> = {
  "edit-boundary": "Describe this boundary", "add-asset": "Add your first asset",
  "add-damage": "Describe possible harm", "edit-damage": "Review impact ratings",
  "add-threat": "Add a threat scenario", "add-path": "Describe an attack path",
  "edit-path": "Review this attack path", "add-control": "Add a control", "review-controls": "Review control evidence",
};

export type GuidedNextTask = { label: string; action?: GuidedEditorAction } & (
  | { kind: "boundary"; detail: string }
  | { kind: "reports"; detail: string }
  | { kind: "record" | "treatment"; target: SearchHit; detail: string });

/** Read-only navigation in the same stage order as projectReadiness. Shared rating
 * and treatment checks keep the guide aligned with the engineering model. */
export function nextGuidedTask(project: Project, method: FeasibilityMethod): GuidedNextTask {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const record = (action: GuidedEditorAction, detail: string, item: Item, asset?: Asset, threat?: ThreatScenario, target?: Partial<SearchHit>): Extract<GuidedNextTask, { target: SearchHit }> => ({
    kind: "record", detail, action, label: ACTION_LABELS[action],
    target: {
      kind: threat ? "threat" : asset ? "asset" : "item",
      id: threat?.id ?? asset?.id ?? item.id,
      label: threat?.title ?? asset?.name ?? item.name,
      context: [item.name, asset?.name, threat?.title].filter(Boolean).join(" › "),
      view: "tara", itemId: item.id, assetId: asset?.id, threatId: threat?.id,
      ...target,
    },
  });
  if (!project.items.length) return { kind: "boundary", label: "Define system boundary", detail: "Define the system boundary." };
  const incompleteScope = project.items.find((item) => !item.description.trim());
  if (incompleteScope) return record("edit-boundary", `Describe the boundary and operating context for ${incompleteScope.name}.`, incompleteScope);
  const missingAssets = project.items.find((item) => !item.assets.length);
  if (missingAssets) return record("add-asset", `Add an asset to ${missingAssets.name}.`, missingAssets);

  const assets = project.items.flatMap((item) => item.assets.map((asset) => ({ item, asset })));
  for (const { item, asset } of assets) {
    if (!asset.damageScenarios.length) return record("add-damage", `Describe the harm if ${asset.name} is compromised.`, item, asset);
    const invalid = asset.damageScenarios.find((damage) => !validImpact(damage.impact));
    if (invalid) return record("edit-damage", `Review impact ratings for ${invalid.title}.`, item, asset, undefined, { kind: "damage", id: invalid.id, label: invalid.title });
  }
  const missingThreats = assets.find(({ asset }) => !asset.threatScenarios.length);
  if (missingThreats) return record("add-threat", `Add a threat scenario for ${missingThreats.asset.name}.`, missingThreats.item, missingThreats.asset);

  const threats = assets.flatMap(({ item, asset }) => asset.threatScenarios.map((threat) => ({ item, asset, threat })));
  for (const { item, asset, threat } of threats) {
    if (!threat.attackPaths.length) return record("add-path", `Add an attack path for ${threat.title}.`, item, asset, threat);
    const incomplete = threat.attackPaths.find((path) => assessmentGap(asset, path));
    if (incomplete) return record("edit-path", `${assessmentGap(asset, incomplete)}: ${incomplete.title}.`, item, asset, threat, { kind: "attackPath", id: incomplete.id, label: incomplete.title });
  }

  const model = riskModelOf(project);
  const policy = readinessPolicyOf(project);
  const needsTreatment = threats.flatMap(({ item, asset, threat }) => threat.attackPaths
    .filter((path) => !isRiskAcceptable(attackPathRisk(asset, path, method, model), model))
    .map((path) => ({ item, asset, threat, path })));
  const missingControls = needsTreatment.find(({ threat }) => !isTreated(project, threat, policy));
  if (missingControls) {
    const { item, asset, threat } = missingControls;
    const reviewEvidence = policy.treatment === "verified" && activeControls(project, threat).length > 0;
    return record(reviewEvidence ? "review-controls" : "add-control", `${reviewEvidence ? "Verify a control with passing evidence" : "Add a control"} for ${threat.title}.`, item, asset, threat);
  }
  const missingDecision = needsTreatment.find(({ path }) => !treatmentComplete(path));
  if (missingDecision) {
    const { item, asset, threat, path } = missingDecision;
    return { ...record("edit-path", `Record a treatment decision and rationale for ${path.title}.`, item, asset, threat, { kind: "attackPath", id: path.id, label: path.title }), kind: "treatment", label: "Record treatment decision" };
  }
  return { kind: "reports", label: "Review report checks", detail: "Review the report, supporting evidence, and publication checks." };
}
