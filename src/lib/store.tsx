import { commitTeamApproval } from "./team-approval-commit";
// oxTARA — app state store with Tauri persistence (web fallback for plain vite dev)
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createProjectSaveCoordinator, installProjectSaveLifecycle } from "./project-autosave";
import type { AiSettings, CanvasSavedView, FeasibilityMethod, Project, RiskModel, ProjectMeta } from "./types";
import type { Control } from "./types";
import { LS_CONTROL_LIBRARY, dedupeLibraryControls, libraryControlFromControl, removeLibraryControl, sanitizeLibraryControl, upsertLibraryControl, type LibraryControl } from "./control-library";
import { incompleteDamageScenarios, newProject, projectMeta } from "./engine";
import { buildRiskRegister, filterRiskRegister } from "./risk-register";
import { feasibilityMethodOf, isFeasibilityMethod, withFeasibilityMethod } from "./feasibility-method";
import { validateImportedProject } from "./project-validate";
import { createHistory, type History } from "./history";
import { DEFAULT_AI_SETTINGS, normalizeAiSettings, settingsWithoutPersistedSecrets } from "./providers";
import { applyAppearance, readCachedAppearance, DEFAULT_DENSITY, DEFAULT_THEME, type DensityPreference, type ThemePreference } from "./theme";
import { assertGovernanceTransition, canonicalJson, ensureProjectGovernance } from "./governance";
import { applyDefaultRiskModel, validateRiskModel } from "./risk-model";
import {
  assertContinuousAssuranceTransition,
  continuousAssuranceStateOf,
  ensureProjectContinuousAssurance,
  verifyContinuousAssuranceHistory,
  type ContinuousAssuranceVerification,
} from "./continuous-assurance";
import { runAssuranceMonitor } from "./continuous-operations";
import { governanceMemberCan } from "./governance";
import { dueAssuranceMonitors } from "./monitor-scheduler";
import { RECORD_REF_PREFIXES, withRecordRefs } from "./record-refs";
import { ensureProjectControls, resolvePendingControls } from "./controls";
import {
  executeSystemCanvasCommand,
  prepareSystemCanvasCommand,
  type CanvasCommandExecution,
  type CanvasCommandPlan,
  type SystemCanvasCommand,
} from "./tara-canvas-commands";
import { ensureCanvasWorkspace, sanitizeCanvasSavedViews } from "./tara-canvas-workspace";
import { damageSearchHit, type SafetyDamagePosition, type SearchHit } from "./search";
import { populateGatewayTraining } from "./training-example";
import { createBrowserTrash, type TrashListing } from "./project-trash";
import { uid } from "./uid";

export type HomeReview = "treatment" | "assessment" | "initial-above" | "residual-above" | "residual-review" | "priority-scenarios" | "impact";

export type View = "dashboard" | "tara" | "architecture" | "safety" | "assurance" | "governance" | "continuousAssurance" | "library" | "reports" | "settings";

const sectionViews = { controls: "tara", testEvidence: "continuousAssurance", safetyInterface: "safety" } as const satisfies Record<string, View>;
type WorkspaceSection = keyof typeof sectionViews;
type WorkspaceRoute = View | { section: WorkspaceSection; projectId: string };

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

export interface Toast { id: number; kind: ToastKind; msg: string }

interface StoredLoadResult<T> {
  data: T;
  recovered: boolean;
  warning?: string;
}

interface StoredProjectList {
  projects: Project[];
  warnings: string[];
}

/** Convert the different shapes Tauri rejections can take into one useful,
 * bounded message for the save indicator, toast live region, and tests. */
export function persistenceErrorMessage(action: string, error: unknown): string {
  let detail = "Unknown storage error";
  if (error instanceof Error && error.message.trim()) detail = error.message.trim();
  else if (typeof error === "string" && error.trim()) detail = error.trim();
  else if (error && typeof error === "object") {
    try { detail = JSON.stringify(error); } catch { /* keep the safe fallback */ }
  }
  if (detail.length > 320) detail = `${detail.slice(0, 317)}…`;
  return `${action}: ${detail}`;
}

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Additive storage-boundary migration for every protected subsystem, plus display references. */
export function ensureProtectedProjectState(project: Project): Project {
  // Order matters, inside out: registry (`ensureProjectControls` folds every per-threat
  // mitigation record — legacy strings and record shapes alike — into a project-wide
  // control, remapping evidence and references as it goes) -> staged titles
  // (`resolvePendingControls` turns a producer's staged titles, on a project that skipped
  // this boundary until now, into registry links) -> references (`withRecordRefs` needs
  // every record — including every registry control — to exist first, or it has nothing
  // stable to number).
  return withRecordRefs(resolvePendingControls(ensureProjectControls(ensureProjectContinuousAssurance(ensureProjectGovernance(project)))));
}

/**
 * The load-boundary companion to the import boundary's chain refusal: a stored
 * project whose CURRENT-schema continuous-assurance history fails verification
 * still opens — the read path is unchanged, and the first protected mutation
 * already throws — but nothing corrupt may be invisible, so this returns one
 * bounded sentence naming the reason (notifyStorageWarning de-duplicates it),
 * or undefined when the history verifies or the project predates the subsystem.
 * Version-1 files never get here unverified: the v1→v2 migration inside
 * ensureProtectedProjectState verifies their chain and throws on a broken one.
 */
export function continuousAssuranceLoadWarning(project: Project): string | undefined {
  if (!project.continuousAssurance) return undefined;
  let verification: ContinuousAssuranceVerification;
  try {
    verification = verifyContinuousAssuranceHistory(project.continuousAssurance);
  } catch {
    return `Continuous-assurance history in "${project.name}" needs review: it is malformed and cannot be verified.`;
  }
  if (verification.valid) return undefined;
  const reason = verification.reason ?? "verification failed";
  // The project name is part of the sentence on purpose: notifyStorageWarning
  // de-duplicates by exact text, so without it the SAME defect in a DIFFERENT
  // analysis would be silently suppressed as "already shown".
  return `Continuous-assurance history in "${project.name}" needs review: ${reason.charAt(0).toLowerCase() + reason.slice(1)}`;
}

const LS_PROJECTS = "tara-agent.projects.v1";
const LS_SETTINGS = "tara-agent.settings.v1";
const LS_METHOD = "tara-agent.method.v1";
// One-time freeze of the device default as it stood when the per-project
// feasibility field shipped — see capturedLegacyMethod.
const LS_METHOD_CAPTURE = "tara-agent.method-capture.v1";
const LS_DEFAULT_RISK_MODEL = "tara-agent.default-risk-model.v1";

function lsLoad<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function lsSave(key: string, v: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

/**
 * The migration freeze for local projects that predate the per-project
 * feasibility method. Those projects carry no `feasibilityMethod`, so until
 * they are opened (and stamped) they must be metered under the device default
 * they were last rated under — which, once this build ships, is a HISTORICAL
 * value: the Settings default now means "what new analyses capture" and may
 * be toggled at any time, and an unopened legacy project re-rating because a
 * future-project knob moved is exactly the reliability gap this closes.
 *
 * So the first run of this build captures LS_METHOD's current value (the
 * pre-upgrade choice, "average" when none was stored) under
 * LS_METHOD_CAPTURE and never rewrites it; every later call — including in
 * later sessions, and after any number of default toggles — returns that
 * frozen capture. `read`/`write` are injected so tests can drive storage
 * without a DOM; production passes lsLoad/lsSave shims.
 */
export function capturedLegacyMethod(
  read: (key: string) => unknown,
  write: (key: string, value: FeasibilityMethod) => void,
): FeasibilityMethod {
  const captured = read(LS_METHOD_CAPTURE);
  if (isFeasibilityMethod(captured)) return captured;
  const priorDefault = read(LS_METHOD);
  const value = isFeasibilityMethod(priorDefault) ? priorDefault : "average";
  write(LS_METHOD_CAPTURE, value);
  return value;
}

/** Reading the list must distinguish a new workspace from an unreadable one.
 * Writes use the same check so a broken container is never replaced by an empty list. */
function lsLoadProjects(): Project[] {
  const raw = localStorage.getItem(LS_PROJECTS);
  if (raw === null) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("Stored projects contain invalid JSON. Existing data was preserved; recover it before saving."); }
  if (!Array.isArray(parsed)) throw new Error("Stored projects are not a project list. Existing data was preserved; recover it before saving.");
  return parsed as Project[];
}

function loadBrowserSettings(): AiSettings {
  const loaded = normalizeAiSettings(lsLoad<unknown>(LS_SETTINGS, DEFAULT_AI_SETTINGS));
  const sanitized = settingsWithoutPersistedSecrets(loaded);
  // Upgrade old browser-preview settings immediately so a legacy plaintext key
  // is not left behind merely because the user never visits Settings again.
  lsSave(LS_SETTINGS, sanitized);
  return sanitized;
}

interface AppCtx {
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
  toast: (msg: string, kind?: ToastKind) => void;
  assistantOpen: boolean;
  setAssistantOpen: (b: boolean) => void;
  overlay: OverlayId | null;
  openOverlay: (id: OverlayId) => void;
  closeOverlay: () => void;
  // Set by OverlayHost when a global-search result is chosen, alongside the
  // `setView(hit.view)` call that navigates to it -- see
  // createPendingSelectionMutators below for why this carries the whole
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

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside provider");
  return v;
}

/**
 * The memory-vs-disk split setTheme/setDensity rely on. `persisted` is the last
 * settings snapshot actually written to disk; `memory` is the live in-memory
 * settings, which may hold staged (unsaved) edits from updateSettings. Appearance
 * changes must merge onto *both* independently: the returned `disk` object carries
 * forward only what's already persisted plus the appearance change (so a staged
 * edit is never flushed early), while `memory` carries forward the full live state
 * (so the staged edit isn't lost) plus the same appearance change.
 *
 * Exported standalone (not inlined in setTheme/setDensity) so this separation is
 * directly unit-testable without mounting AppProvider — see store.test.ts.
 */
export function mergeAppearance<K extends "theme" | "density">(
  persisted: AiSettings,
  memory: AiSettings,
  key: K,
  value: AiSettings[K],
): { memory: AiSettings; disk: AiSettings } {
  return {
    memory: { ...memory, [key]: value },
    disk: { ...persisted, [key]: value },
  };
}

export function createCanvasCommandDispatcher(ports: {
  currentRef: { current: Project | null };
  updateProject: (fn: (project: Project) => Project, label?: string) => void;
}) {
  return {
    preview(command: SystemCanvasCommand): CanvasCommandPlan {
      const project = ports.currentRef.current;
      return project
        ? prepareSystemCanvasCommand(project, command)
        : { status: "rejected", command, affectedRefs: [], warnings: [], reason: "No project is open." };
    },
    execute(command: SystemCanvasCommand, acceptedImpactKey?: string): CanvasCommandExecution {
      const project = ports.currentRef.current;
      if (!project) {
        return { status: "rejected", command, affectedRefs: [], warnings: [], reason: "No project is open." };
      }
      const result = executeSystemCanvasCommand(project, command, acceptedImpactKey);
      if (result.status === "applied") ports.updateProject(() => result.project, result.label);
      return result;
    },
  };
}

/**
 * The core of updateProject/undo/redo, factored out for the same reason as
 * mergeAppearance above: it's directly unit-testable without mounting
 * AppProvider. That matters more here than it did for mergeAppearance --
 * this project's tests run under vitest's "node" environment (see
 * vitest.config.ts) with no jsdom/happy-dom dependency, so there is no DOM
 * to mount a real React tree against at all.
 *
 * `ports` is exactly what these functions close over in AppProvider: refs
 * for the live project, its history, and the redo buffer (see below);
 * `applyCurrent` (AppProvider's single, eagerly-ref-syncing way to assign
 * `current` -- see its own definition); a callback that (re)schedules the
 * debounced autosave; and a callback that refreshes the canUndo/canRedo
 * state React re-renders on. A test can substitute plain objects and
 * functions for all of these.
 *
 * Every one of these functions -- updateProject included -- reads
 * currentRef.current and writes through applyCurrent, never a functional
 * setCurrent((prev) => ...) updater. That wasn't always true: updateProject
 * originally read currentRef.current for the history snapshot but wrote
 * back via setCurrent's functional-updater form, on the theory that React
 * supplies the true queued prevState there regardless of ref timing. That
 * was correct in isolation but wrong as an invariant: it meant
 * currentRef.current could still lag one call behind `current` itself, and
 * two updateProject calls in the same tick (no render in between -- exactly
 * what two mutateProject calls in a row from the same handler do) would
 * both read the *same* stale prev and both push the *same* "before"
 * snapshot into history, even though the live project ends up correct
 * (React's queued updaters still thread prevState through properly). The
 * result: history holds two entries for two different edits, both holding
 * the state from *before the first one* -- undo lands on it twice and the
 * intermediate state is unreachable. It was invisible in practice only
 * because every real call site used the same default label, so the two
 * pushes -- same label, same millisecond -- coalesced into one entry, which
 * happened to hold the right thing by accident. See store.test.ts's "two
 * mutateProject calls in one tick, with distinct labels" test, which
 * reproduces exactly this against distinct labels (which don't coalesce).
 *
 * Now that every direct assignment to `current` -- including this one --
 * goes through applyCurrent, currentRef.current is authoritative the
 * instant any of these functions returns, not just eventually at the next
 * render: reading it and computing from it here is not a race, it is
 * simply correct, and two same-tick updateProject calls correctly thread
 * through each other via the ref exactly the way React's functional
 * updater form used to promise (see applyCurrent's own comment for why
 * dropping that form here loses nothing).
 *
 * Why there's a `redoBufferRef` alongside `historyRef`: history.push only
 * ever records the snapshot from *before* a change (see updateProject
 * below), never what the change produced -- current's post-change value is
 * never written into `History` at all, by design (that's what keeps
 * history.ts's coalescing pure and simple). So when undo() replaces current
 * with an entry popped off history's undo stack, the value it's replacing
 * (current's live value) would be lost forever unless something keeps it.
 * historyRef's own redoStack can't be that something: History.push always
 * clears it, and store.tsx has no way to place a value onto it directly (the
 * only way onto a History stack is push(), which targets the *undo* side).
 * redoBufferRef is a small parallel stack, pushed and popped in lockstep
 * with historyRef's redo side (both empty at the same times, both gain one
 * entry per undo(), both lose one per redo() or a new updateProject), that
 * holds exactly the live values undo() has displaced -- so redo() can
 * restore the value a change actually produced, not the value that was
 * there before it. historyRef.current.redo() is still called on every
 * redo() (see below) purely to keep its own undo/redo bookkeeping -- and so
 * canUndo/canRedo -- correct across further undo/redo cycles; its returned
 * snapshot is intentionally unused for the restore itself.
 */
export interface ProjectMutationPorts {
  currentRef: { current: Project | null };
  historyRef: { current: History };
  redoBufferRef: { current: Project[] };
  // The *only* sanctioned way to assign `current`: it must also write
  // currentRef.current in the same call, so the ref is never behind React's
  // queued state -- not even for one microtask. A convention of "remember
  // to also assign the ref" at each call site is exactly the kind of thing
  // that rots when a future call site is added; routing every assignment
  // through one function makes it structurally impossible to forget
  // instead. See AppProvider's `applyCurrent` for the implementation, and
  // store.test.ts's source-level guard, which asserts no other direct
  // setCurrent(...) call for the current project exists in store.tsx.
  //
  // That guard remains necessary -- it is not superseded by types. Inside
  // *this* module, ProjectMutationPorts not exposing a raw setCurrent does
  // mean updateProject/undo/redo structurally cannot reach one; that half
  // is now a type guarantee. But the Critical this whole file exists to
  // fix originated in AppProvider, not here, and AppProvider still holds
  // the real setCurrent closure from useState (applyCurrent needs it) in
  // scope across its whole ~300-line body. Nothing in the type system
  // stops a future call site there -- a project-import path, a
  // revert-to-revision, anything -- from calling it directly instead of
  // going through applyCurrent. The source-level guard is what catches
  // that half; do not remove it as redundant with this one.
  applyCurrent: (next: Project | null) => void;
  scheduleSave: (next: Project) => void;
  syncHistoryFlags: () => void;
  isLocked?: (id: string) => boolean;
}

const DEFAULT_EDIT_LABEL = "Edit";

function analysisSnapshot(project: Project): Project {
  const snapshot = structuredClone(project);
  delete snapshot.teamApprovals;
  delete snapshot.governance;
  delete snapshot.continuousAssurance;
  if (snapshot.canvasWorkspace) snapshot.canvasWorkspace.savedViews = [];
  return snapshot;
}

function preserveSavedViews(restored: Project, current: Project | null): Project {
  const views = structuredClone(current?.canvasWorkspace?.savedViews ?? []);
  if (views.length > 0 || restored.canvasWorkspace) ensureCanvasWorkspace(restored).savedViews = views;
  return restored;
}

// Reference counters (recordRefs.next) are protected state, the same way
// governance and continuous assurance are: undo/redo restores an older
// snapshot whose counters may be behind, but a sealed baseline or export
// taken *after* that snapshot can already cite a reference minted from
// `current`'s counters. Rolling counters back on undo would let the next
// create reuse that same reference. The byId map still comes from the
// snapshot -- the record really is gone, so its mapping drops, same as any
// other undone edit -- but `next` takes the per-prefix max of the two
// maps, so a retired number is never reused even after an undo.
function restoredRecordRefs(
  snapshot: Project["recordRefs"], current: Project["recordRefs"] | undefined,
): Project["recordRefs"] | undefined {
  if (!snapshot || !current) return snapshot ?? current;
  const next = { ...snapshot.next };
  for (const prefix of RECORD_REF_PREFIXES) next[prefix] = Math.max(snapshot.next[prefix] ?? 0, current.next[prefix] ?? 0);
  return { ...snapshot, next };
}

function restoreWithProtectedState(snapshot: Project, current: Project | null): Project {
  const restored = !current ? snapshot : {
    ...snapshot,
    teamApprovals: current.teamApprovals,
    governance: current.governance ?? snapshot.governance,
    continuousAssurance: current.continuousAssurance ?? snapshot.continuousAssurance,
    recordRefs: restoredRecordRefs(snapshot.recordRefs, current.recordRefs),
  };
  return preserveSavedViews(restored, current);
}

export function createProjectMutators(ports: ProjectMutationPorts) {
  function updateProject(fn: (p: Project) => Project, label: string = DEFAULT_EDIT_LABEL, expectedProjectId?: string, ifCurrent?: (project: Project) => boolean): void {
    const prev = ports.currentRef.current;
    if (!prev || ports.isLocked?.(prev.id) || (expectedProjectId !== undefined && prev.id !== expectedProjectId)) return;
    if (ifCurrent && !ifCurrent(prev)) return;
    // Snapshot *before* the change -- see the ProjectMutationPorts comment
    // above for why reading currentRef.current here is safe now.
    //
    // The clone is passed as a thunk, not evaluated here: history.push
    // returns early on a coalescing push (same label, inside its 500ms
    // window), which is the *normal* case while typing -- one push per
    // character -- and an eagerly-evaluated argument would deep-clone the
    // whole project for every one of them only for push to discard it.
    // That was the second full clone per keystroke, on top of the one
    // mutateProjectVia has to make to produce `next`: +0.5ms per character
    // on a 181KiB project, +4.7ms at 1.9MiB (12 items x 8 assets x 10
    // threats) and +20.8ms at 7.5MiB (25 x 10 x 12) -- a visible typing
    // stall at OEM scale, spent on a value nothing ever reads. history.push
    // invokes this synchronously before it returns (never later), so the
    // snapshot is still taken strictly before `fn(prev)` mutates anything.
    ports.historyRef.current.push(() => analysisSnapshot(prev), label, Date.now());
    // Any new change invalidates redo, same as history.push does to its own
    // redoStack -- keep the two in lockstep.
    ports.redoBufferRef.current = [];
    ports.syncHistoryFlags();
    // Every analytical edit lands here, so this is where a record created anywhere —
    // editor modal, catalog template, AI insertion, canvas command — gets its reference.
    // `resolvePendingControls` runs first: a producer that pushed a threat with staged
    // control titles is resolved into registry links on this very edit, before references
    // are assigned, so `withRecordRefs` sees the registry control it needs to number.
    // Same object back when nothing new exists, so the cost is one walk of the tree.
    const next = withRecordRefs(resolvePendingControls(fn(prev)));
    // Governance and continuous assurance have append-only commit paths. An
    // ordinary analytical edit may carry clones through `fn`, but it can
    // never replace either protected subsystem.
    next.teamApprovals = prev.teamApprovals;
    if (prev.governance) next.governance = prev.governance;
    if (prev.continuousAssurance) next.continuousAssurance = prev.continuousAssurance;
    next.updatedAt = new Date().toISOString();
    ports.applyCurrent(next);
    ports.scheduleSave(next);
  }

  // undo/redo restore by calling setCurrent directly, bypassing
  // updateProject entirely, so the restore is never itself pushed as a new
  // history entry. They still need to schedule the autosave, same as any
  // other change to `current`.
  //
  // Both return the label of the change that was just undone/redone (or
  // undefined when there was nothing to undo/redo) -- spec §4.2: "a toast
  // confirms what was undone, naming the action" (Task 7). history.ts's own
  // HistoryEntry already carries that label back from every push(); this is
  // just the first place downstream of it actually surfaces it, rather than
  // discarding it the way both functions did before Task 7.
  function undo(): string | undefined {
    if (ports.currentRef.current && ports.isLocked?.(ports.currentRef.current.id)) return undefined;
    const entry = ports.historyRef.current.undo();
    if (!entry) { ports.syncHistoryFlags(); return undefined; }
    // Stash what's about to be overwritten so a later redo() can bring it
    // back -- see the ProjectMutationPorts comment for why history.ts alone
    // can't hold onto this.
    const displaced = ports.currentRef.current;
    if (displaced) ports.redoBufferRef.current.push(analysisSnapshot(displaced));
    ports.syncHistoryFlags();
    const restored = restoreWithProtectedState(entry.snapshot, displaced);
    ports.applyCurrent(restored);
    ports.scheduleSave(restored);
    return entry.label;
  }

  function redo(): string | undefined {
    if (ports.currentRef.current && ports.isLocked?.(ports.currentRef.current.id)) return undefined;
    // Called for its bookkeeping side effect (moving the entry back onto
    // history's undo stack, so a further undo() still works correctly) --
    // its returned snapshot is deliberately not what's restored below.
    const entry = ports.historyRef.current.redo();
    if (!entry) { ports.syncHistoryFlags(); return undefined; }
    const snapshot = ports.redoBufferRef.current.pop();
    ports.syncHistoryFlags();
    if (snapshot === undefined) return undefined;
    const restored = restoreWithProtectedState(snapshot, ports.currentRef.current);
    ports.applyCurrent(restored);
    ports.scheduleSave(restored);
    return entry.label;
  }

  // Called on project open and close so one project's undo stack never
  // leaks into another's.
  function clearHistory(): void {
    ports.historyRef.current.clear();
    ports.redoBufferRef.current = [];
    ports.syncHistoryFlags();
  }

  return { updateProject, undo, redo, clearHistory };
}

/**
 * `mutateProject`'s actual behavior: wraps an in-place `mutate` callback
 * into `updateProject`'s clone-then-replace form, threading `label` straight
 * through unchanged (including straight through as `undefined` when the
 * caller doesn't supply one, so `updateProject`'s own "Edit" default still
 * applies). Extracted (Task 7) for the same reason `createProjectMutators`
 * and `createOverlayMutators` are: AppProvider's real `mutateProject` is a
 * thin `useCallback` around this, but there is no DOM under vitest to mount
 * AppProvider and observe it there directly. Before this existed,
 * `mutateProject` silently dropped any label a caller passed it (it took no
 * second parameter at all) -- a one-character-sized regression (deleting
 * `label` from the call below) would have passed every test in this file,
 * because nothing called the real `mutateProject` and inspected what label
 * reached history. See store.test.ts's `mutateProjectVia` tests.
 */
export function mutateProjectVia(
  updateProject: (fn: (p: Project) => Project, label?: string) => void,
  mutate: (p: Project) => void,
  label?: string,
): void {
  updateProject((prev) => {
    const clone = structuredClone(prev);
    mutate(clone);
    return clone;
  }, label);
}

export function commitGovernanceVia(
  ports: Pick<ProjectMutationPorts, "currentRef" | "applyCurrent" | "scheduleSave">,
  fn: (project: Project) => Project,
): void {
  const previous = ports.currentRef.current;
  if (!previous) return;
  const next = { ...fn(previous), teamApprovals: previous.teamApprovals };
  assertGovernanceTransition(previous, next);
  if (previous.continuousAssurance || next.continuousAssurance) assertContinuousAssuranceTransition(previous, next);
  ports.applyCurrent(next);
  ports.scheduleSave(next);
}

export function commitContinuousAssuranceVia(
  ports: Pick<ProjectMutationPorts, "currentRef" | "applyCurrent" | "scheduleSave">,
  fn: (project: Project) => Project,
  expectedProjectId?: string,
): boolean {
  const previous = ports.currentRef.current;
  if (!previous) return false;
  // An async producer (OSV/NVD fetch, monitor run) captured a project before its
  // await; if the user switched analyses meanwhile, committing would seal records
  // derived from one project's BOM into another, under the originating actor id.
  if (expectedProjectId !== undefined && previous.id !== expectedProjectId) return false;
  const raw = { ...fn(previous), teamApprovals: previous.teamApprovals };
  assertContinuousAssuranceTransition(previous, raw);
  if (previous.governance || raw.governance) assertGovernanceTransition(previous, raw);
  // A continuous-assurance edit can create a registry control too (attack-knowledge
  // apply -> `linkControlsByTitle`), and this commit path bypasses `updateProject`'s own
  // `withRecordRefs(resolvePendingControls(...))` entirely, so it must give that control
  // a reference itself here or it stays unreferenced until the next analytical edit.
  // Safe against the append-only assertions just above: both calls only ever touch
  // `items`/`controls`/`recordRefs`, a sibling map, and never `continuousAssurance`.
  const next = withRecordRefs(resolvePendingControls(raw));
  ports.applyCurrent(next);
  ports.scheduleSave(next);
  return true;
}

/**
 * Saves only the presentation-only saved-view slice. The transform never sees
 * a project or workspace object, so it cannot write analytical state.
 */
export function commitCanvasSavedViewsVia(
  ports: Pick<ProjectMutationPorts, "currentRef" | "applyCurrent" | "scheduleSave">,
  transform: (views: CanvasSavedView[]) => CanvasSavedView[],
): void {
  const previous = ports.currentRef.current;
  if (!previous) return;
  const next = structuredClone(previous);
  const workspace = ensureCanvasWorkspace(next);
  const transformed = transform(structuredClone(workspace.savedViews));
  workspace.savedViews = sanitizeCanvasSavedViews(next, transformed);
  next.updatedAt = previous.updatedAt;
  if (previous.governance) next.governance = previous.governance;
  if (previous.continuousAssurance) next.continuousAssurance = previous.continuousAssurance;
  ports.applyCurrent(next);
  ports.scheduleSave(next);
}

/**
 * What `scheduleSave`'s 700ms debounce timer runs once it fires, extracted
 * for the same reason `mutateProjectVia`/`createProjectMutators` above are:
 * no DOM under vitest to mount `AppProvider` and drive its own
 * `window.setTimeout` directly, so the actual save-then-report-state logic
 * needs to live somewhere a test can call with fakes for `persistProject`
 * and `setSaveState`.
 *
 * `persistProject` (see AppProvider) already sets `saveState` to `"saved"`
 * on both its success paths and `"error"` in its catch -- it never rethrows,
 * so the promise it returns always *resolves*, save failure or not. A
 * previous version of `scheduleSave` chained `.then(() => setSaveState("saved"))`
 * onto that promise. Because persistProject's promise always resolves, that
 * `.then()` ran unconditionally -- on every autosave, successful or failed
 * -- and overwrote whatever persistProject had just set, including
 * `"error"`, back to `"saved"`. The user saw "All changes saved" for a
 * project that had just failed to persist: a failed autosave (every
 * ordinary edit goes through this path) reported success. This function
 * must not repeat that: it awaits `persistProject` and reports nothing
 * further of its own, trusting persistProject's own `setSaveState` call as
 * the single source of truth for the outcome. See store.test.ts.
 *
 * `isDeleted` is the second thing this owns, and the reason it takes a
 * project id rather than trusting `next`: the debounce closes over a project
 * *value*, captured 700ms ago, so by the time this runs that project may
 * have been deleted. Writing it then re-creates it on disk -- the user
 * confirms "This cannot be undone", the project vanishes from the dashboard,
 * and the queued callback puts a full copy of it straight back (and flips
 * saveState to "saved" with nothing open). Deterministic on the
 * web/localStorage path, a race under Tauri: `window.confirm` blocks the
 * event loop, so an already-expired timer's task is still queued when the
 * delete runs. Bail *before* setSaveState("saving") -- a save that must not
 * happen must not report itself as happening either.
 *
 * "Has this project been deleted", not "is this project still the current
 * one": those differ, and only the first is this function's business. A
 * pending save whose project merely stopped being current is still a save
 * that has to land -- openProject replaces `current` without cancelling or
 * flushing the debounce, so editing a project and opening another one within
 * 700ms leaves exactly that state, and an "is it still current" bail would
 * silently drop the edit rather than write it.
 */
export async function runScheduledSave(
  persistProject: (p: Project) => Promise<unknown>,
  setSaveState: (s: SaveState) => void,
  next: Project,
  isDeleted: (id: string) => boolean,
): Promise<void> {
  if (isDeleted(next.id)) return;
  setSaveState("saving");
  await persistProject(next);
}

/**
 * `importProject`'s actual behavior, extracted the same way `runScheduledSave`
 * just above is: no DOM under vitest to mount AppProvider and drive its own
 * saveTimer/refreshProjects/clearHistory plumbing, so the decision logic
 * needs to live somewhere a test can call with fakes for each of those.
 *
 * Four things this owns beyond the obvious persist-then-open:
 *
 * Complete-the-throwing-preparation-FIRST. `ensureProtectedProjectState`,
 * `captureFeasibilityMethod` and the post-migration `validatePrepared` gate
 * validate and migrate the imported blob and can throw or reject (an
 * unsupported continuous-assurance schema version, a legacy-ID collision only
 * the migration fold can create). Every lifecycle mutation below them --
 * re-admitting a deleted id, cancelling the
 * replaced project's pending autosave -- must run only once the import is
 * known good. A rejected import that had already cancelled the timer would
 * silently drop the open same-id project's last edit out of its debounce:
 * the edit exists only in the coordinator's dirty map until the timer fires,
 * and nothing would ever re-arm it.
 *
 * `captureFeasibilityMethod` -- stamping the method ONCE, onto the prepared
 * object, before anything else sees it. The stamp captures the device
 * default for an import that carries none (bare legacy file), and the SAME
 * stamped object flows to persistence, `applyCurrent` and
 * `finishReplacement`. Stamping separately in the persist path (a copy for
 * disk, the unstamped original for memory) left the open project resolving
 * its method through the device default forever -- changing the default
 * later would silently re-rate an imported analysis.
 *
 * `ports.deletedIds.current.delete(incoming.id)` -- re-admitting the id.
 * deleteProject's `deletedIds` set exists so a stale autosave debounce can't
 * resurrect a project the user just deleted (see runScheduledSave above); it
 * is deliberately never cleared on its own, because project ids are random
 * and normally never reused. Import breaks that assumption on purpose: it is
 * the one path that can legitimately hand an already-deleted id back to a
 * brand new, very much live project (re-importing a file exported before the
 * delete). Without this line the id stays "deleted" forever even once a real
 * project sits under it again -- the import itself persists directly and
 * succeeds, but every *later* edit's autosave silently bails on `isDeleted`
 * before ever setting saveState to "saving", so the indicator keeps
 * reporting "saved" while nothing is actually being written.
 *
 * Cancelling `saveTimer` -- once before the persist, once again after. The
 * first cancel is the same hazard `deleteProject` guards against: a pending
 * autosave for the project *being replaced* (same id, armed by an edit up to
 * 700ms ago) must not fire and overwrite the freshly imported copy with the
 * stale one. The second cancel exists because `persistProject` and
 * `refreshProjects` both await -- an edit to the still-open old project could
 * land in either gap and re-arm the timer for this same id before this
 * function reaches `applyCurrent`, so the check has to run again right
 * before the switch, not just once at the top.
 */
export interface ImportProjectPorts {
  saveTimer: { current: number | null };
  currentRef: { current: Project | null };
  deletedIds: { current: Set<string> };
  clearTimer: (id: number) => void;            // window.clearTimeout in the provider
  /** Stamps the prepared import's feasibility method (device default when the
   * file carries none) exactly once; AppProvider passes
   * `(p) => withFeasibilityMethod(p, feasibilityMethodRef.current)`. */
  captureFeasibilityMethod: (p: Project) => Project;
  /** Validates the RESULTING core graph after every migration has run and
   * returns an actionable error sentence, or null when the import is sound.
   * AppProvider passes project-validate.ts's validateImportedProject: it is
   * what catches collisions only migrations can create -- e.g. a controls[]
   * entry whose id equals the deterministic ctl_<sha16> id the legacy
   * bare-string mitigation fold just generated -- and it also covers direct
   * app.importProject callers that bypassed the file parser's raw validation. */
  validatePrepared: (p: Project) => string | null;
  persistProject: (p: Project) => Promise<boolean>;
  finishReplacement: (p: Project) => void;
  shouldOpen: () => boolean;
  refreshProjects: () => Promise<void>;
  clearHistory: () => void;
  applyCurrent: (p: Project) => void;
  setView: (v: View) => void;
}

export async function importProjectVia(ports: ImportProjectPorts, incoming: Project): Promise<Project | null> {
  // Preparation only from here until the first lifecycle mutation: the calls
  // below can throw or reject, and a rejected import must leave every timer,
  // id set and open project exactly as it was. The post-migration validation
  // gate runs LAST in preparation, on the fully migrated and stamped object:
  // the legacy-ID fold can generate a controls[] id that collides with one
  // already in the tree, which no raw-file check can see.
  const p = ports.captureFeasibilityMethod(ensureProtectedProjectState(incoming));
  const invalid = ports.validatePrepared(p);
  if (invalid) throw new Error(invalid);
  ports.deletedIds.current.delete(incoming.id);
  if (ports.saveTimer.current && ports.currentRef.current?.id === incoming.id) {
    ports.clearTimer(ports.saveTimer.current);
    ports.saveTimer.current = null;
  }
  if (!await ports.persistProject(p)) return null;
  await ports.refreshProjects();
  // See the docblock above: an edit to the old project during either of the
  // two awaits just above could have re-armed the timer for this same id.
  if (ports.saveTimer.current && ports.currentRef.current?.id === incoming.id) {
    ports.clearTimer(ports.saveTimer.current);
    ports.saveTimer.current = null;
  }
  // The dirty map needs no matching cleanup here: finishReplacement's save
  // re-marks the id with the imported snapshot, displacing any superseded
  // edit (proven by project-autosave.test.ts's "edited during import" test).
  ports.finishReplacement(p);
  const shouldOpen = ports.shouldOpen();
  // A replacement of the active project still updates its records if the
  // user navigated to another view while the file was being saved.
  if (shouldOpen || ports.currentRef.current?.id === p.id) {
    ports.clearHistory();
    ports.applyCurrent(p);
  }
  if (shouldOpen) ports.setView("tara");
  return p;
}

/** Anything `createOverlayMutators` can hand focus back to. Real callers pass
 *  an `HTMLElement`; kept this narrow (not `HTMLElement` itself) so a test
 *  harness can substitute a plain `{ focus() {} }` object with no DOM at all.
 *
 *  `isConnected` is optional for exactly that reason: every real
 *  `HTMLElement` has it (false once React has unmounted the element), and a
 *  plain test double that omits it is treated as still connected. See
 *  `restoreFocusVia`. */
export interface Focusable { focus(): void; readonly isConnected?: boolean }

/**
 * How `closeOverlay`'s focus restore actually has to happen, and why it is a
 * port rather than a plain `opener.focus()` inside `createOverlayMutators`.
 *
 * `closeOverlay` runs inside a discrete event handler (Escape, a click on the
 * backdrop, choosing a search result -- see OverlayHost.tsx). React has not
 * committed anything at that point, so the opener element is still mounted
 * and still connected: calling `focus()` synchronously *succeeds*, and an
 * `isConnected` guard around it would not catch a thing. React then commits,
 * App.tsx's view chain unmounts the view the opener belonged to, and the
 * element that was just focused goes with it -- leaving `document.activeElement`
 * on `<body>`.
 *
 * The user-visible failure that produces: a keyboard user in the TARA
 * workspace presses Cmd-F, types a query and hits Enter on a result in
 * another view. The record highlights, but their focus is on `<body>`, so
 * the next Tab restarts at the skip link, eight nav items away from what
 * they just jumped to, and a screen reader announces nothing about having
 * arrived anywhere. (None of the six `consumePendingSelection` consumers
 * calls `focus()` either, so nothing downstream picks the focus back up.)
 *
 * So the restore has to be deferred past React's commit -- `defer` is
 * `requestAnimationFrame` in AppProvider -- and re-checked at that point:
 *
 *  - opener still connected: focus it, as before.
 *  - opener gone (or there was none): fall back to `#main-content`, which
 *    already carries `tabIndex={-1}` for the skip link (Shell.tsx) and is
 *    therefore a ready-made, already-tested landing spot. Landing at the top
 *    of the main region beats landing on `<body>`: Tab continues from the
 *    content the user was sent to rather than from the start of the page.
 *
 * `defer` and `fallback` are injected so this whole decision is unit-testable
 * with no DOM under vitest's "node" environment -- a test can capture the
 * deferred callback instead of running it, which is the only way to pin
 * "nothing is focused synchronously" at all.
 */
export function restoreFocusVia(
  defer: (run: () => void) => void,
  opener: Focusable | null,
  fallback: () => Focusable | null,
): void {
  defer(() => {
    // `!== false`, not `=== true`: a real HTMLElement always answers this
    // (false once unmounted), while a plain `{ focus() {} }` test double
    // leaves it undefined and must count as connected.
    if (opener && opener.isConnected !== false) {
      opener.focus();
      return;
    }
    fallback()?.focus();
  });
}

/**
 * `openOverlay`/`closeOverlay`, factored out for the same reason as
 * `createProjectMutators` above: directly unit-testable with no DOM, which
 * vitest's "node" environment doesn't provide.
 *
 * The one subtlety: `openOverlay` must capture "what had focus" only on the
 * transition from *no* overlay to *some* overlay, never when switching
 * directly from one overlay to another (e.g. the palette opening search).
 * If it captured on every call, switching overlays would overwrite
 * `openerRef` with an element that belongs to the overlay chrome itself
 * (e.g. the palette's own search input) -- which is about to unmount along
 * with the palette, so restoring focus to it on eventual close would do
 * nothing useful. Gating the capture on `overlayRef.current === null` means
 * `openerRef` always holds the page element that had focus before the
 * *first* overlay in a run opened, however many overlays came and went
 * before `closeOverlay` finally runs.
 */
export interface OverlayMutationPorts {
  overlayRef: { current: OverlayId | null };
  openerRef: { current: Focusable | null };
  getActiveElement: () => Focusable | null;
  setOverlay: (next: OverlayId | null) => void;
  // Called with whatever `openOverlay` captured, including `null` -- see
  // `restoreFocusVia` above for why this cannot be a synchronous
  // `opener?.focus()` here, and why it must still be called when there is no
  // opener to restore to.
  restoreFocus: (opener: Focusable | null) => void;
}

export function createOverlayMutators(ports: OverlayMutationPorts) {
  function openOverlay(id: OverlayId): void {
    if (ports.overlayRef.current === null) {
      ports.openerRef.current = ports.getActiveElement();
    }
    ports.setOverlay(id);
  }

  function closeOverlay(): void {
    if (ports.overlayRef.current === null) return; // nothing open, nothing to restore
    ports.setOverlay(null);
    const opener = ports.openerRef.current;
    ports.openerRef.current = null;
    // Unconditional, even when `opener` is null: the port owns the "there is
    // nothing left to focus" case too, and its fallback (#main-content) is
    // exactly what a keyboard user needs when the overlay's opener has been
    // unmounted by the navigation the overlay just triggered.
    ports.restoreFocus(opener);
  }

  return { openOverlay, closeOverlay };
}

/**
 * Ports for pendingSelection's read-and-clear pair, factored out the same
 * way `createOverlayMutators` above is: directly unit-testable with no DOM.
 * The ref is required, not optional the way `currentRef` mirroring is
 * argued *against* above: `setPendingSelection`/`consumePendingSelection`
 * are memoized once (`useMemo(..., [])`, see AppProvider), so a Tier-1
 * view's consuming effect can hold a stale closure over `app` (its own
 * dependency array deliberately excludes `app` itself, keying only on the
 * `pendingSelection` field -- see TARAView.tsx) and
 * still call the *current* function; that function must therefore read the
 * live value off a ref kept in sync every render, not off a `pendingSelection`
 * variable captured once at the render the memoized functions were built
 * from. Same shape as `overlayRef`, different reason: overlay mirrors so
 * `openOverlay` can check "is one already open" *before* writing; here it's
 * so a caller several renders removed from this one still reads and clears
 * the actual latest value instead of a snapshot frozen at first mount.
 */
export interface PendingSelectionPorts {
  pendingRef: { current: SearchHit | null };
  setPending: (next: SearchHit | null) => void;
}

/**
 * pendingSelection carries the *whole* `SearchHit` a search result was
 * chosen from, not a trimmed `{kind, id}` -- see `SearchHit`'s own doc
 * (search.ts) for why `collectSearchHits` keeps ancestor ids (`itemId`,
 * `assetId`, `threatId`) on the hit at all: they were already in scope at
 * push time, and discarding them here would just push the re-traversal
 * that prerequisite avoided back onto every Tier-1 view instead. Each view
 * reads only what it needs -- `kind`+`id` for Architecture's element/flow
 * selection, `id` alone for FunctionalSafety's hazardous event and
 * GoalsPanel's/ClaimsPanel's goal/claim, `itemId`+`assetId` together for
 * TARAView's item+asset pair -- but which fields matter is a per-view
 * decision, not something the store should pre-narrow.
 *
 * Read-and-clear, not a plain read: `consumePendingSelection` clears the
 * pending value on *every* call, including one with nothing to consume, so
 * a Tier-1 view's consuming effect can call it unconditionally with no
 * separate "have I already handled this" flag of its own -- and a second
 * call (StrictMode's dev-only double-invoke of an effect body, a future
 * effect added alongside the first, ...) reliably gets `null` back rather
 * than replaying the same selection a second time. This matters beyond
 * StrictMode now that each consuming effect is keyed on `[app.pendingSelection]`
 * rather than mount-only `[]` (so a hit selected while already sitting on
 * its target view still lands, not just one from a fresh navigation): the
 * effect's own consuming call clears the value, which changes
 * `pendingSelection` again (hit -> null), which the dependency array picks
 * up as a second firing -- read-and-clear is exactly what makes that second,
 * now-genuinely-expected firing a stable no-op instead of a loop. See
 * store.test.ts, including the case that pins the second call specifically.
 */
export function createPendingSelectionMutators(ports: PendingSelectionPorts) {
  function setPendingSelection(hit: SearchHit | null): void {
    ports.pendingRef.current = hit;
    ports.setPending(hit);
  }

  function consumePendingSelection(): SearchHit | null {
    const hit = ports.pendingRef.current;
    ports.pendingRef.current = null;
    ports.setPending(null);
    return hit;
  }

  return { setPendingSelection, consumePendingSelection };
}

/**
 * TARAView.tsx's mount/project-switch/pending-selection effect is folded
 * into one effect rather than raced against a second, separately declared
 * one (see that file's own comment for why) -- which means a single effect
 * body has to tell apart three different reasons it might be firing:
 *
 *  1. A genuine mount or project switch -- reset to the first item, same as
 *     always (the pre-Task-11 behavior).
 *  2. A pending search hit arriving while already mounted on this same
 *     project -- apply it (this task's fix: the gap where searching from
 *     inside the workspace you're already on selected nothing).
 *  3. The pending value's own read-and-clear finishing a moment later, once
 *     case 2 has already run -- do nothing. Re-running case 1's fallback
 *     here would immediately clobber the selection case 2 just applied: by
 *     this point `pending` is back to null and nothing else this effect
 *     depends on changed, so the *only* thing that fired this effect a
 *     second time is `consumePendingSelection` itself clearing the value it
 *     just returned.
 *
 * `projectChanged` is computed by the caller (TARAView.tsx), which is the
 * only place that can compare "this render's project identity" against
 * "the previous render's" -- that comparison has to survive across renders
 * (a ref), not just within one call to this function. `pending` is read
 * regardless of its `kind`, matching the behavior this replaces exactly:
 * every "tara"-view SearchHit kind (item/asset, and the damage/threat/
 * attack-path kinds nested under them -- see search.ts's
 * `collectSearchHits`) carries `itemId`, so a kind this view doesn't fully
 * support yet still lands on the right item, which is deliberate and must
 * not regress here.
 *
 * Extracted as a pure function for the same reason every other decision in
 * this file is: directly testable with no DOM under vitest's "node"
 * environment. See store.test.ts.
 */
export function resolveTaraSelectionOnEffect(
  pending: SearchHit | null,
  projectChanged: boolean,
  firstItemId: string | null,
): { itemId: string | null; assetId: string | null } | null {
  if (pending) return { itemId: pending.itemId ?? firstItemId, assetId: pending.assetId ?? null };
  if (projectChanged) return { itemId: firstItemId, assetId: null };
  return null;
}

/**
 * The three record kinds that render as rows *inside* `AssetEditor` --
 * damage scenarios, threat scenarios and attack paths -- had no selection
 * concept anywhere in the app before this (Phase 4 Task 12). Controls are
 * a project-wide registry record now, not a row of an asset, so they never
 * produce one of these (see `resolveAssetRecordSelection` below).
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

/**
 * TARAView.tsx's combined effect (`resolveTaraSelectionOnEffect`, above)
 * already reads and clears `pendingSelection` for its own itemId/assetId
 * routing -- by the time `AssetEditor` mounts (a render *after* that
 * effect ran), the store's `pendingSelection` field is already back to
 * `null`, so `AssetEditor` cannot independently consume it the way
 * `GoalsPanel`/`ClaimsPanel` consume `Assurance.tsx`'s (which only ever
 * peeks, never clears -- see `assuranceTabForPendingSelection` below).
 * TARAView.tsx therefore captures the record-relevant slice of the
 * *already-consumed* `pending` value into its own local state
 * (`recordSelection`) inside the same effect, and passes it straight down
 * as a prop -- this is the pure decision behind that capture, called with
 * the exact same `pending` `resolveTaraSelectionOnEffect` was just called
 * with. Returns `null` both for "nothing pending" and for every kind this
 * tier doesn't apply to (item/asset -- already handled by the tree's own
 * highlight -- and every kind from a different view entirely), so a
 * caller can pass its result straight to `setRecordSelection` without a
 * separate guard.
 */
export function resolveAssetRecordSelection(pending: SearchHit | null): AssetRecordSelection | null {
  if (!pending) return null;
  switch (pending.kind) {
    case "damage":
    case "threat":
    case "attackPath":
      return { kind: pending.kind, id: pending.id, threatId: pending.threatId,
        ...(pending.intent === "inspect" && { focusRecord: true }),
        ...(pending.kind === "damage" && pending.safetyOrigin?.damageId === pending.id && { safetyOrigin: pending.safetyOrigin }),
        ...(pending.intent === "assessment" && { focusAssessment: true }) };
    default:
      return null;
  }
}

/** Pick the Assurance panel before it mounts. Each panel consumes its own pending
 * selection; a normal TARA attack-path hit must not redirect into treatment. */
export function assuranceTabForPendingSelection(hit: SearchHit | null): "goals" | "claims" | "treatment" | null {
  if (hit?.kind === "attackPath" && hit.view === "assurance") return "treatment";
  if (hit?.kind === "threat" && hit.view === "assurance") return "goals";
  if (hit?.kind === "claim") return "claims";
  if (hit?.kind === "goal") return "goals";
  return null;
}

/**
 * Project-list metadata derived from stored project data, newest first.
 *
 * Extracted from `refreshProjects` so it is reachable without a DOM: it carries the
 * failure-isolation decision below, which is the whole reason the desktop path stopped
 * trusting a stored blob.
 *
 * Per project, not one `map`: `projectMeta` runs the entire risk engine
 * (`summarizeProject` + `projectReadiness`). Inlined in `refreshProjects` this sat inside
 * the same `try` as the IPC call, so ONE unreadable blob -- a hand-copied file, a schema
 * from another build -- threw past it into the web fallback, which under Tauri is always
 * empty (`persistProject` returns early and never writes localStorage). The dashboard
 * then showed zero projects, with no toast and no error, while every file on disk was
 * intact. The Rust command this replaced degraded one row at a time; so does this.
 *
 * `method` is a FALLBACK, not the portfolio's method: every row is metered under its
 * OWN project's stored `feasibilityMethod` (see feasibility-method.ts), so the
 * dashboard never totals a mixture the way a single app-wide method did -- one device's
 * default must not re-rate another device's stored analysis. Only rows for legacy
 * projects that predate the field (never opened or saved since) still resolve to the
 * fallback; opening or saving one stamps it, permanently. AppProvider passes the
 * FROZEN legacy capture for that fallback (legacyFeasibilityMethodRef), never the
 * mutable future-project default, so toggling the default in Settings cannot re-rate
 * an unopened legacy project.
 */
export function deriveProjectMetas(
  all: Project[],
  method: FeasibilityMethod,
  onFailure?: (project: Project, error: unknown) => void,
): ProjectMeta[] {
  return all
    .flatMap((p) => {
      try {
        // Raw stored data, not necessarily migrated: a project the engineer hasn't opened
        // (and therefore re-saved) since a storage-boundary migration shipped still has its
        // pre-migration shape on disk -- a legacy per-threat mitigation with no registry
        // `controls`/`controlLinks`, say. Every reader downstream of Task 2 (activeControls,
        // controlsOf, ...) reads only the registry, so metering a raw blob straight through
        // `projectMeta` silently sees zero controls on every such project -- the dashboard
        // then shows inflated treatment gaps and a depressed readiness score for a project
        // that is actually fully treated, while the SAME project opened (which always runs
        // through this same boundary -- see `ensureProtectedProjectState`'s own callers)
        // shows the true numbers. This is pure and safe to call on data already migrated
        // (every migration function returns the same object when nothing needs to change).
        return [projectMeta(ensureProtectedProjectState(p), feasibilityMethodOf(p, method))];
      } catch (e) {
        console.error("skipping a project whose meta could not be derived", e);
        onFailure?.(p, e);
        return [];
      }
    })
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

// ---- web fallback (plain browser dev): store projects in localStorage ----
function webStore() {
  return {
    load: (id: string): Project | null => {
      const all = lsLoadProjects();
      return all.find((p) => p?.id === id) ?? null;
    },
    save: (p: Project) => {
      const all = lsLoadProjects();
      const idx = all.findIndex((x) => x?.id === p.id);
      if (idx >= 0) all[idx] = p;
      else all.push(p);
      // Project writes must report storage failure, including during browser unload.
      localStorage.setItem(LS_PROJECTS, JSON.stringify(all));
    },
    remove: (id: string) => {
      // Like save(): a failed delete must surface, not silently keep the project.
      localStorage.setItem(LS_PROJECTS, JSON.stringify(lsLoadProjects().filter((x) => x?.id !== id)));
    },
  };
}

/** Serializes AiSettings writes so overlapping appearance changes and explicit
 * saves cannot lose one another. Each queued task computes its document from
 * the last *completed* write's result rather than from a snapshot taken when it
 * was queued — without this, a density change queued while a theme write was in
 * flight merged onto the pre-theme baseline and the theme choice vanished from
 * disk when the density write landed last. `write` must never reject (the
 * provider's writer returns null on failure, like persistSettings always did). */
export function createSettingsWriteQueue(write: (next: AiSettings) => Promise<AiSettings | null>) {
  let baseline: AiSettings | null = null;
  let tail: Promise<AiSettings | null> = Promise.resolve(null);
  // Readiness latch: on desktop the authoritative baseline arrives with the
  // load_settings IPC. Queued writes await it before computing their document,
  // so a theme click issued before that load resolves merges onto the real
  // disk state instead of overwriting stored providers with the placeholder
  // default + one appearance field.
  let markReady!: () => void;
  const ready = new Promise<void>((resolve) => { markReady = resolve; });
  return {
    /** Record the authoritative disk state (the initial load). */
    setBaseline(state: AiSettings): void { baseline = state; },
    /** Release queued writes. Call after setBaseline, or on load failure to
     * proceed with the placeholder baseline rather than hang. */
    markReady(): void { markReady(); },
    /** Queue a document computed from the freshest completed baseline. */
    enqueue(mutate: (baseline: AiSettings | null) => AiSettings): Promise<AiSettings | null> {
      const run = async () => {
        await ready;
        const saved = await write(mutate(baseline));
        if (saved) baseline = saved;
        return saved;
      };
      tail = tail.then(run);
      return tail;
    },
  };
}

/** Replays edits made before the initial settings load onto the loaded
 * document. Without this, an edit staged against the placeholder default
 * keeps memory on a placeholder-based document — and the next explicit Save
 * writes that whole document, erasing the stored configuration the load just
 * returned. Later patches win, matching updateSettings' last-write-wins
 * object semantics. */
export function rebaseLoadedSettings(normalized: AiSettings, patches: Partial<AiSettings>[]): AiSettings {
  return patches.reduce<AiSettings>((acc, patch) => ({ ...acc, ...patch }), normalized);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [route, setView] = useState<WorkspaceRoute>("dashboard");
  const view = typeof route === "string" ? route : sectionViews[route.section];
  const [listing, setListing] = useState<Pick<AppCtx, "projects" | "projectListStatus" | "projectListWarnings">>({
    projects: [], projectListStatus: "loading", projectListWarnings: [],
  });
  const [projectRecoveries, setProjectRecoveries] = useState<string[]>([]);
  const recordProjectRecovery = useCallback((warning: string) => {
    setProjectRecoveries(previous => previous.includes(warning) ? previous : [...previous, warning]);
  }, []);
  const [current, setCurrent] = useState<Project | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [settings, setSettings] = useState<AiSettings>(() => {
    // Earlier desktop builds mirrored all settings into WebView localStorage
    // after a successful Tauri save. Scrub that legacy sibling copy even when
    // the native settings file is now the authoritative source.
    const browserSettings = loadBrowserSettings();
    return isTauri() ? { ...DEFAULT_AI_SETTINGS, ...readCachedAppearance() } : browserSettings;
  });
  // Mirrors `settings` on every render (same pattern as `currentRef` below) so
  // setTheme/setDensity can read the latest value synchronously without making
  // saveSettingsNow a dependency that changes on every keystroke.
  // `settingsRef` is the in-memory value — including any provider/routing/prompt/
  // API-key edits staged via updateSettings but not yet Saved. `persistedRef` is the
  // last sanitized value actually written to the platform's settings storage; see
  // the settings write queue and setTheme/setDensity below for why the two must stay separate.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const persistedRef = useRef(settings);
  // True once the initial settings source is authoritative: immediately in the
  // browser (localStorage is read synchronously), and after load_settings
  // settles on desktop. Edits recorded before then are rebased onto the loaded
  // document — keeping the placeholder-based one in memory would let the next
  // explicit Save write it and erase the stored configuration.
  const settingsLoadedRef = useRef(!isTauri());
  const preLoadPatchesRef = useRef<Partial<AiSettings>[]>([]);
  // Serialized settings writer — see createSettingsWriteQueue. One instance for
  // the provider's lifetime; the write closure is stable.
  const settingsWrite = useMemo(() => {
    const queue = createSettingsWriteQueue(async (next) => {
      if (isTauri()) {
        try {
          const stored = await invoke<unknown>("save_settings", { settings: next });
          const normalized = normalizeAiSettings(stored);
          persistedRef.current = normalized;
          return normalized;
        } catch {
          return null;
        }
      }
      const sanitized = settingsWithoutPersistedSecrets(next);
      persistedRef.current = sanitized;
      return lsSave(LS_SETTINGS, sanitized) ? sanitized : null;
    });
    // In the browser the initial `settings` state below already IS the persisted
    // baseline (loadBrowserSettings read localStorage synchronously), so queued
    // writes can run immediately. On desktop the latch opens when load_settings
    // settles in the effect below.
    if (!isTauri()) {
      // Deliberately the FIRST-render value only (the localStorage baseline
      // read synchronously in the useState initializer above): the queue is a
      // provider-lifetime singleton, so this memo intentionally never re-runs.
      queue.setBaseline(settings);
      queue.markReady();
    }
    return queue;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const theme = settings.theme ?? DEFAULT_THEME;
  const density = settings.density ?? DEFAULT_DENSITY;

  useEffect(() => { applyAppearance(theme, density); }, [theme, density]);

  // The DEVICE DEFAULT, not the app-wide analysis method: each project carries
  // its own `feasibilityMethod` (captured from this default at creation and on
  // bare-legacy import), and `app.feasibilityMethod` below is the effective
  // method of the OPEN project. This state decides ONLY what new analyses
  // capture — local legacy projects resolve through the frozen capture below,
  // so toggling this default never re-rates existing work.
  //
  // Default: average. `max` discards four of the five ISO/SAE 21434 metrics and
  // saturates -- roughly a third of template attack paths rate 5 under it, which
  // destroys the discrimination the risk matrix exists to provide. Averaging is
  // monotonic in the Annex G sum, so it preserves that ordering. `max` stays
  // available as a deliberately conservative posture (5 = easy to mount, so the
  // maximum is the most pessimistic reading), and an explicitly stored choice is
  // never overwritten -- LS_METHOD is only ever written by setDefaultFeasibilityMethod
  // below, so this default reaches exactly the installs that never chose.
  const [feasibilityMethod, setFeasibilityMethodState] = useState<FeasibilityMethod>(() =>
    lsLoad<FeasibilityMethod>(LS_METHOD, "average"),
  );
  // Mirrors the state for the callbacks that must NOT be re-created when the
  // default changes: persistProject and refreshProjects are `useCallback(_, [])`
  // on the autosave path, and giving them a dependency would change their
  // identity and ripple into scheduleSave -- the path that has already cost this
  // file a Critical. Written only in setDefaultFeasibilityMethod (an event
  // handler), never in render, so it carries none of the render-mirroring hazard
  // the comment above `currentRef` warns about.
  const feasibilityMethodRef = useRef<FeasibilityMethod>(feasibilityMethod);
  // The FROZEN fallback for local projects that predate the per-project field:
  // captured once (see capturedLegacyMethod) from the device default as it
  // stood at first run of this build, immutable for the app's lifetime and
  // across sessions. Every LOCAL unstamped read — portfolio rows, load, write
  // — resolves through this, never through the mutable future-project default.
  // New-project creation and bare-legacy IMPORT stamping deliberately use
  // feasibilityMethodRef instead: an import arriving today is new work on this
  // device and captures today's default.
  const legacyFeasibilityMethodRef = useRef<FeasibilityMethod>(
    capturedLegacyMethod(
      (key) => lsLoad<unknown>(key, null),
      (key, value) => { lsSave(key, value); },
    ),
  );
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [overlay, setOverlayState] = useState<OverlayId | null>(null);
  // Mirrors `overlay` on every render, same pattern as `currentRef` below --
  // createOverlayMutators reads it synchronously (React state itself isn't
  // available inside a plain function, and closing over stale `overlay` from
  // the render that created the memoized mutators would never see later opens).
  const overlayRef = useRef<OverlayId | null>(null);
  overlayRef.current = overlay;
  // What had focus before the *first* overlay in a run opened -- see the
  // comment on createOverlayMutators for why only openOverlay (not every
  // render) writes to this.
  const openerRef = useRef<Focusable | null>(null);
  const { openOverlay, closeOverlay } = useMemo(
    () =>
      createOverlayMutators({
        overlayRef,
        openerRef,
        getActiveElement: () => (document.activeElement instanceof HTMLElement ? document.activeElement : null),
        setOverlay: setOverlayState,
        // requestAnimationFrame, not a synchronous focus() call: closeOverlay
        // runs inside a discrete event handler, before React has committed
        // the unmount of whatever view the opener belonged to. See
        // restoreFocusVia above for the whole reasoning, and Shell.tsx for
        // #main-content's tabIndex={-1}, which the skip link already relies on.
        restoreFocus: (opener) =>
          restoreFocusVia(
            (run) => window.requestAnimationFrame(run),
            opener,
            () => document.getElementById("main-content"),
          ),
      }),
    [],
  );
  // Set by OverlayHost alongside setView(hit.view) when a search result is
  // chosen; consumed by whichever Tier-1 view mounts as a result -- see
  // pendingSelection's own doc on AppCtx and createPendingSelectionMutators
  // above. Mirrored on every render the same way `overlayRef` is just above,
  // for the same reason: setPendingSelection/consumePendingSelection are
  // memoized once below, so they need the ref (not this state variable) to
  // read the live value from a caller several renders removed.
  const [pendingSelection, setPendingSelectionState] = useState<SearchHit | null>(null);
  const pendingSelectionRef = useRef<SearchHit | null>(null);
  pendingSelectionRef.current = pendingSelection;
  const { setPendingSelection, consumePendingSelection } = useMemo(
    () =>
      createPendingSelectionMutators({
        pendingRef: pendingSelectionRef,
        setPending: setPendingSelectionState,
      }),
    [],
  );
  // Deliberately NOT mirrored from `current` on every render the way
  // `settingsRef`/`overlayRef` above are (`settingsRef.current = settings;`,
  // `overlayRef.current = overlay;`). That pattern would be a bug here, not
  // a redundancy: applyCurrent below already writes this ref eagerly and
  // synchronously on every assignment to `current`, so a render-body
  // `currentRef.current = current;` would either be a same-value no-op (the
  // common case) or -- the only way this ref could ever move *backwards* --
  // overwrite a value applyCurrent already set with an older one, if a
  // render ever ran with a `current` that predates the latest applyCurrent
  // call. That can't happen today: nothing in this codebase uses
  // startTransition, useDeferredValue, or a Suspense boundary that could
  // cause a render to commit an older `current` after a newer value was
  // already assigned. It specifically *would* happen the day someone wraps
  // a project update in a transition without knowing this comment exists,
  // which is exactly why the line was deleted rather than left as
  // (currently) harmless: there is nothing here left to silently reintroduce
  // the staleness rounds 1-3 closed.
  const currentRef = useRef<Project | null>(null);
  // The single sanctioned way to assign `current`: every direct assignment
  // -- openProject, closeProject, createProject, deleteProject,
  // updateProject, and undo/redo inside createProjectMutators -- goes
  // through this, never `setCurrent` directly, so the ref can never lag the
  // queued state, not even for one microtask. A rule that has to be
  // remembered separately at each call site is exactly the kind of thing
  // that rots when a future call site (a project-import path, a
  // revert-to-revision, anything) is added without it; routing every
  // assignment through one function makes that structurally impossible
  // instead of merely documented. store.test.ts has a source-level guard
  // asserting no other direct setCurrent(...) call for the current project
  // exists in this file.
  //
  // updateProject did not always go through this -- it originally kept
  // React's functional setCurrent((prev) => ...) form, reasoning that only
  // React can supply the true, queued prevState. That stopped being true
  // the moment every *other* write started going through applyCurrent:
  // currentRef.current became authoritative -- refreshed synchronously,
  // immediately, on every assignment, not just eventually at the next
  // render -- so reading it is no longer a race with anything. The
  // functional-updater form is not lost for free, though: it exists so
  // that N updates queued in the same React batch each see the *previous
  // update's* result rather than N stale copies of the same prevState.
  // applyCurrent's plain-value assignment reproduces that exactly, because
  // the ref write happens synchronously inside each caller (updateProject,
  // undo, redo, ...) before that caller returns -- so a second same-tick
  // caller reads the *first caller's result* via the ref, the same
  // threading React's queued updaters provided, just done in plain JS
  // instead of relying on React's internal reducer chain. What's genuinely
  // different: React's plain-value setState semantics mean only the last
  // setCurrent(...) call in an unrendered batch is ever actually rendered
  // (each direct value replaces the pending one, rather than composing) --
  // but since every value passed to it here is *already* fully computed
  // from the correctly-threaded ref, the last one is always the correct
  // final state, so this makes no observable difference. One more thing
  // this removal buys for free: a plain value passed to setState is never
  // double-invoked by React.StrictMode (only *functions* passed to a state
  // setter are -- see useState's docs) -- updateProject no longer has an
  // updater function for StrictMode, or React 19's eager-at-dispatch
  // reducer evaluation, to invoke more than once at all, which is a
  // stronger guarantee than "coalescing means it wouldn't matter if it did"
  // (the reasoning this file used to rely on, before this comment).
  const applyCurrent = useCallback((next: Project | null) => {
    currentRef.current = next;
    setCurrent(next);
  }, []);
  const saveTimer = useRef<number | null>(null);
  // The project the armed debounce will write — needed because scheduleSave
  // re-arming for a different project must flush the superseded one, not
  // drop it (see scheduleSave).
  const saveTimerProject = useRef<string | null>(null);
  // Ids deleteProject has removed during this session. The autosave debounce
  // closes over a project *value*, so a timer armed before a delete would
  // write a full copy of a project that no longer exists back to storage when
  // it fires -- see runScheduledSave, which reads this at fire time, for the
  // full sequence and for why "deleted" is the right question here rather
  // than "still current". Not permanently sticky: project ids are random
  // (uid("prj")) and normally never reused, so nothing else in this file ever
  // removes an entry -- except importProjectVia, the one path that can
  // legitimately hand a deleted id back to a live project (re-importing a
  // file exported before the delete). Without that removal the id would stay
  // "deleted" forever even once a real project sits under it again, and every
  // later autosave for it would silently bail before ever reporting "saving".
  const deletedIds = useRef<Set<string>>(new Set());
  const trashBusyIds = useRef(new Set<string>());
  const toastId = useRef(1);
  const historyRef = useRef<History>(createHistory());
  const redoBufferRef = useRef<Project[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyRef.current.canUndo());
    setCanRedo(historyRef.current.canRedo());
  }, []);

  // Every dismissal timer is tracked so an unmount (or a hot reload in dev)
  // can cancel them — an untracked timer would fire setToasts on an unmounted
  // provider.
  const toastTimers = useRef<Set<number>>(new Set());
  useEffect(() => {
    const timers = toastTimers.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const toast = useCallback((msg: string, kind: ToastKind = "info") => {
    const id = toastId.current++;
    setToasts((t) => [...t, { id, kind, msg }]);
    const timer = window.setTimeout(() => {
      toastTimers.current.delete(timer);
      setToasts((t) => t.filter((x) => x.id !== id));
    }, 4200);
    toastTimers.current.add(timer);
  }, []);

  const seenStorageWarnings = useRef<Set<string>>(new Set());
  const notifyStorageWarning = useCallback((warning: string | undefined, recovered = false) => {
    if (!warning || seenStorageWarnings.current.has(warning)) return;
    seenStorageWarnings.current.add(warning);
    toast(warning, recovered ? "info" : "error");
  }, [toast]);

  const refreshSeq = useRef(0);
  // Share one sequence across project changes and explicit view navigation.
  const openSeq = useRef(0);
  const navigate = useCallback((next: WorkspaceRoute) => {
    ++openSeq.current;
    setView(next);
  }, []);
  const openSection = useCallback((section: WorkspaceSection) => {
    const project = currentRef.current;
    if (!project) return;
    setPendingSelection(null);
    navigate({ section, projectId: project.id });
  }, [navigate, setPendingSelection]);
  const refreshProjects = useCallback(async () => {
    // Only the newest refresh may publish. Every call captures the fallback at
    // call time and awaits an IPC round-trip, and this round has a trigger that
    // can carry a DIFFERENT fallback (the Settings default toggle). Close a
    // project and toggle within that round-trip, and if the older call resolves
    // last the list reverts to rows derived under the previous fallback -- the
    // stale-row portfolio sum, reached by a race instead of by staleness.
    const seq = ++refreshSeq.current;
    // Frozen legacy capture, not the mutable future-project default: unstamped
    // legacy rows must not re-rate because the user toggled the default.
    const fallback = legacyFeasibilityMethodRef.current;
    try {
      const stored = isTauri()
        ? await invoke<StoredProjectList>("list_project_data")
        : { projects: lsLoadProjects(), warnings: [] };
      const warnings: string[] = [];
      for (const warning of stored.warnings) {
        // Enumeration repairs the primary file. Even a superseded read can be
        // the only one that observes a recovery before the next read succeeds.
        if (warning.startsWith("Recovered ")) {
          recordProjectRecovery(warning);
          notifyStorageWarning(warning, true);
        } else warnings.push(warning);
      }
      if (seq !== refreshSeq.current) return;
      const next = deriveProjectMetas(stored.projects, fallback, (project, error) => {
        const name = project?.name || project?.id || "Unknown project";
        warnings.push(persistenceErrorMessage(`${name} could not be loaded`, error));
      });
      setListing({ projects: next, projectListStatus: warnings.length ? "partial" : "ready", projectListWarnings: warnings });
    } catch (error) {
      if (seq !== refreshSeq.current) return;
      const warning = persistenceErrorMessage("Projects could not be loaded", error);
      setListing(previous => ({ ...previous, projectListStatus: "unavailable", projectListWarnings: [warning] }));
    }
  }, [notifyStorageWarning, recordProjectRecovery]);

  useEffect(() => {
    if (isTauri()) {
      invoke<StoredLoadResult<unknown>>("load_settings")
        .then((stored) => {
          const normalized = normalizeAiSettings(stored.data);
          // Rebase edits staged against the placeholder default onto the loaded
          // document (see rebaseLoadedSettings). settingsRef is mirrored
          // EAGERLY, before markReady: a Save queued while the load was in
          // flight runs the moment the latch opens, and must read the rebased
          // document — not the placeholder it just replaced.
          const merged = rebaseLoadedSettings(normalized, preLoadPatchesRef.current);
          preLoadPatchesRef.current = [];
          settingsLoadedRef.current = true;
          settingsWrite.setBaseline(normalized);
          persistedRef.current = normalized;
          settingsRef.current = merged;
          setSettings(merged);
          settingsWrite.markReady();
          notifyStorageWarning(stored.warning, stored.recovered);
        })
        .catch((error) => {
          notifyStorageWarning(persistenceErrorMessage("Settings could not be loaded", error));
          // Unreadable settings must not hang queued writes forever: release
          // them onto the placeholder baseline, matching pre-queue behaviour.
          // Placeholder memory is now authoritative (there is nothing to
          // rebase onto), so stop recording patches.
          settingsLoadedRef.current = true;
          preLoadPatchesRef.current = [];
          settingsWrite.markReady();
        });
    }
  }, [notifyStorageWarning, settingsWrite]);

  // Derive the project list once per provider lifetime (mount), plus whenever
  // refreshProjects itself changes identity (its storage-warning notifier).
  //
  // This effect covers mount too -- useEffect always runs after the initial commit,
  // whatever its deps -- so there is deliberately no second mount-time call. There used
  // to be one, which meant a cold start read every project file off disk, shipped the
  // whole corpus over IPC and ran the risk engine across it TWICE (four times under
  // StrictMode in dev) for identical results.
  //
  // It deliberately NO LONGER depends on the device default. Rows are metered
  // under each project's own stored method, and the only population without
  // one -- never-opened legacy projects -- resolves through the FROZEN legacy
  // capture (see legacyFeasibilityMethodRef), which never changes after first
  // run: toggling the future-project default in Settings has nothing to
  // re-derive here. The historical bug this effect's old `feasibilityMethod`
  // dependency fixed -- stale rows after a method toggle -- is now
  // structurally impossible instead of patched around. The open project's row
  // is recomputed live by Dashboard's memo from `app.feasibilityMethod`, the
  // effective method.
  //
  // refreshProjects only changes if its storage-warning notifier changes; that notifier
  // is stable, so this dependency cannot ripple into the autosave path.
  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  const saveSettingsNow = useCallback(async () => {
    const submitted = settingsRef.current;
    // Read settingsRef again inside the queued task: earlier queued writes may
    // still be in flight, and the freshest staged document must be the one saved.
    const saved = await settingsWrite.enqueue(() => settingsRef.current);
    if (saved && isTauri() && settingsRef.current === submitted) {
      settingsRef.current = saved;
      setSettings(saved);
    }
    const successMessage = isTauri()
      ? "Settings saved; provider keys are protected by the OS credential store"
      : "Settings saved; browser preview keeps API keys for this session only";
    toast(saved ? successMessage : "Settings could not be saved to the app data directory", saved ? "success" : "error");
    return !!saved;
  }, [settingsWrite, toast]);

  const updateSettings = useCallback((s: Partial<AiSettings>) => {
    if (!settingsLoadedRef.current) preLoadPatchesRef.current.push(s);
    // Eagerly, before setState — see applyCurrent. A same-tick saveSettingsNow
    // (the monitor-scheduling toggle in Settings.tsx does exactly this) reads
    // settingsRef before React re-mirrors it from state; without the eager
    // write it would persist the pre-change settings.
    const next = { ...settingsRef.current, ...s };
    settingsRef.current = next;
    setSettings(next);
  }, []);

  // Theme and density persist immediately, the same way setDefaultFeasibilityMethod does
  // below — unlike the rest of AiSettings (providers, routing, prompt, API keys),
  // which stays staged in memory until the explicit Save button in views/Settings.tsx
  // calls saveSettingsNow.
  //
  // That staging is exactly why memory and disk must be computed from two different
  // base objects here. settingsRef.current is the live in-memory settings, which may
  // hold an edit the user has staged but not yet saved; writing *that* to disk on a
  // theme click would silently flush it with no Save step. persistedRef.current is
  // the last snapshot actually written to disk — appearance changes merge onto that
  // baseline instead, so disk only ever gains the appearance change, while memory
  // keeps the staged edit until the user explicitly saves it.
  const setTheme = useCallback((next: ThemePreference) => {
    if (!settingsLoadedRef.current) preLoadPatchesRef.current.push({ theme: next });
    const { memory } = mergeAppearance(persistedRef.current, settingsRef.current, "theme", next);
    setSettings(memory);
    // The disk document is computed when the queued task RUNS, from the last
    // completed write's baseline — a density change queued behind this one
    // must merge onto the theme-updated disk, not onto the pre-theme snapshot.
    void settingsWrite.enqueue((baseline) =>
      mergeAppearance(baseline ?? persistedRef.current, settingsRef.current, "theme", next).disk,
    ).then((saved) => {
      if (!saved) toast("Theme preference could not be saved", "error");
    });
  }, [settingsWrite, toast]);

  const setDensity = useCallback((next: DensityPreference) => {
    if (!settingsLoadedRef.current) preLoadPatchesRef.current.push({ density: next });
    const { memory } = mergeAppearance(persistedRef.current, settingsRef.current, "density", next);
    setSettings(memory);
    void settingsWrite.enqueue((baseline) =>
      mergeAppearance(baseline ?? persistedRef.current, settingsRef.current, "density", next).disk,
    ).then((saved) => {
      if (!saved) toast("Density preference could not be saved", "error");
    });
  }, [settingsWrite, toast]);

  useEffect(() => {
    if (theme !== "system" || typeof window === "undefined") return;
    const query = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyAppearance("system", density);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [theme, density]);

  // The device-default setter: persist immediately (LS_METHOD) and never touch
  // any project. New projects capture this value at creation via createProject;
  // changing it never re-rates existing work. The EFFECTIVE-method setter lives
  // further down, next to the project mutators it needs.
  const setDefaultFeasibilityMethod = useCallback((m: FeasibilityMethod) => {
    feasibilityMethodRef.current = m;   // eagerly, before setState -- see applyCurrent
    setFeasibilityMethodState(m);
    lsSave(LS_METHOD, m);
  }, []);

  // Organisation default risk model for NEW analyses, captured from an existing analysis
  // (Reports -> Risk matrix). Device-local like the feasibility method: a creation
  // convenience, not shared state; clearing it never rewrites existing projects.
  const [defaultRiskModel, setDefaultRiskModelState] = useState<RiskModel | null>(() => {
    const stored = lsLoad<unknown>(LS_DEFAULT_RISK_MODEL, null);
    return stored !== null && validateRiskModel(stored) === null ? (stored as RiskModel) : null;
  });
  const defaultRiskModelRef = useRef<RiskModel | null>(defaultRiskModel);
  defaultRiskModelRef.current = defaultRiskModel;
  const setDefaultRiskModel = useCallback((model: RiskModel | null) => {
    defaultRiskModelRef.current = model;
    setDefaultRiskModelState(model);
    lsSave(LS_DEFAULT_RISK_MODEL, model);
  }, []);

  // Device-local control library, same posture as the default risk model: a creation
  // convenience carried in localStorage, never shared governance state.
  const [controlLibrary, setControlLibraryState] = useState<LibraryControl[]>(() => {
    const stored = lsLoad<unknown>(LS_CONTROL_LIBRARY, []);
    if (!Array.isArray(stored)) return [];
    return dedupeLibraryControls(stored.map(sanitizeLibraryControl).filter((entry): entry is LibraryControl => entry !== null));
  });
  const controlLibraryRef = useRef<LibraryControl[]>(controlLibrary);
  controlLibraryRef.current = controlLibrary;
  const persistControlLibrary = useCallback((list: LibraryControl[]) => {
    controlLibraryRef.current = list;
    setControlLibraryState(list);
    lsSave(LS_CONTROL_LIBRARY, list);
  }, []);
  const saveControlToLibrary = useCallback((control: Pick<Control, "title" | "description">, from: string) => {
    const { list, updated } = upsertLibraryControl(controlLibraryRef.current, libraryControlFromControl(control, from));
    persistControlLibrary(list);
    return updated;
  }, [persistControlLibrary]);
  const removeControlFromLibrary = useCallback((title: string) => {
    persistControlLibrary(removeLibraryControl(controlLibraryRef.current, title));
  }, [persistControlLibrary]);
  const clearControlLibrary = useCallback(() => {
    persistControlLibrary([]);
  }, [persistControlLibrary]);

  const lastProjectSaveError = useRef<string | null>(null);
  const reportProjectSaveFailure = useCallback((error: unknown) => {
    setSaveState("error");
    console.error("save failed", error);
    const message = persistenceErrorMessage("Project could not be saved", error);
    if (lastProjectSaveError.current !== message) {
      lastProjectSaveError.current = message;
      toast(message, "error");
    }
    return false;
  }, [toast]);
  const writeBrowserProject = useCallback((p: Project): boolean => {
    try {
      webStore().save(p);
      lastProjectSaveError.current = null;
      return true;
    } catch (error) {
      return reportProjectSaveFailure(error);
    }
  }, [reportProjectSaveFailure]);
  const writeProject = useCallback(async (raw: Project) => {
    // Storage-boundary stamp: a project that predates the per-project field
    // captures the FROZEN legacy default HERE, on its first write, so the
    // on-disk data always carries an explicit method and never re-rates when
    // the future-project default changes later. (Bare-legacy imports are
    // already stamped with the CURRENT default on the import path, so this
    // stamp is a no-op for them.) A project that already stores a method is
    // returned unchanged — the capture is written exactly once and stays
    // reproducible.
    const p = withFeasibilityMethod(raw, legacyFeasibilityMethodRef.current);
    if (isTauri()) {
      try {
        await invoke("save_project", { id: p.id, meta: projectMeta(p, feasibilityMethodRef.current), data: p });
        lastProjectSaveError.current = null;
        return true;
      } catch (e) {
        return reportProjectSaveFailure(e);
      }
    }
    return writeBrowserProject(p);
  }, [reportProjectSaveFailure, writeBrowserProject]);
  const projectSaves = useMemo(() => createProjectSaveCoordinator({
    write: writeProject,
    isDeleted: (id) => deletedIds.current.has(id),
    serialize: isTauri(),
    onSaveState: setSaveState,
  }), [writeProject]);
  const persistProject = projectSaves.save;

  useEffect(() => installProjectSaveLifecycle({
    target: window,
    nativeWindow: isTauri() ? getCurrentWindow() : undefined,
    flush: async () => {
      if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
      return projectSaves.flush();
    },
    flushSync: () => {
      if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
      return projectSaves.flushSync(writeBrowserProject);
    },
    onError: (error) => { reportProjectSaveFailure(error); },
  }), [projectSaves, writeBrowserProject, reportProjectSaveFailure]);

  const saveNow = useCallback(async () => {
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    const p = currentRef.current;
    if (!p) return;
    setSaveState("saving");
    projectSaves.markDirty(p);
    await projectSaves.flush();
    await refreshProjects();
  }, [projectSaves, refreshProjects]);

  const scheduleSave = useCallback(
    (next: Project) => {
      projectSaves.markDirty(next);
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        // Re-arming for a DIFFERENT project must not silently drop the armed
        // project's debounce: its edit is only in the coordinator's in-memory
        // dirty map (and this timer closure) until something writes it, and a
        // disk-reading reopen would hand back the stale copy. Flush it now.
        if (saveTimerProject.current && saveTimerProject.current !== next.id) void projectSaves.flush();
      }
      saveTimerProject.current = next.id;
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = null;
        saveTimerProject.current = null;
        void runScheduledSave(persistProject, setSaveState, next, (id) => deletedIds.current.has(id));
      }, 700);
    },
    [persistProject, projectSaves],
  );

  const { updateProject, undo, redo, clearHistory } = useMemo(
    () => createProjectMutators({
      currentRef, historyRef, redoBufferRef, applyCurrent, scheduleSave, syncHistoryFlags,
      isLocked: id => trashBusyIds.current.has(id),
    }),
    [scheduleSave, syncHistoryFlags, applyCurrent],
  );

  // The EFFECTIVE-method setter (see AppCtx). With a project open this is an
  // ordinary analytical edit: it goes through updateProject, so it is undoable,
  // autosaved, and — because every risk-derived number and the report
  // fingerprint are functions of the method — re-rating under the new method
  // invalidates any accepted narrative/approval recorded under the old one.
  // With nothing open there is no analysis to edit, so it means the same thing
  // the old app-global setter meant: change the device default future projects
  // capture.
  const setFeasibilityMethod = useCallback((m: FeasibilityMethod) => {
    if (!currentRef.current) {
      setDefaultFeasibilityMethod(m);
      return;
    }
    updateProject((p) => (feasibilityMethodOf(p, m) === m ? p : { ...p, feasibilityMethod: m }), "Feasibility method");
  }, [updateProject, setDefaultFeasibilityMethod]);

  const mutateProject = useCallback(
    (mutate: (p: Project) => void, label?: string) => mutateProjectVia(updateProject, mutate, label),
    [updateProject],
  );

  const updateCanvasSavedViews = useCallback(
    (transform: (views: CanvasSavedView[]) => CanvasSavedView[]) => {
      if (currentRef.current && trashBusyIds.current.has(currentRef.current.id)) return;
      commitCanvasSavedViewsVia({ currentRef, applyCurrent, scheduleSave }, transform);
    },
    [applyCurrent, scheduleSave],
  );

  const canvasCommandDispatcher = useMemo(
    () => createCanvasCommandDispatcher({ currentRef, updateProject }),
    [updateProject],
  );
  const previewCanvasCommand = useCallback(
    (command: SystemCanvasCommand) => canvasCommandDispatcher.preview(command),
    [canvasCommandDispatcher],
  );
  const executeCanvasCommand = useCallback(
    (command: SystemCanvasCommand, acceptedImpactKey?: string) =>
      canvasCommandDispatcher.execute(command, acceptedImpactKey),
    [canvasCommandDispatcher],
  );

  const importTeamApproval = useCallback(
    (text: string, expected: Project) => commitTeamApproval({ currentRef, settingsRef, applyCurrent, scheduleSave, isLocked: (id) => trashBusyIds.current.has(id) }, text, expected),
    [applyCurrent, scheduleSave],
  );

  const commitGovernance = useCallback(
    (fn: (project: Project) => Project) => {
      if (currentRef.current && trashBusyIds.current.has(currentRef.current.id)) throw new Error("Wait for the project to finish moving to Trash.");
      commitGovernanceVia({ currentRef, applyCurrent, scheduleSave }, fn);
    },
    [applyCurrent, scheduleSave],
  );

  const commitContinuousAssurance = useCallback(
    (fn: (project: Project) => Project, expectedProjectId?: string) => {
      if (currentRef.current && trashBusyIds.current.has(currentRef.current.id)) return false;
      return commitContinuousAssuranceVia({ currentRef, applyCurrent, scheduleSave }, fn, expectedProjectId);
    },
    [applyCurrent, scheduleSave],
  );

  // Automatic monitor runs: while oxTARA is open, active daily/weekly monitors whose cadence
  // has elapsed run on their own through the same sealed, permission-gated path as the manual
  // "Run now" button, each with a toast so nothing happens invisibly. Keys on `current?.id`
  // only — a run rewrites `current`, which must not retrigger this effect — and every read
  // goes through refs, so the interval and the delayed on-open check stay the only triggers.
  // Inert in the node test run (renderToStaticMarkup never runs effects) by construction.
  const runDueMonitorsRef = useRef<() => void>(() => {});
  runDueMonitorsRef.current = () => {
    const project = currentRef.current;
    if (!project?.continuousAssurance || !project.governance) return;
    if (settingsRef.current.monitorScheduling === false) return;
    const governance = project.governance;
    if (!governanceMemberCan(governance, governance.activeMemberId, "runMonitoring")) return;
    const due = dueAssuranceMonitors(continuousAssuranceStateOf(project), new Date().toISOString());
    for (const monitor of due) {
      try {
        const committed = commitContinuousAssurance((latest) => runAssuranceMonitor(latest, monitor.id, governance.activeMemberId), project.id);
        if (!committed) return;
        toast(`"${monitor.name}" monitor ran — check Continuous Operations`, "info");
      } catch {
        // A raced pause/delete between the due check and the run is not an error worth a toast.
      }
    }
  };
  useEffect(() => {
    if (typeof window === "undefined") return;
    const kick = setTimeout(() => runDueMonitorsRef.current(), 5_000);
    const interval = setInterval(() => runDueMonitorsRef.current(), 15 * 60 * 1000);
    return () => { clearTimeout(kick); clearInterval(interval); };
    // Re-arm only when the open project changes; runs themselves must not retrigger it.
  }, [current?.id]);

  const storedProjectExists = useCallback(async (id: string) => isTauri()
    ? invoke<boolean>("stored_project_exists", { id })
    : lsLoadProjects().some(project => project?.id === id), []);

  const loadProject = useCallback(async (id: string): Promise<Project | null> => {
    // Load-boundary stamp, mirroring writeProject: a legacy local project that
    // predates the per-project field captures the FROZEN legacy default the
    // moment it is read, so what the engineer sees (and what openProject
    // immediately re-persists below) is what the next save keeps — the default
    // it was last rated under, not whatever the future-project default is
    // today. Projects that already store a method pass through untouched.
    try {
      let stored: Project | null;
      if (isTauri()) {
        const result = await invoke<StoredLoadResult<Project>>("load_project", { id });
        if (result.recovered && result.warning) recordProjectRecovery(result.warning);
        notifyStorageWarning(result.warning, result.recovered);
        stored = result.data;
      } else {
        stored = webStore().load(id);
      }
      if (!stored) return null;
      const project = withFeasibilityMethod(ensureProtectedProjectState(stored), legacyFeasibilityMethodRef.current);
      notifyStorageWarning(continuousAssuranceLoadWarning(project));
      return project;
    } catch (error) {
      notifyStorageWarning(persistenceErrorMessage("Project could not be opened", error));
      return null;
    }
  }, [notifyStorageWarning, recordProjectRecovery]);

  const openProject = useCallback(async (id: string, review?: HomeReview) => {
    if (trashBusyIds.current.has(id)) return;
    // Sequence guard, same shape as refreshProjects': two rapid opens each await
    // IPC round-trips, and the older request resolving last must not reclaim the
    // workspace from the newer one -- later edits would then land in the wrong
    // analysis. Every later open/create/close invalidates earlier tokens.
    const seq = ++openSeq.current;
    const beforeRead = currentRef.current;
    // Flush before loading: loadProject reads from disk, and any edit still
    // inside its autosave debounce (or superseded out of the timer) exists
    // only in the coordinator's dirty map until it is written. Without this,
    // reopening a project seconds after an edit handed back the stale disk
    // copy, and the next edit built on it would overwrite the newer dirty
    // snapshot when it eventually flushed.
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
      saveTimerProject.current = null;
    }
    if (!await projectSaves.flush()) return;
    if (seq !== openSeq.current) return;
    // The next Home visit must include edits just flushed from other projects,
    // not the metadata captured before their autosave debounce completed.
    await refreshProjects();
    if (seq !== openSeq.current) return;
    const stored = await loadProject(id);
    if (seq !== openSeq.current) return;
    if (!stored || trashBusyIds.current.has(id) || deletedIds.current.has(id)) return;
    const live = currentRef.current;
    // A same-project edit can finish while native storage is returning an
    // earlier revision. Its own save owns persistence, even if already flushed.
    const editedDuringRead = live?.id === id && live !== beforeRead;
    const p = editedDuringRead ? live : stored;
    if (!editedDuringRead) {
      const hasHistory = historyRef.current.canUndo() || historyRef.current.canRedo();
      if (hasHistory && (live?.id !== id || canonicalJson(live) !== canonicalJson(stored))) clearHistory();
      applyCurrent(stored);
      // Opening older data also persists additive storage migrations.
      void persistProject(stored);
    }
    if (review === "impact") {
      const first = incompleteDamageScenarios(p).next().value;
      setPendingSelection(first ? { ...damageSearchHit(p, first.item, first.asset, first.damage), intent: "assessment" } : null);
      if (!first) toast("All recorded damage scenarios have complete impact ratings.", "info");
    } else if (review) {
      const rows = buildRiskRegister(p, legacyFeasibilityMethodRef.current);
      const [row] = filterRiskRegister(rows, "", review);
      setPendingSelection(row ? { ...row.target, intent: review } : null);
      if (!row) toast({
        treatment: "This analysis has no pending treatment decisions.",
        assessment: "This analysis has no incomplete threat assessments.",
        "initial-above": "This analysis has no initial risks above threshold.",
        "priority-scenarios": "This analysis has no fully assessed high or critical scenarios.",
        "residual-review": "This analysis has no recorded decisions awaiting a residual risk result.",
        "residual-above": "This analysis has no recorded residual risks above threshold.",
      }[review], "info");
    } else {
      setPendingSelection(null);
    }
    setView("tara");
  }, [loadProject, clearHistory, applyCurrent, persistProject, projectSaves, refreshProjects, setPendingSelection, toast]);

  const importProject = useCallback(
    (incoming: Project): Promise<Project | null> => {
      if (trashBusyIds.current.has(incoming.id)) {
        toast("Wait for the pending project operation to finish.", "error");
        return Promise.resolve(null);
      }
      // Hold the same lifecycle lock through replacement. An import already in
      // flight must not reopen an ID after a concurrent move archived it.
      const seq = ++openSeq.current;
      trashBusyIds.current.add(incoming.id);
      return importProjectVia(
        {
          saveTimer, currentRef, deletedIds,
          clearTimer: (id) => window.clearTimeout(id),
          captureFeasibilityMethod: (project) => withFeasibilityMethod(project, feasibilityMethodRef.current),
          validatePrepared: project => validateImportedProject(project, "working-copy"),
          persistProject, refreshProjects, clearHistory, applyCurrent, setView,
          shouldOpen: () => seq === openSeq.current,
          finishReplacement: (project) => { void persistProject(project); },
        },
        incoming,
      ).finally(() => { trashBusyIds.current.delete(incoming.id); });
    },
    [persistProject, refreshProjects, clearHistory, applyCurrent, toast],
  );

  const closeProject = useCallback(async () => {
    // Invalidate any open still in flight: it must not re-apply its project
    // after the user has already left the workspace.
    const seq = ++openSeq.current;
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
      saveTimerProject.current = null;
    }
    if (!await projectSaves.flush() || seq !== openSeq.current) return;
    clearHistory();
    applyCurrent(null);
    setView("dashboard");
    await refreshProjects();
  }, [projectSaves, refreshProjects, clearHistory, applyCurrent]);

  const createProject = useCallback(
    async (data: { name: string; vehicleType: string; description: string; template?: "gateway-training" }) => {
      // Same sequence discipline as openProject: if the user opened or created
      // another analysis while this first save was in flight, the newer action
      // wins and this one must not reclaim the workspace.
      const seq = ++openSeq.current;
      // Capture the device default NOW: the project owns its aggregation
      // method from its first save, and later default changes never re-rate
      // it. Same eager-ref read as writeProject — createProject can race a
      // same-tick setDefaultFeasibilityMethod.
      const blank = newProject({ name: data.name, vehicleType: data.vehicleType, description: data.description, feasibilityMethod: feasibilityMethodRef.current });
      const p = data.template === "gateway-training"
        ? populateGatewayTraining(blank)
        : applyDefaultRiskModel(ensureProtectedProjectState(blank), defaultRiskModelRef.current);
      // Save the analysis being left before creating its replacement workspace.
      // Keep it open on failure, and do not publish stale portfolio counts.
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
        saveTimerProject.current = null;
      }
      if (!await projectSaves.flush()) return null;
      if (seq !== openSeq.current) return null;
      if (!await persistProject(p)) return null;
      if (seq !== openSeq.current) return null;
      await refreshProjects();
      if (seq !== openSeq.current) return null;
      clearHistory();
      applyCurrent(p);
      setView("tara");
      return p;
    },
    [persistProject, refreshProjects, clearHistory, applyCurrent, projectSaves],
  );

  const listTrashedProjects = useCallback(async (): Promise<TrashListing> => {
    return isTauri() ? invoke<TrashListing>("list_trashed_projects") : createBrowserTrash(localStorage).list();
  }, []);

  const deleteProject = useCallback(
    async (id: string) => {
      if (trashBusyIds.current.has(id)) return false;
      // Freeze this project's edits before the flush, but do not mark it deleted:
      // doing that first would discard the latest dirty revision instead of archiving it.
      trashBusyIds.current.add(id);
      if (saveTimer.current && saveTimerProject.current === id) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
        saveTimerProject.current = null;
      }
      try {
        if (!await projectSaves.flush()) return false;
        deletedIds.current.add(id);
        const entryId = uid("trash");
        const deletedAt = Date.now();
        if (isTauri()) await invoke("trash_project", { id, entryId, deletedAt });
        else createBrowserTrash(localStorage).archive(id, entryId, deletedAt);
        if (currentRef.current?.id === id) {
          clearHistory();
          applyCurrent(null);
          setView("dashboard");
        }
        await refreshProjects();
        return true;
      } catch (error) {
        deletedIds.current.delete(id);
        toast(persistenceErrorMessage("Project could not be moved to Trash", error), "error");
        await refreshProjects();
        return false;
      } finally {
        trashBusyIds.current.delete(id);
      }
    },
    [projectSaves, refreshProjects, clearHistory, applyCurrent, toast],
  );

  const trashEntryBusy = useRef(new Set<string>());
  const restoreTrashedProject = useCallback(async (entryId: string): Promise<boolean> => {
    if (trashEntryBusy.current.has(entryId)) return false;
    trashEntryBusy.current.add(entryId);
    let projectId: string | undefined;
    try {
      const entry = (await listTrashedProjects()).entries.find(candidate => candidate.entryId === entryId);
      if (!entry) throw new Error("Trash entry could not be read. Refresh Trash and try again.");
      if (trashBusyIds.current.has(entry.projectId)) return false;
      projectId = entry.projectId;
      trashBusyIds.current.add(projectId);
      // Deletion already drained/cancelled all old saves. A restored ID must be
      // writable again, including when only archive cleanup fails after restore.
      deletedIds.current.delete(projectId);
      if (isTauri()) await invoke("restore_trashed_project", { entryId });
      else createBrowserTrash(localStorage).restore(entryId);
      return true;
    } catch (error) {
      toast(persistenceErrorMessage("Project could not be restored", error), "error");
      return false;
    } finally {
      if (projectId) trashBusyIds.current.delete(projectId);
      trashEntryBusy.current.delete(entryId);
      await refreshProjects();
    }
  }, [listTrashedProjects, refreshProjects, toast]);

  const purgeTrashedProject = useCallback(async (entryId: string): Promise<boolean> => {
    if (trashEntryBusy.current.has(entryId)) return false;
    trashEntryBusy.current.add(entryId);
    try {
      if (isTauri()) await invoke("purge_trashed_project", { entryId });
      else createBrowserTrash(localStorage).purge(entryId);
      return true;
    } catch (error) {
      toast(persistenceErrorMessage("Trash entry could not be deleted", error), "error");
      return false;
    } finally { trashEntryBusy.current.delete(entryId); }
  }, [toast]);

  const ctx: AppCtx = {
    view, setView: navigate, openSection,
    initialSection: typeof route !== "string" && route.projectId === current?.id ? route.section : undefined,
    ...listing, projectRecoveries, acknowledgeProjectRecoveries: () => setProjectRecoveries([]), refreshProjects, storedProjectExists,
    current, openProject, closeProject, createProject, defaultRiskModel, setDefaultRiskModel, controlLibrary, saveControlToLibrary, removeControlFromLibrary, clearControlLibrary, deleteProject, listTrashedProjects, restoreTrashedProject, purgeTrashedProject, loadProject, importProject,
    updateProject, updateCanvasSavedViews, previewCanvasCommand, executeCanvasCommand, mutateProject, importTeamApproval, commitGovernance, commitContinuousAssurance, undo, redo, canUndo, canRedo, saveNow, saveState,
    settings, updateSettings, saveSettingsNow,
    // Effective method of the open project (its stored method, falling back to
    // the device default — stamped at load/save, so in practice always stored),
    // or the device default when nothing is open. Reading it from `current`
    // here re-derives on every assignment to `current`, including undo/redo of
    // a feasibility-method edit.
    feasibilityMethod: feasibilityMethodOf(current, feasibilityMethod),
    setFeasibilityMethod,
    defaultFeasibilityMethod: feasibilityMethod,
    setDefaultFeasibilityMethod,
    theme, setTheme, density, setDensity,
    toasts, toast,
    assistantOpen, setAssistantOpen,
    overlay, openOverlay, closeOverlay,
    pendingSelection, setPendingSelection, consumePendingSelection,
  };

  return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>;
}
