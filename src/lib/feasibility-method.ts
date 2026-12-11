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
 * Maps total Attack Potential effort score to oxTARA's 1..5 feasibility rating
 * using Annex G Table G.7 cutoffs:
 *   0..9   -> 5 (Very High feasibility)
 *   10..13 -> 4 (High feasibility)
 *   14..19 -> 3 (Medium feasibility)
 *   20..24 -> 2 (Low feasibility)
 *   >= 25  -> 1 (Very Low feasibility)
 */
export function attackPotentialFeasibility(metrics: FeasibilityMetrics): number {
  const sum = attackPotentialSum(metrics);
  if (sum <= 9) return 5;
  if (sum <= 13) return 4;
  if (sum <= 19) return 3;
  if (sum <= 24) return 2;
  return 1;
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
  fallback: FeasibilityMethod = "average",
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
export function withFeasibilityMethod<T extends Project>(project: T, fallback: FeasibilityMethod = "average"): T {
  const method = feasibilityMethodOf(project, fallback);
  return project.feasibilityMethod === method ? project : { ...project, feasibilityMethod: method };
}
