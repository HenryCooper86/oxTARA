// oxTARA — React context, hook, and shared types for app state store
import { createContext, useContext } from "react";
import type { AiSettings, CanvasSavedView, Control, FeasibilityMethod, Project, ProjectMeta, RiskModel } from "./types";
import type { LibraryControl } from "./control-library";
import type { DensityPreference, ThemePreference } from "./theme";
import type { CanvasCommandExecution, CanvasCommandPlan, SystemCanvasCommand } from "./tara-canvas-commands";
import type { SafetyDamagePosition, SearchHit } from "./search";
import type { TrashListing } from "./project-trash";

export type HomeReview = "treatment" | "assessment" | "initial-above" | "residual-above" | "residual-review" | "priority-scenarios" | "impact";

export type View = "dashboard" | "tara" | "architecture" | "safety" | "assurance" | "governance" | "continuousAssurance" | "library" | "reports" | "settings";

export const sectionViews = { controls: "tara", testEvidence: "continuousAssurance", safetyInterface: "safety" } as const satisfies Record<string, View>;
export type WorkspaceSection = keyof typeof sectionViews;
export type WorkspaceRoute = View | { section: WorkspaceSection; projectId: string };

// Runtime-enumerable companion to the `View` union above -- see commands.ts
// (Task 5), which iterates this to build one navigation command per
// workspace. A TypeScript union has no runtime representation, so this array
// is the only thing an exhaustiveness check (below) or a for-loop can walk.
export const VIEWS = [
  "dashboard", "tara", "architecture", "safety",
  "assurance", "governance", "continuousAssurance", "library", "reports", "settings",
] as const satisfies readonly View[];

// A new View member that is missing from VIEWS is a type error here, not a silent gap.
type AllViewsListed = Exclude<View, typeof VIEWS[number]> extends never ? true : never;
const _allViewsListed: AllViewsListed = true;
void _allViewsListed;

export type SaveState = "idle" | "saving" | "saved" | "error";
export type ToastKind = "info" | "success" | "error";
// The command palette, global search and the shortcut reference sheet --
// see OverlayHost.tsx, which is the sole renderer of whichever one of these
// is active.
export type OverlayId = "palette" | "search" | "shortcuts";

/** An optional button on a toast (e.g. "Undo"). Activating it runs `run` and dismisses the toast. */
export interface ToastAction { label: string; run: () => void }
export interface ToastOptions { action?: ToastAction }
export interface Toast { id: number; kind: ToastKind; msg: string; action?: ToastAction }

/**
 * The three record kinds that render as rows *inside* `AssetEditor` --
 * damage scenarios, threat scenarios and attack paths -- had no selection
 * concept anywhere in the app before this (Phase 4 Task 12). Controls are
 * a project-wide registry record now, not a row of an asset, so they never
 * produce one of these (see `resolveAssetRecordSelection` in store-helpers.ts).
 * `AssetRecordSelection` is the trimmed shape `AssetEditor.tsx` actually
 * needs to highlight the right row and auto-expand its parent threat: the
 * record's own `kind`+`id` (matched 1:1 against a `SearchHit`'s own `id` --
 * every one of the three kinds carries its own record id) plus `threatId`,
 * the ancestor a collapsed attack path lives under (absent for `damage`,
 * which isn't nested under a threat; present and equal to the record's own
 * `id` for `threat` itself, per `collectSearchHits`).
 */
export type AssetRecordKind = "damage" | "threat" | "attackPath";
export interface AssetRecordSelection {
  safetyOrigin?: SafetyDamagePosition;
  focusRecord?: boolean;
  focusAssessment?: boolean;
  kind: AssetRecordKind;
  id: string;
  threatId?: string;
}

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface AppCtx {
  view: View;
  setView: (v: View) => void;
  initialSection?: WorkspaceSection;
  openSection: (section: WorkspaceSection) => void;
  projects: ProjectMeta[];
  projectListStatus: "loading" | "ready" | "partial" | "unavailable";
  projectListWarnings: string[];
  projectRecoveries: string[];
  acknowledgeProjectRecoveries: () => void;
  refreshProjects: () => Promise<void>;
  storedProjectExists: (id: string) => Promise<boolean>;
  current: Project | null;
  openProject: (id: string, review?: HomeReview) => Promise<void>;
  closeProject: () => Promise<void>;
  createProject: (data: { name: string; vehicleType: string; description: string; template?: "gateway-training" }) => Promise<Project | null>;
  /** Organisation default applied to newly created analyses; null = ISO default. */
  defaultRiskModel: RiskModel | null;
  setDefaultRiskModel: (model: RiskModel | null) => void;
  /** Device-local reusable controls (title/description only). Creation convenience, not shared governance. */
  controlLibrary: LibraryControl[];
  saveControlToLibrary: (control: Pick<Control, "title" | "description">, from: string) => boolean;
  removeControlFromLibrary: (title: string) => void;
  clearControlLibrary: () => void;
  deleteProject: (id: string) => Promise<boolean>;
  listTrashedProjects: () => Promise<TrashListing>;
  restoreTrashedProject: (entryId: string) => Promise<boolean>;
  purgeTrashedProject: (entryId: string) => Promise<boolean>;
  /** Reads a stored project without opening it (dashboard export, import conflict checks). */
  loadProject: (id: string) => Promise<Project | null>;
  /** Persists a project read from a file under its own id and opens it. Replaces a same-id project. */
  importProject: (project: Project) => Promise<Project | null>;
  /** Async producers may require an originating project; mismatches create no history or save. */
  updateProject: (fn: (p: Project) => Project, label?: string, expectedProjectId?: string, ifCurrent?: (project: Project) => boolean) => void;
  /** Persists presentation-only saved views without creating analytical history. */
  updateCanvasSavedViews: (transform: (views: CanvasSavedView[]) => CanvasSavedView[]) => void;
  previewCanvasCommand: (command: SystemCanvasCommand) => CanvasCommandPlan;
  executeCanvasCommand: (command: SystemCanvasCommand, acceptedImpactKey?: string) => CanvasCommandExecution;
  // `label` is optional (defaults to updateProject's own "Edit") for every
  // pre-Task-7 call site, which still passes none -- see commands.ts's
  // add:asset/damage/threat/attack-path commands (Task 7) for the ones that
  // now do, and why: a toast naming what was undone (below) needs a label
  // more specific than "Edit" to actually say anything.
  mutateProject: (mutate: (p: Project) => void, label?: string) => void;
  /** Verifies and attaches an approval to the exact project captured by the picker. */
  importTeamApproval: (text: string, expected: Project) => Promise<void>;
  /** Commits protected governance state without adding it to reversible undo. */
  commitGovernance: (fn: (p: Project) => Project) => void;
  /** Commits protected assurance records without adding them to reversible undo.
   * When `expectedProjectId` is supplied and the current project no longer matches
   * it (an await completed after the user switched analyses), nothing is committed
   * and false is returned. */
  commitContinuousAssurance: (fn: (p: Project) => Project, expectedProjectId?: string) => boolean;
  // Returns the label of the change just undone/redone, or undefined when
  // there was nothing to undo/redo -- see createProjectMutators' undo/redo
  // for why (spec §4.2's toast).
  undo: () => string | undefined;
  redo: () => string | undefined;
  /** Identifies the entry on top of the undo stack (undefined when empty). A caller that wants
   * "undo exactly my change, or nothing" records it right after mutating and compares before undoing. */
  undoMark: () => number | undefined;
  canUndo: boolean;
  canRedo: boolean;
  saveNow: () => Promise<void>;
  saveState: SaveState;
  settings: AiSettings;
  updateSettings: (s: Partial<AiSettings>) => void;
  saveSettingsNow: () => Promise<boolean>;
  // The EFFECTIVE method of the current analysis: the open project's stored
  // `feasibilityMethod` when a project is open, the device default otherwise.
  // Every current-project consumer (dashboard, reports, treatment, …) reads
  // this, so no open-project calculation ever depends on another project's or
  // the device's method. Setting it edits the OPEN project (undoable, saved,
  // and re-rating its risks invalidates accepted narratives via the report
  // fingerprint); with nothing open it edits the device default.
  feasibilityMethod: FeasibilityMethod;
  setFeasibilityMethod: (m: FeasibilityMethod) => void;
  // The device default FUTURE projects capture at creation. Independent of
  // the effective method: changing it never re-rates existing work, and
  // changing an open project's method never rewrites the default.
  defaultFeasibilityMethod: FeasibilityMethod;
  setDefaultFeasibilityMethod: (m: FeasibilityMethod) => void;
  theme: ThemePreference;
  setTheme: (t: ThemePreference) => void;
  density: DensityPreference;
  setDensity: (d: DensityPreference) => void;
  toasts: Toast[];
  toast: (msg: string, kind?: ToastKind, options?: ToastOptions) => void;
  /** Removes a toast now. Plain toasts expire on a store timer; toasts with an action are timed by ToastHost. */
  dismissToast: (id: number) => void;
  assistantOpen: boolean;
  setAssistantOpen: (b: boolean) => void;
  overlay: OverlayId | null;
  openOverlay: (id: OverlayId) => void;
  closeOverlay: () => void;
  // Set by OverlayHost when a global-search result is chosen, alongside the
  // `setView(hit.view)` call that navigates to it -- see
  // createPendingSelectionMutators in store-helpers.ts for why this carries the whole
  // SearchHit rather than a trimmed `{kind, id}`, and TARAView.tsx/
  // Architecture.tsx/FunctionalSafety.tsx/Assurance.tsx/GoalsPanel.tsx/
  // ClaimsPanel.tsx for how each Tier-1 view reads it back out via
  // consumePendingSelection in an effect keyed on this field (never in the
  // render body -- see consumePendingSelection's own doc for why), so a hit
  // selected while already sitting on its target view still lands, not just
  // one that arrives via a fresh navigation.
  pendingSelection: SearchHit | null;
  setPendingSelection: (hit: SearchHit | null) => void;
  consumePendingSelection: () => SearchHit | null;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp outside provider");
  return v;
}
