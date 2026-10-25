import { assessmentGap, attackPathRisk, isRiskAcceptable, validImpact } from "./engine";
import { isTreated, readinessPolicyOf } from "./readiness-policy";
import { riskModelOf } from "./risk-model";
import { treatmentComplete } from "./treatment";
import { feasibilityMethodOf } from "./feasibility-method";
import type { SearchHit } from "./search";
import type { Asset, FeasibilityMethod, Item, Project, ThreatScenario } from "./types";

export type GuidedNextTask =
  | { kind: "boundary"; detail: string }
  | { kind: "reports"; detail: string }
  | { kind: "record" | "treatment"; target: SearchHit; detail: string };

/** Read-only navigation in the same stage order as projectReadiness. Shared rating
 * and treatment checks keep the guide aligned with the engineering model. */
export function nextGuidedTask(project: Project, method: FeasibilityMethod): GuidedNextTask {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const record = (detail: string, item: Item, asset?: Asset, threat?: ThreatScenario, target?: Partial<SearchHit>): Extract<GuidedNextTask, { target: SearchHit }> => ({
    kind: "record", detail,
    target: {
      kind: threat ? "threat" : asset ? "asset" : "item",
      id: threat?.id ?? asset?.id ?? item.id,
      label: threat?.title ?? asset?.name ?? item.name,
      context: [item.name, asset?.name, threat?.title].filter(Boolean).join(" › "),
      view: "tara", itemId: item.id, assetId: asset?.id, threatId: threat?.id,
      ...target,
    },
  });
  if (!project.items.length) return { kind: "boundary", detail: "Define the system boundary." };
  const incompleteScope = project.items.find((item) => !item.description.trim());
  if (incompleteScope) return record(`Describe the boundary and operating context for ${incompleteScope.name}.`, incompleteScope);
  const missingAssets = project.items.find((item) => !item.assets.length);
  if (missingAssets) return record(`Add an asset to ${missingAssets.name}.`, missingAssets);

  const assets = project.items.flatMap((item) => item.assets.map((asset) => ({ item, asset })));
  for (const { item, asset } of assets) {
    if (!asset.damageScenarios.length) return record(`Describe the harm if ${asset.name} is compromised.`, item, asset);
    const invalid = asset.damageScenarios.find((damage) => !validImpact(damage.impact));
    if (invalid) return record(`Review impact ratings for ${invalid.title}.`, item, asset, undefined, { kind: "damage", id: invalid.id, label: invalid.title });
  }
  const missingThreats = assets.find(({ asset }) => !asset.threatScenarios.length);
  if (missingThreats) return record(`Add a threat scenario for ${missingThreats.asset.name}.`, missingThreats.item, missingThreats.asset);

  const threats = assets.flatMap(({ item, asset }) => asset.threatScenarios.map((threat) => ({ item, asset, threat })));
  for (const { item, asset, threat } of threats) {
    if (!threat.attackPaths.length) return record(`Add an attack path for ${threat.title}.`, item, asset, threat);
    const incomplete = threat.attackPaths.find((path) => assessmentGap(asset, path));
    if (incomplete) return record(`${assessmentGap(asset, incomplete)}: ${incomplete.title}.`, item, asset, threat, { kind: "attackPath", id: incomplete.id, label: incomplete.title });
  }

  const model = riskModelOf(project);
  const policy = readinessPolicyOf(project);
  const needsTreatment = threats.flatMap(({ item, asset, threat }) => threat.attackPaths
    .filter((path) => !isRiskAcceptable(attackPathRisk(asset, path, method, model), model))
    .map((path) => ({ item, asset, threat, path })));
  const missingControls = needsTreatment.find(({ threat }) => !isTreated(project, threat, policy));
  if (missingControls) {
    const { item, asset, threat } = missingControls;
    return record(`${policy.treatment === "verified" ? "Verify a control with passing evidence" : "Add a control"} for ${threat.title}.`, item, asset, threat);
  }
  const missingDecision = needsTreatment.find(({ path }) => !treatmentComplete(path));
  if (missingDecision) {
    const { item, asset, threat, path } = missingDecision;
    return { ...record(`Record a treatment decision and rationale for ${path.title}.`, item, asset, threat, { kind: "attackPath", id: path.id, label: path.title }), kind: "treatment" };
  }
  return { kind: "reports", detail: "Review the report, supporting evidence, and publication checks." };
}
