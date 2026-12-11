import { isFeasibilityMethod } from "./feasibility-method";
import { sha256 } from "./governance";
import { isRecord, validateImportedProject } from "./project-validate";
import type { Project } from "./types";

export const REVIEW_SNAPSHOT_LIMIT = 20 * 1024 * 1024;

/** Canonical JSON with null-prototype dictionaries so an imported __proto__
 * property remains data. Reject excessive nesting before recursive validation. */
function sorted(value: unknown, depth = 0): unknown {
  if (depth > 80) throw new Error("Review snapshot is nested too deeply");
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Review snapshot numbers must be finite");
  if (Array.isArray(value)) return value.map(entry => sorted(entry, depth + 1));
  if (isRecord(value)) {
    const output: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(value).sort()) if (value[key] !== undefined) output[key] = sorted(value[key], depth + 1);
    return output;
  }
  return value;
}

export function parseReviewSnapshot(text: string) {
  if (typeof text !== "string" || new TextEncoder().encode(text).byteLength > REVIEW_SNAPSHOT_LIMIT) throw new Error("Review snapshot exceeds 20 MiB");
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || value.kind !== "oxtara-team-review" || value.version !== 1 || Object.keys(value).some(key => !["kind", "version", "project"].includes(key)) || !isRecord(value.project) || !Array.isArray(value.project.items)) throw new Error("Not a supported team review snapshot");
  const canonical = JSON.stringify(sorted(value));
  if (new TextEncoder().encode(canonical).byteLength > REVIEW_SNAPSHOT_LIMIT) throw new Error("Canonical review snapshot exceeds 20 MiB");
  if ("governance" in value.project || "updatedAt" in value.project || "teamApprovals" in value.project) throw new Error("Review snapshots must exclude local governance, save timestamps and approval receipts");
  const problem = validateImportedProject(value.project);
  if (problem) throw new Error(problem);
  if (!isFeasibilityMethod(value.project.feasibilityMethod)) throw new Error("The review snapshot must state its feasibility method");
  return { text: canonical, digest: sha256(canonical), projectId: value.project.id as string, name: value.project.name as string, project: value.project as unknown as Project };
}

export function createReviewSnapshot(project: Project) {
  const copy = { ...project } as Record<string, unknown>;
  delete copy.governance;
  delete copy.updatedAt;
  delete copy.teamApprovals;
  return parseReviewSnapshot(JSON.stringify({ kind: "oxtara-team-review", version: 1, project: copy }));
}
