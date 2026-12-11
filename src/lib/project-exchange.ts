// oxTARA — project import/export flows over AppContext. Dialogs are injectable so the
// decisions (shape check, id conflict, confirm, toast wording) are unit-tested without a DOM.
import { parseProjectFile, projectPackage, projectPackageFilename } from "./project-file";
import { pickTextFile, saveTextFile } from "./file-exchange";
// store.tsx never imports this module (commands.ts is project-exchange's only runtime
// importer), so reaching back for the shared bounded-error formatter opens no cycle.
import { persistenceErrorMessage } from "./store-helpers";
import { safetyDamageTrace } from "./safety";
import type { AppContext } from "./commands";
import type { Project } from "./types";
import { confirmAction } from "./confirm";

export type ImportOutcome = "imported" | "replaced" | "cancelled" | "invalid" | "failed";

interface ImportDeps {
  pick?: typeof pickTextFile;
  confirm?: (message: string) => boolean | Promise<boolean>;
}

interface ExportDeps {
  save?: typeof saveTextFile;
}

// The in-app dialog (ConfirmHost), not window.confirm; it declines when no host is mounted.
const defaultConfirm = (message: string) => confirmAction({
  title: "Replace project?",
  message,
  confirmLabel: "Replace project",
});

export async function importProjectFlow(app: AppContext, deps: ImportDeps = {}): Promise<ImportOutcome> {
  const pick = deps.pick ?? pickTextFile;
  const confirm = deps.confirm ?? defaultConfirm;
  const picked = await pick("oxTARA project", ["json"]);
  if (!picked) return "cancelled";
  const parsed = parseProjectFile(picked.text, "working-copy");
  if (!parsed.ok) {
    app.toast(parsed.error, "error");
    return "invalid";
  }
  const existing = app.projects.find((meta) => meta.id === parsed.project.id);
  let replacing: boolean;
  try {
    replacing = !!existing || await app.storedProjectExists(parsed.project.id);
  } catch (error) {
    app.toast(persistenceErrorMessage("Could not check the import destination", error), "error");
    return "failed";
  }
  const destination = existing ? `the existing project "${existing.name}"` : `the stored project with ID "${parsed.project.id}"`;
  const { invalidLinkCount } = safetyDamageTrace(parsed.project);
  const repairNote = invalidLinkCount
    ? `Functional safety has ${invalidLinkCount} missing damage link${invalidLinkCount === 1 ? "" : "s"}. Open Event reference integrity to review.`
    : "";
  if (replacing && !await confirm(`Replace ${destination}? Its current contents will be overwritten.${repairNote ? "\n\n" + repairNote : ""}`)) {
    app.toast("Import cancelled", "info");
    return "cancelled";
  }
  let stored: Project | null;
  try {
    stored = await app.importProject(parsed.project);
  } catch (error) {
    // ensureProtectedProjectState (called inside app.importProject) throws on content the
    // deep structural check admits but a storage-boundary migration can't handle -- e.g.
    // an unknown continuousAssurance.schemaVersion. (Malformed core records never get
    // this far: parseProjectFile rejects them before anything is persisted.) Both
    // callers fire this with `void importProjectFlow(app)`, so an uncaught rejection here
    // would surface as nothing but an unhandled-rejection warning, not a toast.
    app.toast(persistenceErrorMessage("Project import failed", error), "error");
    return "failed";
  }
  if (!stored) return "failed"; // persistProject already toasted the storage error
  app.toast(replacing ? "Project replaced" : "Project imported", "success");
  if (repairNote) app.toast(repairNote, "info");
  if (parsed.methodSource === "none") {
    // A bare legacy file never stated how its feasibility was judged. The storage
    // boundary stamps this device's default method onto it as it persists
    // (withFeasibilityMethod), which keeps future exchanges stable — but the capture
    // must not be silent, or the import would change judgments without a trace.
    app.toast("The file stated no feasibility method; this device's default was recorded on the project", "info");
  }
  return replacing ? "replaced" : "imported";
}

export async function exportProjectFlow(app: AppContext, project: Project, deps: ExportDeps = {}): Promise<boolean> {
  const save = deps.save ?? saveTextFile;
  try {
    const written = await save(projectPackageFilename(project), projectPackage(project, app.feasibilityMethod), "json", "JSON");
    if (written) app.toast("Project package exported", "success");
    return written;
  } catch (error) {
    app.toast(persistenceErrorMessage("Project export failed", error), "error");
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
