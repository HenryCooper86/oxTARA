// Exercise AppProvider's real creation/load/save callbacks with in-memory persistence.
// Hook slots preserve callbacks and refs across render passes. Effects and DOM are not
// exercised here; no browser profile, native user files, or keychain are accessed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "./types";
const harness = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: harness.invoke }));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  const memo = <T,>(factory: () => T, deps: unknown[]) => {
    const slot = harness.cursor++;
    const old = harness.slots[slot] as { deps: unknown[]; value: T } | undefined;
    if (!old || deps.length !== old.deps.length || deps.some((dep, i) => !Object.is(dep, old.deps[i]))) harness.slots[slot] = { deps, value: factory() };
    return (harness.slots[slot] as { value: T }).value;
  };
  return { ...actual,
    useState: <T,>(initial: T | (() => T)) => {
      const slot = harness.cursor++;
      if (harness.slots.length <= slot) harness.slots.push(typeof initial === "function" ? (initial as () => T)() : initial);
      return [harness.slots[slot], (next: T | ((value: T) => T)) => { harness.slots[slot] = typeof next === "function" ? (next as (value: T) => T)(harness.slots[slot] as T) : next; }];
    },
    useRef: <T,>(initial: T) => {
      const slot = harness.cursor++;
      if (harness.slots.length <= slot) harness.slots.push({ current: initial });
      return harness.slots[slot];
    },
    useMemo: memo,
    useCallback: <T,>(callback: T, deps: unknown[]) => memo(() => callback, deps),
    useEffect: () => {},
  };
});
import { AppProvider, type useApp } from "./store";
import { newProject } from "./engine";
import { verifyContinuousAssuranceHistory } from "./continuous-assurance";
import { DEFAULT_RISK_MODEL } from "./risk-model";

function render() {
  harness.cursor = 0;
  return AppProvider({ children: null }).props.value as ReturnType<typeof useApp>;
}
let memory: Map<string, string>;
let native: Map<string, Project>;
beforeEach(() => {
  harness.slots = []; harness.cursor = 0; harness.invoke.mockReset();
  vi.useFakeTimers();
  memory = new Map(); native = new Map();
  vi.stubGlobal("localStorage", { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  harness.invoke.mockImplementation(async (command: string, args?: { id: string; data: Project }) => {
    if (command === "save_project") { native.set(args!.id, structuredClone(args!.data)); return; }
    if (command === "list_project_data") return { projects: [...native.values()], warnings: [] };
    if (command === "load_project") return { data: structuredClone(native.get(args!.id)), recovered: false };
    throw new Error(`Unexpected native command: ${command}`);
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe.each(["browser store", "native command boundary"])("Project creation: %s", (backend) => {
  beforeEach(() => { if (backend === "native command boundary") Object.assign(window, { __TAURI_INTERNALS__: {} }); });
  it("persists a complete training copy before opening it, preserving other projects", async () => {
    const existing = newProject({ name: "Existing real analysis" });
    if (backend === "browser store") memory.set("tara-agent.projects.v1", JSON.stringify([existing]));
    else native.set(existing.id, structuredClone(existing));
    const created = await render().createProject({ name: "Training", description: "", vehicleType: "Fictional vehicle", template: "gateway-training" });
    expect(created).not.toBeNull();
    const saved = backend === "browser store" ? JSON.parse(memory.get("tara-agent.projects.v1")!).find((p: Project) => p.id === created!.id) : native.get(created!.id);
    expect(saved.trainingExample).toEqual({ id: "gateway", version: 1 });
    expect(saved.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment.rationale).toContain("Synthetic");
    expect(verifyContinuousAssuranceHistory(saved.continuousAssurance).valid).toBe(true);
    expect(render()).toMatchObject({ view: "tara", current: { id: created!.id } });
    expect(render().projects.map((p) => p.id)).toEqual(expect.arrayContaining([existing.id, created!.id]));
    // Remount from storage: no draft state can hide an incomplete first save.
    harness.slots = [];
    await render().openProject(created!.id);
    expect(render().current?.trainingExample).toEqual({ id: "gateway", version: 1 });
    expect(verifyContinuousAssuranceHistory(render().current!.continuousAssurance!).valid).toBe(true);
    const other = await render().loadProject(existing.id);
    expect(other).toMatchObject({ name: "Existing real analysis", items: [] });
  });
  it("keeps training policy separate from the defaults for real new analyses", async () => {
    const app = render();
    app.setDefaultFeasibilityMethod("average");
    app.setDefaultRiskModel({ ...DEFAULT_RISK_MODEL, acceptableMax: 4 });
    await render().createProject({ name: "Practice", description: "", vehicleType: "", template: "gateway-training" });
    expect(render().current).toMatchObject({ feasibilityMethod: "max", trainingExample: { version: 1 } });
    const real = await render().createProject({ name: "Real work", description: "Scoped separately", vehicleType: "Passenger vehicle" });
    expect(real).toMatchObject({ name: "Real work", feasibilityMethod: "average", riskModel: { acceptableMax: 4 }, items: [] });
    expect(real?.trainingExample).toBeUndefined();
    expect(real?.continuousAssurance?.testEvidence).toEqual([]);
  });
  it("keeps the current project open when the new training copy cannot be saved", async () => {
    const previous = await render().createProject({ name: "Current work", vehicleType: "", description: "" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    if (backend === "browser store") vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
    else harness.invoke.mockRejectedValueOnce(new Error("Storage unavailable"));
    expect(await render().createProject({ name: "Practice", description: "", vehicleType: "", template: "gateway-training" })).toBeNull();
    expect(render()).toMatchObject({ saveState: "error", current: { id: previous!.id } });
    expect(render().toasts.some((toast) => toast.msg.includes("could not be saved"))).toBe(true);
  });
});
