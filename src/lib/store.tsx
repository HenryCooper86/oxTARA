// TARA Agent — app state store with Tauri persistence (web fallback for plain vite dev)
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AiSettings, FeasibilityMethod, Project, ProjectMeta } from "./types";
import { newProject, projectMeta } from "./engine";
import { createHistory, type History } from "./history";
import { DEFAULT_AI_SETTINGS, normalizeAiSettings } from "./providers";
import { applyAppearance, DEFAULT_DENSITY, DEFAULT_THEME, type DensityPreference, type ThemePreference } from "./theme";

export type View = "dashboard" | "tara" | "architecture" | "safety" | "assurance" | "library" | "reports" | "settings";
export type SaveState = "idle" | "saving" | "saved" | "error";
export type ToastKind = "info" | "success" | "error";
// The command palette, global search and the shortcut reference sheet --
// see OverlayHost.tsx, which is the sole renderer of whichever one of these
// is active.
export type OverlayId = "palette" | "search" | "shortcuts";

export interface Toast { id: number; kind: ToastKind; msg: string }

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const LS_PROJECTS = "tara-agent.projects.v1";
const LS_SETTINGS = "tara-agent.settings.v1";
const LS_METHOD = "tara-agent.method.v1";

function lsLoad<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function lsSave(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
}

interface AppCtx {
  view: View;
  setView: (v: View) => void;
  projects: ProjectMeta[];
  refreshProjects: () => Promise<void>;
  current: Project | null;
  openProject: (id: string) => Promise<void>;
  closeProject: () => void;
  createProject: (data: { name: string; vehicleType: string; description: string }) => Promise<Project>;
  deleteProject: (id: string) => Promise<void>;
  updateProject: (fn: (p: Project) => Project, label?: string) => void;
  mutateProject: (mutate: (p: Project) => void) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  saveNow: () => Promise<void>;
  saveState: SaveState;
  settings: AiSettings;
  updateSettings: (s: Partial<AiSettings>) => void;
  saveSettingsNow: () => Promise<void>;
  feasibilityMethod: FeasibilityMethod;
  setFeasibilityMethod: (m: FeasibilityMethod) => void;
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

/**
 * The core of updateProject/undo/redo, factored out for the same reason as
 * mergeAppearance above: it's directly unit-testable without mounting
 * AppProvider. That matters more here than it did for mergeAppearance --
 * this project's tests run under vitest's "node" environment (see
 * vitest.config.ts) with no jsdom/happy-dom dependency, so there is no DOM
 * to mount a real React tree against at all.
 *
 * `ports` is exactly what these functions close over in AppProvider: refs
 * for the live project, its history, and the redo buffer (see below); the
 * real `setCurrent` state setter; a callback that (re)schedules the
 * debounced autosave; and a callback that refreshes the canUndo/canRedo
 * state React re-renders on. A test can substitute plain objects and
 * functions for all of these -- including a `setCurrent` stand-in that,
 * unlike React's, can be told to invoke the updater it receives more than
 * once. That's what lets store.test.ts prove the placement below matters,
 * and it has to prove it that way rather than by relying on
 * React.StrictMode (src/main.tsx) to demonstrate the failure: StrictMode's
 * two invocations of a state updater are synchronous, carry the same label,
 * and land in the same millisecond, so history.ts's own 500ms coalescing
 * window collapses them into one entry regardless of where the push lives
 * -- a naive implementation would pass in development by accident, not by
 * correctness. The real reason the push has to live outside the updater is
 * not "StrictMode only double-invokes in development": React does not
 * promise a function passed to a state setter runs exactly once even in
 * production (React 19 evaluates it eagerly at dispatch and can evaluate it
 * again during render), so a side effect placed inside one is unsound in
 * principle, not merely a development-mode inconvenience. Here the push
 * happens in updateProject itself, synchronously, before setCurrent is ever
 * called -- never inside the updater -- so it runs exactly once no matter
 * how many times React invokes what it was handed, a guarantee that does
 * not depend on coalescing, StrictMode, or any other incidental property to
 * hold.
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
  // For updateProject's functional-updater form only (see below) -- React
  // supplies the true, queued prevState there regardless of ref timing, so
  // that path is intentionally exempt from the applyCurrent rule below and
  // stays backstopped by the render-body assignment at AppProvider's
  // `currentRef.current = current;`.
  setCurrent: (next: Project | null | ((prev: Project | null) => Project | null)) => void;
  // The *only* sanctioned way to assign a plain (non-updater) value to
  // `current`: it must also write currentRef.current in the same call, so
  // the ref is never behind React's queued state -- not even for one
  // microtask. A convention of "remember to also assign the ref" at each
  // call site is exactly the kind of thing that rots when a future call
  // site is added; routing every direct assignment through one function
  // makes it structurally impossible to forget instead. See AppProvider's
  // `applyCurrent` for the implementation, and store.test.ts's source-level
  // guard, which asserts no other direct setCurrent(...) call for the
  // current project exists in store.tsx.
  applyCurrent: (next: Project | null) => void;
  scheduleSave: (next: Project) => void;
  syncHistoryFlags: () => void;
}

const DEFAULT_EDIT_LABEL = "Edit";

export function createProjectMutators(ports: ProjectMutationPorts) {
  function updateProject(fn: (p: Project) => Project, label: string = DEFAULT_EDIT_LABEL): void {
    const prev = ports.currentRef.current;
    if (!prev) return;
    // Snapshot *before* the change, outside the setCurrent updater -- see
    // the ProjectMutationPorts comment above for why that placement is load
    // bearing.
    ports.historyRef.current.push(structuredClone(prev), label, Date.now());
    // Any new change invalidates redo, same as history.push does to its own
    // redoStack -- keep the two in lockstep.
    ports.redoBufferRef.current = [];
    ports.syncHistoryFlags();
    ports.setCurrent((prevState) => {
      if (!prevState) return prevState;
      const next = fn(prevState);
      next.updatedAt = new Date().toISOString();
      ports.scheduleSave(next);
      return next;
    });
  }

  // undo/redo restore by calling setCurrent directly, bypassing
  // updateProject entirely, so the restore is never itself pushed as a new
  // history entry. They still need to schedule the autosave, same as any
  // other change to `current`.
  function undo(): void {
    const entry = ports.historyRef.current.undo();
    if (!entry) { ports.syncHistoryFlags(); return; }
    // Stash what's about to be overwritten so a later redo() can bring it
    // back -- see the ProjectMutationPorts comment for why history.ts alone
    // can't hold onto this.
    const displaced = ports.currentRef.current;
    if (displaced) ports.redoBufferRef.current.push(displaced);
    ports.syncHistoryFlags();
    ports.applyCurrent(entry.snapshot);
    ports.scheduleSave(entry.snapshot);
  }

  function redo(): void {
    // Called for its bookkeeping side effect (moving the entry back onto
    // history's undo stack, so a further undo() still works correctly) --
    // its returned snapshot is deliberately not what's restored below.
    const entry = ports.historyRef.current.redo();
    if (!entry) { ports.syncHistoryFlags(); return; }
    const restored = ports.redoBufferRef.current.pop();
    ports.syncHistoryFlags();
    if (restored === undefined) return;
    ports.applyCurrent(restored);
    ports.scheduleSave(restored);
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

/** Anything `createOverlayMutators` can hand focus back to. Real callers pass
 *  an `HTMLElement`; kept this narrow (not `HTMLElement` itself) so a test
 *  harness can substitute a plain `{ focus() {} }` object with no DOM at all. */
export interface Focusable { focus(): void }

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
    opener?.focus();
  }

  return { openOverlay, closeOverlay };
}

// ---- web fallback (plain browser dev): store projects in localStorage ----
function webStore() {
  return {
    list: (): ProjectMeta[] => {
      const all = lsLoad<Project[]>(LS_PROJECTS, []);
      return all
        .map((p) => projectMeta(p))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    },
    load: (id: string): Project | null => {
      const all = lsLoad<Project[]>(LS_PROJECTS, []);
      return all.find((p) => p.id === id) ?? null;
    },
    save: (p: Project) => {
      const all = lsLoad<Project[]>(LS_PROJECTS, []);
      const idx = all.findIndex((x) => x.id === p.id);
      if (idx >= 0) all[idx] = p;
      else all.push(p);
      lsSave(LS_PROJECTS, all);
    },
    remove: (id: string) => {
      lsSave(LS_PROJECTS, lsLoad<Project[]>(LS_PROJECTS, []).filter((x) => x.id !== id));
    },
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [view, setView] = useState<View>("dashboard");
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [current, setCurrent] = useState<Project | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [settings, setSettings] = useState<AiSettings>(() =>
    isTauri() ? DEFAULT_AI_SETTINGS : normalizeAiSettings(lsLoad<unknown>(LS_SETTINGS, DEFAULT_AI_SETTINGS)),
  );
  // Mirrors `settings` on every render (same pattern as `currentRef` below) so
  // setTheme/setDensity can read the latest value synchronously without making
  // saveSettingsNow/persistSettings a dependency that changes on every keystroke.
  // `settingsRef` is the in-memory value — including any provider/routing/prompt/
  // apiKey edits staged via updateSettings but not yet Saved. `persistedRef` is the
  // last value actually written to disk (localStorage + Tauri); see persistSettings
  // and setTheme/setDensity below for why the two must stay separate.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const persistedRef = useRef(settings);
  const theme = settings.theme ?? DEFAULT_THEME;
  const density = settings.density ?? DEFAULT_DENSITY;

  useEffect(() => { applyAppearance(theme, density); }, [theme, density]);

  const [feasibilityMethod, setFeasibilityMethodState] = useState<FeasibilityMethod>(() =>
    lsLoad<FeasibilityMethod>(LS_METHOD, "max"),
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
      }),
    [],
  );
  // Mirrors `current` on every render, same pattern as `settingsRef` above --
  // but createProjectMutators also reads this ref *between* renders (see
  // ProjectMutationPorts), where this line alone hasn't run yet. Without
  // applyCurrent below keeping it in sync eagerly too, an `await` inside
  // createProject followed synchronously by mutateProject (Dashboard.tsx's
  // "load sample project") would read a stale ref: with nothing open, the
  // guard in updateProject would wrongly treat the just-created project as
  // "no project" and silently drop the seeding; with a project already
  // open, it would push *that* project's snapshot into the history the new
  // project just inherited, so an undo on the brand-new project would
  // restore the old one.
  const currentRef = useRef<Project | null>(null);
  currentRef.current = current;
  // The single sanctioned way to assign `current` outside of updateProject's
  // functional-updater form (which stays backstopped by the render-body
  // assignment just above): every direct setCurrent(...) call for the
  // current project -- openProject, closeProject, createProject,
  // deleteProject, and undo/redo inside createProjectMutators -- goes
  // through this, never `setCurrent` directly, so the ref can never lag the
  // queued state, not even for one microtask. A rule that has to be
  // remembered separately at each call site is exactly the kind of thing
  // that rots when a future call site (a project-import path, a
  // revert-to-revision, anything) is added without it; routing every
  // assignment through one function makes that structurally impossible
  // instead of merely documented. store.test.ts has a source-level guard
  // asserting no other direct setCurrent(...) call for the current project
  // exists in this file.
  const applyCurrent = useCallback((next: Project | null) => {
    currentRef.current = next;
    setCurrent(next);
  }, []);
  const saveTimer = useRef<number | null>(null);
  const toastId = useRef(1);
  const historyRef = useRef<History>(createHistory());
  const redoBufferRef = useRef<Project[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyRef.current.canUndo());
    setCanRedo(historyRef.current.canRedo());
  }, []);

  const toast = useCallback((msg: string, kind: ToastKind = "info") => {
    const id = toastId.current++;
    setToasts((t) => [...t, { id, kind, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const refreshProjects = useCallback(async () => {
    if (isTauri()) {
      try {
        const list = await invoke<ProjectMeta[]>("list_projects");
        setProjects(list);
        return;
      } catch { /* fall through to web */ }
    }
    setProjects(webStore().list());
  }, []);

  useEffect(() => {
    if (isTauri()) {
      invoke<unknown>("load_settings")
        .then((s) => {
          const normalized = normalizeAiSettings(s);
          setSettings(normalized);
          // The initial `settings` state is a placeholder default until this resolves
          // (see the useState initializer above) — persistedRef must track the real
          // loaded baseline once it arrives, or the first setTheme/setDensity call
          // would persist DEFAULT_AI_SETTINGS instead of what's actually on disk.
          persistedRef.current = normalized;
        })
        .catch(() => { /* keep defaults */ });
    }
    void refreshProjects();
  }, [refreshProjects]);

  const persistSettings = useCallback(async (next: AiSettings) => {
    persistedRef.current = next;
    lsSave(LS_SETTINGS, next);
    if (isTauri()) {
      try { await invoke("save_settings", { settings: next }); } catch { /* ignore */ }
    }
  }, []);

  const saveSettingsNow = useCallback(async () => {
    await persistSettings(settingsRef.current);
  }, [persistSettings]);

  const updateSettings = useCallback((s: Partial<AiSettings>) => {
    setSettings((prev) => ({ ...prev, ...s }));
  }, []);

  // Theme and density persist immediately, the same way setFeasibilityMethod does
  // below — unlike the rest of AiSettings (providers, routing, prompt, apiKey),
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
    const { memory, disk } = mergeAppearance(persistedRef.current, settingsRef.current, "theme", next);
    setSettings(memory);
    void persistSettings(disk);
  }, [persistSettings]);

  const setDensity = useCallback((next: DensityPreference) => {
    const { memory, disk } = mergeAppearance(persistedRef.current, settingsRef.current, "density", next);
    setSettings(memory);
    void persistSettings(disk);
  }, [persistSettings]);

  useEffect(() => {
    if (theme !== "system" || typeof window === "undefined") return;
    const query = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyAppearance("system", density);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [theme, density]);

  const setFeasibilityMethod = useCallback((m: FeasibilityMethod) => {
    setFeasibilityMethodState(m);
    lsSave(LS_METHOD, m);
  }, []);

  const persistProject = useCallback(async (p: Project) => {
    if (isTauri()) {
      try {
        await invoke("save_project", { id: p.id, meta: projectMeta(p), data: p });
        setSaveState("saved");
        return;
      } catch (e) {
        setSaveState("error");
        console.error("save failed", e);
        return;
      }
    }
    webStore().save(p);
    setSaveState("saved");
  }, []);

  const saveNow = useCallback(async () => {
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    const p = currentRef.current;
    if (!p) return;
    setSaveState("saving");
    await persistProject(p);
    await refreshProjects();
  }, [persistProject, refreshProjects]);

  const scheduleSave = useCallback(
    (next: Project) => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        setSaveState("saving");
        void persistProject(next).then(() => setSaveState("saved"));
      }, 700);
    },
    [persistProject],
  );

  const { updateProject, undo, redo, clearHistory } = useMemo(
    () => createProjectMutators({
      currentRef, historyRef, redoBufferRef, setCurrent, applyCurrent, scheduleSave, syncHistoryFlags,
    }),
    [scheduleSave, syncHistoryFlags, applyCurrent],
  );

  const mutateProject = useCallback(
    (mutate: (p: Project) => void) => {
      updateProject((prev) => {
        const clone = structuredClone(prev);
        mutate(clone);
        return clone;
      });
    },
    [updateProject],
  );

  const openProject = useCallback(async (id: string) => {
    let p: Project | null = null;
    if (isTauri()) {
      try { p = await invoke<Project>("load_project", { id }); } catch { /* fall through */ }
    }
    if (!p) p = webStore().load(id);
    if (p) {
      clearHistory();
      applyCurrent(p);
      setView("tara");
    }
  }, [clearHistory, applyCurrent]);

  const closeProject = useCallback(() => {
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    const p = currentRef.current;
    if (p) void persistProject(p).then(refreshProjects);
    clearHistory();
    applyCurrent(null);
    setView("dashboard");
  }, [persistProject, refreshProjects, clearHistory, applyCurrent]);

  const createProject = useCallback(
    async (data: { name: string; vehicleType: string; description: string }) => {
      const p = newProject({ name: data.name, vehicleType: data.vehicleType, description: data.description });
      await persistProject(p);
      await refreshProjects();
      clearHistory();
      applyCurrent(p);
      setView("tara");
      return p;
    },
    [persistProject, refreshProjects, clearHistory, applyCurrent],
  );

  const deleteProject = useCallback(
    async (id: string) => {
      if (isTauri()) {
        try { await invoke("delete_project", { id }); } catch { /* ignore */ }
      }
      webStore().remove(id);
      if (current?.id === id) {
        clearHistory();
        applyCurrent(null);
      }
      await refreshProjects();
    },
    [current, refreshProjects, clearHistory, applyCurrent],
  );

  const ctx: AppCtx = {
    view, setView,
    projects, refreshProjects,
    current, openProject, closeProject, createProject, deleteProject,
    updateProject, mutateProject, undo, redo, canUndo, canRedo, saveNow, saveState,
    settings, updateSettings, saveSettingsNow,
    feasibilityMethod, setFeasibilityMethod,
    theme, setTheme, density, setDensity,
    toasts, toast,
    assistantOpen, setAssistantOpen,
    overlay, openOverlay, closeOverlay,
  };

  return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>;
}
