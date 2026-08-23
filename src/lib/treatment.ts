// TARA Agent — ISO/SAE 21434 risk treatment decisions and residual risk
import { assetMaxImpact, attackFeasibility, impactValue, riskValue } from "./engine";
import type { AttackPath, Asset, RiskTreatmentOption, RiskValue } from "./types";

export const TREATMENT_LABELS: Record<RiskTreatmentOption, string> = {
  avoid: "Avoid",
  reduce: "Reduce",
  share: "Share",
  retain: "Retain",
};

/**
 * Residual risk of an attack path after treatment.
 *
 * Mirrors `attackPathRisk`'s impact resolution exactly: a linked damage scenario's
 * impact wins over the asset's max impact. Falls back to the initial feasibility /
 * impact ratings when the recorded decision does not carry residual ones.
 *
 * Deliberately NOT clamped to the initial risk — see the "reports what the recorded
 * ratings say" test in treatment.test.ts for why.
 */
export function residualRisk(asset: Asset, path: AttackPath): RiskValue {
  const dmg = path.damageScenarioId
    ? asset.damageScenarios.find((d) => d.id === path.damageScenarioId)
    : undefined;
  const baseImpact = dmg ? impactValue(dmg.impact) : assetMaxImpact(asset);

  const treatment = path.treatment;
  const impact = treatment?.residualImpact ? impactValue(treatment.residualImpact) : baseImpact;
  const feasibility = attackFeasibility(treatment?.residualFeasibility ?? path.feasibility, "max");

  return riskValue(feasibility, impact);
}

/** True once a decision is recorded with a non-blank rationale, for any treatment option. */
export function treatmentComplete(path: AttackPath): boolean {
  const treatment = path.treatment;
  if (!treatment) return false;
  return treatment.rationale.trim().length > 0;
}
