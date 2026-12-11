// oxTARA — project file exchange, pure half: what an exported file looks like and how
// to read one back. No DOM, no Tauri; the dialogs live in file-exchange.ts.
import { reportExport, reportStudioState } from "./reporting";
import { slugify } from "./download";
import { displayValue, isRecord, validateImportedProject, type ProjectValidationPurpose } from "./project-validate";
import { isFeasibilityMethod } from "./feasibility-method";
import type { FeasibilityMethod, Project } from "./types";

export type ProjectFileShape = "package" | "storage" | "project";
/** Where an imported project's feasibility method came from: stated on the project record,
 *  restored from the package header of a legacy export, or absent (a bare legacy file the
 *  storage boundary stamps with this device's default — see importProjectFlow's toast). */
export type FeasibilityMethodSource = "project" | "package" | "none";
export type ParsedProjectFile =
  | { ok: true; project: Project; shape: ProjectFileShape; methodSource: FeasibilityMethodSource }
  | { ok: false; error: string };

const NOT_A_PROJECT = "The file does not contain an oxTARA project.";

function hasItems(value: unknown): value is Record<string, unknown> & { items: unknown[] } {
  return isRecord(value) && Array.isArray(value.items);
}

/** Finds the project inside any of the three shapes oxTARA writes. */
function locate(root: unknown): { candidate: Record<string, unknown>; shape: ProjectFileShape } | null {
  if (!isRecord(root)) return null;
  if (hasItems(root.project)) return { candidate: root.project, shape: "package" };
  if (hasItems(root.data)) return { candidate: root.data, shape: "storage" };
  if (hasItems(root)) return { candidate: root, shape: "project" };
  return null;
}

/**
 * Resolves the feasibility method a file carries. The Report Studio package has always
 * stated the exporter's method in its header (`meta.feasibilityMethod`), while the
 * project record itself only began storing one when methods became per-project. A legacy
 * package's header is the only record of how its risks were judged, so it is restored
 * onto the project rather than silently re-judged with the importing device's default.
 * A header that disagrees with an explicit project method, or an unsupported value in
 * either place, is rejected: guessing would change every risk in the analysis.
 */
function resolveFeasibilityMethod(
  candidate: Record<string, unknown>,
  root: Record<string, unknown>,
  shape: ProjectFileShape,
): { methodSource: FeasibilityMethodSource } | { error: string } {
  const meta = shape === "package" && isRecord(root.meta) ? root.meta.feasibilityMethod : undefined;
  const stated = candidate.feasibilityMethod;
  if (meta !== undefined && !isFeasibilityMethod(meta)) {
    return { error: `The export header's feasibility method ${displayValue(meta)} is not supported; use "max", "average", or "attackPotential".` };
  }
  if (meta !== undefined && stated !== undefined && meta !== stated) {
    return { error: `The export header's feasibility method ${displayValue(meta)} conflicts with the project's ${displayValue(stated)}.` };
  }
  if (stated !== undefined) return { methodSource: "project" };
  if (meta !== undefined) {
    candidate.feasibilityMethod = meta;
    return { methodSource: "package" };
  }
  return { methodSource: "none" };
}

export function parseProjectFile(text: string, purpose: ProjectValidationPurpose = "review"): ParsedProjectFile {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  const located = locate(root);
  if (!located) return { ok: false, error: NOT_A_PROJECT };
  // Core records are checked deeply (project-validate.ts) before a caller can hand this
  // project to the store, so a malformed core record can neither replace an existing
  // project nor reach a later screen. Protected subsystems keep their own boundaries.
  const structural = validateImportedProject(located.candidate, purpose);
  if (structural) return { ok: false, error: structural };
  const method = resolveFeasibilityMethod(located.candidate, root as Record<string, unknown>, located.shape);
  if ("error" in method) return { ok: false, error: method.error };
  return { ok: true, project: located.candidate as unknown as Project, shape: located.shape, methodSource: method.methodSource };
}

/** The full Report Studio package, pretty-printed — the one JSON every export writes. */
export function projectPackage(project: Project, method: FeasibilityMethod): string {
  return JSON.stringify(reportExport(project, method), null, 2);
}

export function projectPackageFilename(project: Project): string {
  return `${slugify(project.name)}-TARA-R${reportStudioState(project).revision}.json`;
}
