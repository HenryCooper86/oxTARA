// oxTARA — per-project feasibility aggregation method
//
// How the five ISO/SAE 21434 attack-feasibility metrics collapse into one 1–5
// value ("max" or "average") is a property of the ANALYSIS, not of the device
// it happens to be open on: every risk rating, readiness score and report
// fingerprint downstream of `attackFeasibility` is a function of it, so two
// engineers exchanging a project file must get identical numbers even when
// their devices default to different methods. `Project.feasibilityMethod`
// stores the choice; the device-wide default in the store only decides what
// NEW projects capture and what unstamped legacy projects resolve to.
import type { FeasibilityMethod, Project } from "./types";

/** The closed set of supported methods, in UI order. Single source of truth
 * for import validation and any future method list — do not widen without
 * deciding what previously-exported projects mean. */
export const FEASIBILITY_METHODS: readonly FeasibilityMethod[] = ["max", "average"];

/** Runtime guard for values from JSON (imports, older stores, manual edits):
 * a stored `feasibilityMethod` that is not one of the supported strings is
 * data corruption, not a method — callers treat it as absent via the fallback. */
export function isFeasibilityMethod(value: unknown): value is FeasibilityMethod {
  return value === "max" || value === "average";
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
