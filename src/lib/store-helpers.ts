// oxTARA — pure helpers, mutators, and storage-boundary functions for store.tsx
import type { AiSettings, CanvasSavedView, FeasibilityMethod, Project, ProjectMeta } from "./types";
import { projectMeta } from "./engine";
import { feasibilityMethodOf, isFeasibilityMethod, LEGACY_FEASIBILITY_METHOD } from "./feasibility-method";
import type { History } from "./history";
import { assertGovernanceTransition, ensureProjectGovernance } from "./governance";
import {
  assertContinuousAssuranceTransition,
  ensureProjectContinuousAssurance,
  verifyContinuousAssuranceHistory,
  type ContinuousAssuranceVerification,
} from "./continuous-assurance";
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
import type { SearchHit } from "./search";
import type { AssetRecordSelection, OverlayId, SaveState, View } from "./store-context";

export const LS_METHOD = "tara-agent.method.v1";
// One-time freeze of the device default as it stood when the per-project
// feasibility field shipped — see capturedLegacyMethod.
const LS_METHOD_CAPTURE = "tara-agent.method-capture.v1";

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
  const value = isFeasibilityMethod(priorDefault) ? priorDefault : LEGACY_FEASIBILITY_METHOD;
  write(LS_METHOD_CAPTURE, value);
  return value;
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

export interface ProjectMutationPorts {
  currentRef: { current: Project | null };
  historyRef: { current: History };
  redoBufferRef: { current: Project[] };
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
    ports.historyRef.current.push(() => analysisSnapshot(prev), label, Date.now());
    ports.redoBufferRef.current = [];
    ports.syncHistoryFlags();
    const next = withRecordRefs(resolvePendingControls(fn(prev)));
    next.teamApprovals = prev.teamApprovals;
    if (prev.governance) next.governance = prev.governance;
    if (prev.continuousAssurance) next.continuousAssurance = prev.continuousAssurance;
    next.updatedAt = new Date().toISOString();
    ports.applyCurrent(next);
    ports.scheduleSave(next);
  }

  function undo(): string | undefined {
    if (ports.currentRef.current && ports.isLocked?.(ports.currentRef.current.id)) return undefined;
    const entry = ports.historyRef.current.undo();
    if (!entry) { ports.syncHistoryFlags(); return undefined; }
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

  function clearHistory(): void {
    ports.historyRef.current.clear();
    ports.redoBufferRef.current = [];
    ports.syncHistoryFlags();
  }

  return { updateProject, undo, redo, clearHistory };
}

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
  if (expectedProjectId !== undefined && previous.id !== expectedProjectId) return false;
  const raw = { ...fn(previous), teamApprovals: previous.teamApprovals };
  assertContinuousAssuranceTransition(previous, raw);
  if (previous.governance || raw.governance) assertGovernanceTransition(previous, raw);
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

export interface ImportProjectPorts {
  saveTimer: { current: number | null };
  currentRef: { current: Project | null };
  deletedIds: { current: Set<string> };
  clearTimer: (id: number) => void;
  captureFeasibilityMethod: (p: Project) => Project;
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
  if (ports.saveTimer.current && ports.currentRef.current?.id === incoming.id) {
    ports.clearTimer(ports.saveTimer.current);
    ports.saveTimer.current = null;
  }
  ports.finishReplacement(p);
  const shouldOpen = ports.shouldOpen();
  if (shouldOpen || ports.currentRef.current?.id === p.id) {
    ports.clearHistory();
    ports.applyCurrent(p);
  }
  if (shouldOpen) ports.setView("tara");
  return p;
}

export interface Focusable { focus(): void; readonly isConnected?: boolean }

export function restoreFocusVia(
  defer: (run: () => void) => void,
  opener: Focusable | null,
  fallback: () => Focusable | null,
): void {
  defer(() => {
    if (opener && opener.isConnected !== false) {
      opener.focus();
      return;
    }
    fallback()?.focus();
  });
}

export interface OverlayMutationPorts {
  overlayRef: { current: OverlayId | null };
  openerRef: { current: Focusable | null };
  getActiveElement: () => Focusable | null;
  setOverlay: (next: OverlayId | null) => void;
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
    if (ports.overlayRef.current === null) return;
    ports.setOverlay(null);
    const opener = ports.openerRef.current;
    ports.openerRef.current = null;
    ports.restoreFocus(opener);
  }

  return { openOverlay, closeOverlay };
}

export interface PendingSelectionPorts {
  pendingRef: { current: SearchHit | null };
  setPending: (next: SearchHit | null) => void;
}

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

export function resolveTaraSelectionOnEffect(
  pending: SearchHit | null,
  projectChanged: boolean,
  firstItemId: string | null,
): { itemId: string | null; assetId: string | null } | null {
  if (pending) return { itemId: pending.itemId ?? firstItemId, assetId: pending.assetId ?? null };
  if (projectChanged) return { itemId: firstItemId, assetId: null };
  return null;
}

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

export function deriveProjectMetas(
  all: Project[],
  method: FeasibilityMethod,
  onFailure?: (project: Project, error: unknown) => void,
): ProjectMeta[] {
  return all
    .flatMap((p) => {
      try {
        return [projectMeta(ensureProtectedProjectState(p), feasibilityMethodOf(p, method))];
      } catch (e) {
        console.error("skipping a project whose meta could not be derived", e);
        onFailure?.(p, e);
        return [];
      }
    })
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function createSettingsWriteQueue(write: (next: AiSettings) => Promise<AiSettings | null>) {
  let baseline: AiSettings | null = null;
  let tail: Promise<AiSettings | null> = Promise.resolve(null);
  let markReady!: () => void;
  const ready = new Promise<void>((resolve) => { markReady = resolve; });
  return {
    setBaseline(state: AiSettings): void { baseline = state; },
    markReady(): void { markReady(); },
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

export function rebaseLoadedSettings(normalized: AiSettings, patches: Partial<AiSettings>[]): AiSettings {
  return patches.reduce<AiSettings>((acc, patch) => ({ ...acc, ...patch }), normalized);
}
