// TARA Agent — ISO/SAE 21434 risk treatment decisions and residual risk
import { assetMaxImpact, attackFeasibility, attackPathRisk, impactValue, riskValue } from "./engine";
import type { AttackPath, Asset, Project, RiskTreatmentOption, RiskValue } from "./types";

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

export interface TreatmentSummary {
  /** Attack paths whose initial risk exceeds the acceptable threshold (`isRiskAcceptable`). */
  required: number;
  /** Of those, how many already carry a complete decision (see `treatmentComplete`). */
  decided: number;
}

/**
 * Counts, across the whole project, how many attack paths require an explicit ISO/SAE
 * 21434 risk-treatment decision (risk > 2, matching `isRiskAcceptable`) and how many of
 * those already carry one.
 *
 * Granularity is the attack path, not the threat: risk is computed per path
 * (`attackPathRisk`), so that is where the decision belongs — matching where Task 1 put
 * `RiskTreatmentDecision` on `AttackPath`.
 */
export function treatmentSummary(project: Project): TreatmentSummary {
  let required = 0;
  let decided = 0;
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          if (attackPathRisk(asset, path) <= 2) continue;
          required++;
          if (treatmentComplete(path)) decided++;
        }
      }
    }
  }
  return { required, decided };
}
