// oxTARA — project file exchange, pure half: what an exported file looks like and how
// to read one back. No DOM, no Tauri; the dialogs live in file-exchange.ts.
import { reportExport, reportStudioState } from "./reporting";
import { slugify } from "./download";
import type { FeasibilityMethod, Project } from "./types";

export type ProjectFileShape = "package" | "storage" | "project";
export type ParsedProjectFile =
  | { ok: true; project: Project; shape: ProjectFileShape }
  | { ok: false; error: string };

const NOT_A_PROJECT = "The file does not contain an oxTARA project.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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

/** The same minimum the Rust storage layer enforces, plus what the editors need not to crash. */
function validate(candidate: Record<string, unknown>): string | null {
  if (typeof candidate.id !== "string" || candidate.id.trim() === "") return "The project is missing a valid id.";
  if (typeof candidate.name !== "string") return "The project is missing a name.";
  const items = candidate.items as unknown[];
  for (const [index, item] of items.entries()) {
    if (!isRecord(item) || typeof item.id !== "string") return `Item ${index + 1} is not a record.`;
    if (!Array.isArray(item.assets)) return `Item ${item.id} has no assets list.`;
    for (const [assetIndex, asset] of item.assets.entries()) {
      if (!isRecord(asset) || typeof asset.id !== "string") return `Asset ${assetIndex + 1} of item ${item.id} is not a record.`;
      if (!Array.isArray(asset.damageScenarios)) return `Asset ${asset.id} has no damage scenarios list.`;
      if (!Array.isArray(asset.threatScenarios)) return `Asset ${asset.id} has no threat scenarios list.`;
    }
  }
  return null;
}

export function parseProjectFile(text: string): ParsedProjectFile {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  const located = locate(root);
  if (!located) return { ok: false, error: NOT_A_PROJECT };
  const error = validate(located.candidate);
  if (error) return { ok: false, error };
  return { ok: true, project: located.candidate as unknown as Project, shape: located.shape };
}

/** The full Report Studio package, pretty-printed — the one JSON every export writes. */
export function projectPackage(project: Project, method: FeasibilityMethod): string {
  return JSON.stringify(reportExport(project, method), null, 2);
}

export function projectPackageFilename(project: Project): string {
  return `${slugify(project.name)}-TARA-R${reportStudioState(project).revision}.json`;
}
