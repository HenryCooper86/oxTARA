// oxTARA — project import/export flows over AppContext. Dialogs are injectable so the
// decisions (shape check, id conflict, confirm, toast wording) are unit-tested without a DOM.
import { parseProjectFile, projectPackage, projectPackageFilename } from "./project-file";
import { pickTextFile, saveTextFile } from "./file-exchange";
import type { AppContext } from "./commands";
import type { Project } from "./types";

export type ImportOutcome = "imported" | "replaced" | "cancelled" | "invalid" | "failed";

interface ImportDeps {
  pick?: typeof pickTextFile;
  confirm?: (message: string) => boolean;
}

interface ExportDeps {
  save?: typeof saveTextFile;
}

const defaultConfirm = (message: string) => (typeof window === "undefined" ? false : window.confirm(message));

export async function importProjectFlow(app: AppContext, deps: ImportDeps = {}): Promise<ImportOutcome> {
  const pick = deps.pick ?? pickTextFile;
  const confirm = deps.confirm ?? defaultConfirm;
  const picked = await pick("oxTARA project", ["json"]);
  if (!picked) return "cancelled";
  const parsed = parseProjectFile(picked.text);
  if (!parsed.ok) {
    app.toast(parsed.error, "error");
    return "invalid";
  }
  const existing = app.projects.find((meta) => meta.id === parsed.project.id);
  if (existing && !confirm(`Replace the existing project "${existing.name}"? Its current contents will be overwritten.`)) {
    app.toast("Import cancelled", "info");
    return "cancelled";
  }
  let stored: Project | null;
  try {
    stored = await app.importProject(parsed.project);
  } catch (error) {
    // ensureProtectedProjectState (called inside app.importProject) throws on content the
    // parser's shape check admits but a deeper migration can't handle -- an unknown
    // continuousAssurance.schemaVersion, or a null slipped into damageScenarios. Both
    // callers fire this with `void importProjectFlow(app)`, so an uncaught rejection here
    // would surface as nothing but an unhandled-rejection warning, not a toast.
    app.toast(`Import failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    return "failed";
  }
  if (!stored) return "failed"; // persistProject already toasted the storage error
  app.toast(existing ? "Project replaced" : "Project imported", "success");
  return existing ? "replaced" : "imported";
}

export async function exportProjectFlow(app: AppContext, project: Project, deps: ExportDeps = {}): Promise<boolean> {
  const save = deps.save ?? saveTextFile;
  try {
    const written = await save(projectPackageFilename(project), projectPackage(project, app.feasibilityMethod), "json", "JSON");
    if (written) app.toast("Project package exported", "success");
    return written;
  } catch (error) {
    app.toast(`Export failed: ${String(error)}`, "error");
    return false;
  }
}

export async function exportProjectByIdFlow(app: AppContext, id: string, deps: ExportDeps = {}): Promise<boolean> {
  const project = await app.loadProject(id);
  if (!project) {
    app.toast("Project could not be read for export", "error");
    return false;
  }
  return exportProjectFlow(app, project, deps);
}
