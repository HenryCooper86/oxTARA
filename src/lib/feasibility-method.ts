// oxTARA — per-project feasibility aggregation method
//
// How the five ISO/SAE 21434 attack-feasibility metrics collapse into one 1–5
// value ("max", "average", or "attackPotential") is a property of the ANALYSIS,
// not of the device it happens to be open on: every risk rating, readiness score
// and report fingerprint downstream of `attackFeasibility` is a function of it, so
// two engineers exchanging a project file must get identical numbers even when
// their devices default to different methods. `Project.feasibilityMethod` stores
// the choice; the device-wide default in the store only decides what NEW projects
// capture and what unstamped legacy projects resolve to.
import type { FeasibilityMethod, FeasibilityMetrics, Project } from "./types";

/** The closed set of supported methods, in UI order. Single source of truth
 * for import validation and any future method list — do not widen without
 * deciding what previously-exported projects mean. */
export const FEASIBILITY_METHODS: readonly FeasibilityMethod[] = ["max", "average", "attackPotential"];

/**
 * Two DIFFERENT defaults that must never be conflated:
 *
 *  - `DEFAULT_NEW_ANALYSIS_METHOD`: what an analysis created from now on captures
 *    when the user never chose a device default. It is ISO/SAE 21434 Annex G's own
 *    attack-potential approach.
 *  - `LEGACY_FEASIBILITY_METHOD`: what a project saved BEFORE the per-project field
 *    existed (no stored method) was rated under, and therefore must keep resolving
 *    and being stamped as. Changing this would silently re-rate every legacy
 *    analysis, so it stays "average" regardless of the new-analysis default.
 */
export const DEFAULT_NEW_ANALYSIS_METHOD: FeasibilityMethod = "attackPotential";
export const LEGACY_FEASIBILITY_METHOD: FeasibilityMethod = "average";

/**
 * The method a project imported WITHOUT any stated method (no per-project field
 * and no package meta) is stamped with. Such a file predates the per-project
 * field, so it was rated under the old default unless the engineer had
 * explicitly chosen another method on this device: use that explicit choice
 * when one is stored, otherwise the legacy default. Deliberately NOT
 * DEFAULT_NEW_ANALYSIS_METHOD, so an old file's risk values do not change just
 * because the default for brand-new analyses did.
 */
export function legacyImportMethod(explicitDeviceChoice: unknown): FeasibilityMethod {
  return isFeasibilityMethod(explicitDeviceChoice) ? explicitDeviceChoice : LEGACY_FEASIBILITY_METHOD;
}

export const FEASIBILITY_METHOD_LABELS: Record<FeasibilityMethod, string> = {
  max: "max of the five metrics",
  average: "average of the five metrics",
  attackPotential: "ISO/SAE 21434 Annex G-derived attack potential (5-level adaptation)",
};

/**
 * Informative ISO/SAE 21434:2021 Annex G / ISO 18045 Attack Potential effort weights.
 * Indexed by oxTARA's 1..5 feasibility level (index 0 = level 1 hardest / highest effort,
 * index 4 = level 5 easiest / 0 effort). Lower total effort score = higher attack feasibility.
 */
export const ATTACK_POTENTIAL_WEIGHTS: Record<keyof FeasibilityMetrics, readonly [number, number, number, number, number]> = {
  elapsedTime: [19, 17, 4, 1, 0],
  specialistExpertise: [8, 7, 6, 3, 0],
  knowledge: [11, 9, 7, 3, 0],
  windowOfOpportunity: [10, 7, 4, 1, 0],
  equipment: [9, 7, 4, 2, 0],
};

function weightFor(metric: keyof FeasibilityMetrics, level: number): number {
  const index = Math.max(0, Math.min(4, Math.round(level) - 1));
  return ATTACK_POTENTIAL_WEIGHTS[metric][index];
}

/** Total Attack Potential effort score (0 = trivial .. 57 = maximum barrier). */
export function attackPotentialSum(metrics: FeasibilityMetrics): number {
  return (
    weightFor("elapsedTime", metrics.elapsedTime) +
    weightFor("specialistExpertise", metrics.specialistExpertise) +
    weightFor("knowledge", metrics.knowledge) +
    weightFor("windowOfOpportunity", metrics.windowOfOpportunity) +
    weightFor("equipment", metrics.equipment)
  );
}

/**
 * Sum bands -> oxTARA's 1..5 feasibility rating. Annex G (Table G.7) has four
 * feasibility ratings; oxTARA's scale has five, so Annex G's "High" band
 * (0..13) is split at 9/10 into rating 5 and rating 4. This table is the single
 * source for both `attackPotentialFeasibility` and the documentation of the
 * adaptation shown in Settings and reports, so the two cannot drift.
 */
export const ATTACK_POTENTIAL_BANDS: readonly {
  readonly rating: 1 | 2 | 3 | 4 | 5;
  readonly minSum: number;
  readonly maxSum: number; // Infinity for the open top band
  readonly annexG: string;
}[] = [
  { rating: 5, minSum: 0, maxSum: 9, annexG: "High (lower part, split by oxTARA)" },
  { rating: 4, minSum: 10, maxSum: 13, annexG: "High (upper part, split by oxTARA)" },
  { rating: 3, minSum: 14, maxSum: 19, annexG: "Medium" },
  { rating: 2, minSum: 20, maxSum: 24, annexG: "Low" },
  { rating: 1, minSum: 25, maxSum: Infinity, annexG: "Very Low" },
];

/** Maps total Attack Potential effort score to oxTARA's 1..5 feasibility rating (see ATTACK_POTENTIAL_BANDS). */
export function attackPotentialFeasibility(metrics: FeasibilityMetrics): number {
  const sum = attackPotentialSum(metrics);
  const band = ATTACK_POTENTIAL_BANDS.find((b) => sum >= b.minSum && sum <= b.maxSum);
  return band ? band.rating : 1;
}

export const ATTACK_POTENTIAL_FACTOR_LABELS: Record<keyof FeasibilityMetrics, string> = {
  elapsedTime: "Elapsed time",
  specialistExpertise: "Specialist expertise",
  knowledge: "Knowledge of the item",
  windowOfOpportunity: "Window of opportunity",
  equipment: "Equipment",
};

export const ATTACK_POTENTIAL_ADAPTATION_NOTE =
  "An adaptation of ISO/SAE 21434 Annex G: its 4-level factor tables are interpolated onto oxTARA's 1–5 levels and its \"High\" feasibility band is split in two. These are not the standard's exact tables.";

/** The adaptation as data, derived from the constants the computation uses. */
export function describeAttackPotentialAdaptation() {
  return {
    note: ATTACK_POTENTIAL_ADAPTATION_NOTE,
    factors: (Object.keys(ATTACK_POTENTIAL_WEIGHTS) as (keyof FeasibilityMetrics)[]).map((metric) => ({
      metric,
      label: ATTACK_POTENTIAL_FACTOR_LABELS[metric],
      /** points for oxTARA levels 1..5 */
      points: [...ATTACK_POTENTIAL_WEIGHTS[metric]],
    })),
    bands: ATTACK_POTENTIAL_BANDS.map((b) => ({
      rating: b.rating,
      range: Number.isFinite(b.maxSum) ? `${b.minSum}–${b.maxSum}` : `≥ ${b.minSum}`,
      annexG: b.annexG,
    })),
  };
}

/** Runtime guard for values from JSON (imports, older stores, manual edits):
 * a stored `feasibilityMethod` that is not one of the supported strings is
 * data corruption, not a method — callers treat it as absent via the fallback. */
export function isFeasibilityMethod(value: unknown): value is FeasibilityMethod {
  return value === "max" || value === "average" || value === "attackPotential";
}

/**
 * The project's stored aggregation method, falling back to `fallback` when the
 * project predates the field (or carries an unrecognized value). The first
 * parameter is structural — `{ feasibilityMethod?: ... } | null | undefined` —
 * so it accepts a full `Project`, a partial read, or raw parsed JSON without
 * widening to `any`.
 */
export function feasibilityMethodOf(
  project: Pick<Project, "feasibilityMethod"> | null | undefined,
  fallback: FeasibilityMethod = LEGACY_FEASIBILITY_METHOD,
): FeasibilityMethod {
  const stored = project?.feasibilityMethod;
  return isFeasibilityMethod(stored) ? stored : fallback;
}

/**
 * `feasibilityMethodOf` as a write: returns a copy of `project` whose
 * `feasibilityMethod` is always set to the resolved value (the stored method
 * when valid, otherwise `fallback`), or the same object when nothing needs to
 * change. This is the stamping step that migrates a legacy project at the
 * storage boundaries — creation, load and persist — so the capture is
 * reproducible: the same stored-or-defaulted value is written back exactly
 * once, never recomputed from a later device default.
 */
export function withFeasibilityMethod<T extends Project>(project: T, fallback: FeasibilityMethod = LEGACY_FEASIBILITY_METHOD): T {
  const method = feasibilityMethodOf(project, fallback);
  return project.feasibilityMethod === method ? project : { ...project, feasibilityMethod: method };
}
