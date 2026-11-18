// oxTARA — ISO/SAE 21434 risk treatment decisions and residual risk
import { pathImpactValue, validFeasibility, validImpact, assessmentGap, attackFeasibility, attackPathRisk, clamp, impactValue, isRiskAcceptable, riskValue } from "./engine";
import { DEFAULT_RISK_MODEL, riskModelOf } from "./risk-model";
import { feasibilityMethodOf } from "./feasibility-method";
import type { AttackPath, AttackVector, Asset, Cal, FeasibilityMethod, Project, RiskModel, RiskTreatmentOption, RiskValue } from "./types";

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
export function residualRisk(asset: Asset, path: AttackPath, method: FeasibilityMethod, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue | null {
  if (assessmentGap(asset, path)) return null;
  if (path.treatment?.residualImpact && !validImpact(path.treatment.residualImpact)) return null;
  if (path.treatment?.residualFeasibility && !validFeasibility(path.treatment.residualFeasibility)) return null;

  const treatment = path.treatment;
  const impact = treatment?.residualImpact ? impactValue(treatment.residualImpact) : pathImpactValue(asset, path);
  const feasibility = attackFeasibility(treatment?.residualFeasibility ?? path.feasibility, method);

  return feasibility === null || impact === null ? null : riskValue(feasibility, impact, model);
}

/** A saved decision can retain ratings even when the initial assessment needs repair. */
export function recordedResidualAssessment(asset: Asset, path: AttackPath | null, method: FeasibilityMethod, model: RiskModel = DEFAULT_RISK_MODEL) {
  const decision = path?.treatment;
  if (!path || (!decision?.residualImpact && !decision?.residualFeasibility)) return { risk: null, note: "Not rated" };
  if ((decision.residualImpact && !validImpact(decision.residualImpact))
    || (decision.residualFeasibility && !validFeasibility(decision.residualFeasibility))) {
    return { risk: null, note: "Ratings need review" };
  }
  if (!treatmentComplete(path)) return { risk: null, note: "Decision incomplete" };
  const risk = residualRisk(asset, path, method, model);
  return { risk, note: risk === null ? "Initial assessment incomplete" : "" };
}

export function recordedResidualRisk(asset: Asset, path: AttackPath, method: FeasibilityMethod, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue | null {
  return recordedResidualAssessment(asset, path, method, model).risk;
}

/** Count outcomes for paths with a recorded decision, including those awaiting a usable rating. */
export function residualResultCounts(project: Project, method: FeasibilityMethod, model: RiskModel) {
  let residualAboveThresholdCount = 0, unresolvedResidualCount = 0;
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    for (const path of threat.attackPaths) {
      if (!treatmentComplete(path)) continue;
      const risk = recordedResidualRisk(asset, path, method, model);
      if (risk === null) unresolvedResidualCount++;
      else if (!isRiskAcceptable(risk, model)) residualAboveThresholdCount++;
    }
  }
  return { residualAboveThresholdCount, unresolvedResidualCount };
}

export function residualAboveThresholdCount(project: Project, method: FeasibilityMethod, model: RiskModel): number {
  return residualResultCounts(project, method, model).residualAboveThresholdCount;
}

/** True once a decision is recorded with a non-blank rationale, for any treatment option. */
export function treatmentComplete(path: AttackPath): boolean {
  const treatment = path.treatment;
  if (!treatment) return false;
  return treatment.rationale.trim().length > 0;
}

export const INITIAL_RISKS_WITHIN_THRESHOLD = "All assessed initial path risks are within the project threshold. These ratings do not require a formal treatment decision.";

/** A zero count of known decisions is conclusive only after risk is assessed. */
export function pendingTreatmentNote(hasThreats: boolean, hasIncompleteRisk: boolean): string {
  if (!hasThreats) return "Record threat scenarios and assess their risks to determine which paths require treatment.";
  return hasIncompleteRisk ? "Complete the outstanding assessments to determine which paths require treatment." : "";
}

export interface TreatmentSummary {
  /** Attack paths whose initial risk exceeds the acceptable threshold (`isRiskAcceptable`). */
  required: number;
  /** Of those, how many already carry a complete decision (see `treatmentComplete`). */
  decided: number;
}

/**
 * Counts, across the whole project, how many attack paths require an explicit ISO/SAE
 * 21434 risk-treatment decision and how many of those already carry one.
 *
 * The threshold is `isRiskAcceptable` itself, never a re-derived literal: this count
 * drives `projectReadiness`'s treatment-decision gate (engine.ts), the Assurance tab
 * count and the TREATMENT metric strip, while `treatmentDecisionRows` (reporting.ts)
 * selects the same required paths. The treatment editor also shows recorded decisions
 * on assessed paths that now fall within the threshold.
 *
 * Granularity is the attack path, not the threat: risk is computed per path
 * (`attackPathRisk`), so that is where the decision belongs — matching where Task 1 put
 * `RiskTreatmentDecision` on `AttackPath`.
 */
export function treatmentSummary(project: Project, method: FeasibilityMethod): TreatmentSummary {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const model = riskModelOf(project);
  let required = 0;
  let decided = 0;
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          const initialRisk = attackPathRisk(asset, path, method, model);
          if (initialRisk === null || isRiskAcceptable(initialRisk, model)) continue;
          required++;
          if (treatmentComplete(path)) decided++;
        }
      }
    }
  }
  return { required, decided };
}

// ---------- CAL (Cybersecurity Assurance Level) ----------

/** Impact band used to enter `CAL_TABLE`; derived from `impactValue` (1..5) by `impactBand`. */
type ImpactBand = "severe" | "major" | "moderate" | "negligible";

/** 5 -> severe, 4 -> major, 3 -> moderate, 1-2 -> negligible. Clamps out-of-range input. */
function impactBand(impact: number): ImpactBand {
  switch (clamp(impact, 1, 5)) {
    case 5:
      return "severe";
    case 4:
      return "major";
    case 3:
      return "moderate";
    default:
      return "negligible"; // 1 or 2
  }
}

/**
 * ISO/SAE 21434:2021 Annex E CAL determination table: impact band x attack vector -> CAL.
 * Mirrors the precedent set by the default risk matrix in risk-model.ts ("ISO/SAE 21434 style").
 *
 * VERIFIED against the standard text on 2026-09-08: every cell matches Table E.1, the example
 * CAL determination in Annex E. Annex E is informative — the table is the standard's worked
 * example, not a normative requirement — so the qualifier printed with every CAL value says
 * so. The original transcription had severe x adjacent as CAL3; the standard has CAL4.
 * `CAL_TABLE` is kept as a single exported constant so any future correction is a one-place
 * edit. The impact band (impactBand above) is this app's own compression of its five-level
 * impact value onto the standard's four impact ratings, unchanged by the verification.
 *
 * treatment.test.ts holds a literal, independently-typed duplicate of this table (in the same
 * style as the RISK_MATRIX / ASIL_TABLE characterization tests in engine.test.ts) so that an
 * accidental — or unreviewed — change here cannot pass the test suite silently. Update that
 * duplicate deliberately alongside any verified correction, never by importing this constant
 * into the test.
 */
export const CAL_TABLE: Record<ImpactBand, Record<AttackVector, Cal>> = {
  severe: { network: "CAL4", adjacent: "CAL4", local: "CAL3", physical: "CAL2" },
  major: { network: "CAL3", adjacent: "CAL3", local: "CAL2", physical: "CAL1" },
  moderate: { network: "CAL2", adjacent: "CAL2", local: "CAL1", physical: "CAL1" },
  negligible: { network: "CAL1", adjacent: "CAL1", local: "CAL1", physical: "CAL1" },
};

/**
 * Repeated verbatim everywhere a CAL value appears — badges, hints, the report's CAL
 * table, the JSON export. Lives here, next to `CAL_TABLE` and `calOf` (the thing it
 * qualifies), rather than in reporting.ts, so a UI component that only needs `calOf`
 * (e.g. GoalsPanel) doesn't have to import a reporting-layer module just to get this
 * string. reporting.ts and ReportDocument.tsx import it from here rather than each
 * declaring — or re-exporting — their own copy.
 */
export const CAL_QUALIFIER =
  "ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination — verified against the standard text on 2026-09-08.";

/**
 * Cybersecurity Assurance Level for an impact value (1..5, as returned by `impactValue`) and
 * an engineer-set attack vector. Out-of-range impact clamps into the table — impact below 1
 * clamps up to 1 (negligible), above 5 clamps down to 5 (severe) — matching the clamping
 * convention `riskValue` and `asilOf` already use elsewhere in this codebase.
 *
 * `vector` is never inferred automatically from an attack path: a wrong CAL is worse than an
 * absent one, so the caller (UI) must set it explicitly, at most *suggesting* a value from an
 * attack path's recorded vector string.
 *
 * Every surface that displays this value carries the Annex E qualifier (`CAL_QUALIFIER`) so a
 * reader knows the table is the standard's informative example — see the CAL_TABLE comment above.
 */
export function calOf(impact: number, vector: AttackVector): Cal {
  return CAL_TABLE[impactBand(impact)][vector];
}
