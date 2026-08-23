// TARA Agent — app state store with Tauri persistence (web fallback for plain vite dev)
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AiSettings, FeasibilityMethod, Project, ProjectMeta } from "./types";
import { newProject, projectMeta } from "./engine";
import { DEFAULT_AI_SETTINGS, normalizeAiSettings } from "./providers";
import { applyAppearance, DEFAULT_DENSITY, DEFAULT_THEME, type DensityPreference, type ThemePreference } from "./theme";

export type View = "dashboard" | "tara" | "architecture" | "safety" | "assurance" | "library" | "reports" | "settings";
export type SaveState = "idle" | "saving" | "saved" | "error";
export type ToastKind = "info" | "success" | "error";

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
  updateProject: (fn: (p: Project) => Project) => void;
  mutateProject: (mutate: (p: Project) => void) => void;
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
  const currentRef = useRef<Project | null>(null);
  currentRef.current = current;
  const saveTimer = useRef<number | null>(null);
  const toastId = useRef(1);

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

  const updateProject = useCallback(
    (fn: (p: Project) => Project) => {
      setCurrent((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        next.updatedAt = new Date().toISOString();
        if (saveTimer.current) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          setSaveState("saving");
          void persistProject(next).then(() => setSaveState("saved"));
        }, 700);
        return next;
      });
    },
    [persistProject],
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
      setCurrent(p);
      setView("tara");
    }
  }, []);

  const closeProject = useCallback(() => {
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    const p = currentRef.current;
    if (p) void persistProject(p).then(refreshProjects);
    setCurrent(null);
    setView("dashboard");
  }, [persistProject, refreshProjects]);

  const createProject = useCallback(
    async (data: { name: string; vehicleType: string; description: string }) => {
      const p = newProject({ name: data.name, vehicleType: data.vehicleType, description: data.description });
      await persistProject(p);
      await refreshProjects();
      setCurrent(p);
      setView("tara");
      return p;
    },
    [persistProject, refreshProjects],
  );

  const deleteProject = useCallback(
    async (id: string) => {
      if (isTauri()) {
        try { await invoke("delete_project", { id }); } catch { /* ignore */ }
      }
      webStore().remove(id);
      if (current?.id === id) setCurrent(null);
      await refreshProjects();
    },
    [current, refreshProjects],
  );

  const ctx: AppCtx = {
    view, setView,
    projects, refreshProjects,
    current, openProject, closeProject, createProject, deleteProject,
    updateProject, mutateProject, saveNow, saveState,
    settings, updateSettings, saveSettingsNow,
    feasibilityMethod, setFeasibilityMethod,
    theme, setTheme, density, setDensity,
    toasts, toast,
    assistantOpen, setAssistantOpen,
  };

  return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>;
}
