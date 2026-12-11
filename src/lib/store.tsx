import { commitTeamApproval } from "./team-approval-commit";
// oxTARA — app state store with Tauri persistence (web fallback for plain vite dev)
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createProjectSaveCoordinator, installProjectSaveLifecycle } from "./project-autosave";
import type { AiSettings, CanvasSavedView, Control, FeasibilityMethod, Project, RiskModel } from "./types";
import { LS_CONTROL_LIBRARY, dedupeLibraryControls, libraryControlFromControl, removeLibraryControl, sanitizeLibraryControl, upsertLibraryControl, type LibraryControl } from "./control-library";
import { incompleteDamageScenarios, newProject, projectMeta } from "./engine";
import { buildRiskRegister, filterRiskRegister } from "./risk-register";
import { DEFAULT_NEW_ANALYSIS_METHOD, feasibilityMethodOf, legacyImportMethod, withFeasibilityMethod } from "./feasibility-method";
import { validateImportedProject } from "./project-validate";
import { createHistory, type History } from "./history";
import type { SystemCanvasCommand } from "./tara-canvas-commands";
import { DEFAULT_AI_SETTINGS, normalizeAiSettings, settingsWithoutPersistedSecrets } from "./providers";
import { applyAppearance, readCachedAppearance, DEFAULT_DENSITY, DEFAULT_THEME, type DensityPreference, type ThemePreference } from "./theme";
import { canonicalJson, governanceMemberCan } from "./governance";
import { applyDefaultRiskModel, validateRiskModel } from "./risk-model";
import { continuousAssuranceStateOf } from "./continuous-assurance";
import { runAssuranceMonitor } from "./continuous-operations";
import { dueAssuranceMonitors } from "./monitor-scheduler";
import { damageSearchHit, type SearchHit } from "./search";
import { populateGatewayTraining } from "./training-example";
import { createBrowserTrash, type TrashListing } from "./project-trash";
import { uid } from "./uid";
import {
  AppContext,
  isTauri,
  sectionViews,
  type AppCtx,
  type HomeReview,
  type OverlayId,
  type SaveState,
  type Toast,
  type ToastKind,
  type ToastOptions,
  type WorkspaceRoute,
  type WorkspaceSection,
} from "./store-context";
import {
  capturedLegacyMethod,
  commitCanvasSavedViewsVia,
  commitContinuousAssuranceVia,
  commitGovernanceVia,
  continuousAssuranceLoadWarning,
  createCanvasCommandDispatcher,
  createOverlayMutators,
  createPendingSelectionMutators,
  createProjectMutators,
  createSettingsWriteQueue,
  deriveProjectMetas,
  ensureProtectedProjectState,
  importProjectVia,
  LS_METHOD,
  mergeAppearance,
  mutateProjectVia,
  persistenceErrorMessage,
  rebaseLoadedSettings,
  restoreFocusVia,
  runScheduledSave,
  type Focusable,
} from "./store-helpers";

interface StoredLoadResult<T> {
  data: T;
  recovered: boolean;
  warning?: string;
}

interface StoredProjectList {
  projects: Project[];
  warnings: string[];
}

const LS_PROJECTS = "tara-agent.projects.v1";
const LS_SETTINGS = "tara-agent.settings.v1";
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
  // Default for NEW analyses: attackPotential (ISO/SAE 21434 Annex G's own approach).
  // LS_METHOD is written only by an explicit choice, so an absent key means "never
  // chose" and gets the new default; a stored value (including an explicit "average")
  // is kept. Legacy projects do NOT follow this default: they resolve through
  // legacyFeasibilityMethodRef, which falls back to LEGACY_FEASIBILITY_METHOD
  // ("average") when no pre-upgrade choice exists, so no existing analysis re-rates.
  // Why not `max`: `max` discards four of the five ISO/SAE 21434 metrics and
  // saturates -- roughly a third of template attack paths rate 5 under it, which
  // destroys the discrimination the risk matrix exists to provide. Averaging is
  // monotonic in the Annex G sum, so it preserves that ordering. `max` stays
  // available as a deliberately conservative posture (5 = easy to mount, so the
  // maximum is the most pessimistic reading), and an explicitly stored choice is
  // never overwritten -- LS_METHOD is only ever written by setDefaultFeasibilityMethod
  // below, so this default reaches exactly the installs that never chose.
  const [feasibilityMethod, setFeasibilityMethodState] = useState<FeasibilityMethod>(() =>
    lsLoad<FeasibilityMethod>(LS_METHOD, DEFAULT_NEW_ANALYSIS_METHOD),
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
  // New-project creation deliberately uses feasibilityMethodRef instead. A
  // bare-legacy IMPORT uses legacyImportMethod: the device's explicit choice if
  // one was made, otherwise the legacy default, never the new-analysis default.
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

  // Plain toasts expire on a store timer. A toast carrying an action is NOT
  // timed here: ToastHost owns its (longer, hover/focus-pausable) timer so a
  // keyboard or pointer user reaching for the button is never raced (WCAG 2.2.1).
  const dismissToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);
  const toast = useCallback((msg: string, kind: ToastKind = "info", options?: ToastOptions) => {
    const id = toastId.current++;
    setToasts((t) => [...t, { id, kind, msg, ...(options?.action ? { action: options.action } : {}) }]);
    if (options?.action) return;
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
    // already stamped on the import path via legacyImportMethod, so this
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

  const undoMark = useCallback(() => historyRef.current.topId(), []);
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
        toast(`"${monitor.name}" monitor ran — check Product assurance > Operations`, "info");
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
          // A file stating no method keeps the old default unless this device has an
          // explicit choice (see legacyImportMethod); never the new-analysis default.
          captureFeasibilityMethod: (project) => withFeasibilityMethod(project, legacyImportMethod(lsLoad<unknown>(LS_METHOD, null))),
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
    updateProject, updateCanvasSavedViews, previewCanvasCommand, executeCanvasCommand, mutateProject, importTeamApproval, commitGovernance, commitContinuousAssurance, undo, redo, undoMark, canUndo, canRedo, saveNow, saveState,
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
    toasts, toast, dismissToast,
    assistantOpen, setAssistantOpen,
    overlay, openOverlay, closeOverlay,
    pendingSelection, setPendingSelection, consumePendingSelection,
  };

  return <AppContext.Provider value={ctx}>{children}</AppContext.Provider>;
}
