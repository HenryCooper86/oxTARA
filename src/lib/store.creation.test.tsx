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
import { AppProvider } from "./store";
import { type useApp } from "./store-context";
import { newAsset, newItem, newProject } from "./engine";
import { verifyContinuousAssuranceHistory } from "./continuous-assurance";
import { DEFAULT_RISK_MODEL } from "./risk-model";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";

function render() {
  harness.cursor = 0;
  return AppProvider({ children: null }).props.value as ReturnType<typeof useApp>;
}
let memory: Map<string, string>;
let native: Map<string, Project>;
let nativeTrash: Map<string, { project: Project; deletedAt: number }>;
beforeEach(() => {
  harness.slots = []; harness.cursor = 0; harness.invoke.mockReset();
  vi.useFakeTimers();
  memory = new Map(); native = new Map(); nativeTrash = new Map();
  vi.stubGlobal("localStorage", { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  harness.invoke.mockImplementation(async (command: string, args?: { id?: string; data?: Project; entryId?: string; deletedAt?: number }) => {
    if (command === "save_project") { native.set(args!.id!, structuredClone(args!.data!)); return; }
    if (command === "list_project_data") return { projects: [...native.values()], warnings: [] };
    if (command === "load_project") return { data: structuredClone(native.get(args!.id!)), recovered: false };
    if (command === "trash_project") {
      const project = native.get(args!.id!);
      if (!project) throw Error("Not found");
      nativeTrash.set(args!.entryId!, { project: structuredClone(project), deletedAt: args!.deletedAt! });
      native.delete(project.id); return;
    }
    if (command === "list_trashed_projects") return { entries: [...nativeTrash].map(([entryId, { project, deletedAt }]) => ({ entryId, projectId: project.id, name: project.name, deletedAt })), warnings: [] };
    if (command === "restore_trashed_project") {
      const entry = nativeTrash.get(args!.entryId!);
      if (!entry || native.has(entry.project.id)) throw Error("Missing archive or active ID conflict");
      native.set(entry.project.id, structuredClone(entry.project)); nativeTrash.delete(args!.entryId!); return;
    }
    if (command === "purge_trashed_project") { nativeTrash.delete(args!.entryId!); return; }
    throw new Error(`Unexpected native command: ${command}`);
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe.each(["browser store", "native command boundary"])("Project creation: %s", (backend) => {
  it("opens the highest outstanding decision or the incomplete record in the requested project", async () => {
    const paths = [
      makeAttackPath({ id: "already-recorded", feasibility: FEAS(5), treatment: { option: "reduce", rationale: "Reviewed" } }),
      makeAttackPath({ id: "moderate", feasibility: FEAS(3) }),
      makeAttackPath({ id: "urgent", feasibility: FEAS(5) }),
    ];
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ id: "display", damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [
      makeThreat({ id: "rated", attackPaths: paths }), makeThreat({ id: "unrated", attackPaths: [] }),
    ] })] })] });
    await render().importProject(project);
    await render().openProject(project.id, "treatment");
    expect(render().consumePendingSelection()).toMatchObject({ id: "urgent", assetId: "display", kind: "attackPath", intent: "treatment" });
    await render().openProject(project.id, "assessment");
    expect(render().consumePendingSelection()).toMatchObject({ id: "unrated", assetId: "display", kind: "threat" });
    const empty = await render().createProject({ name: "Empty", description: "", vehicleType: "" });
    await render().openProject(empty!.id, "treatment");
    expect(render().current?.id).toBe(empty!.id);
    expect(render().pendingSelection).toBeNull();
  });
  beforeEach(() => { if (backend === "native command boundary") Object.assign(window, { __TAURI_INTERNALS__: {} }); });
  it("keeps undo and redo when returning from Home to the same assessment", async () => {
    const project = await render().createProject({ name: "Review", description: "Original scope", vehicleType: "" });
    render().mutateProject(p => { p.description = "Updated scope"; }, "Revise scope");
    render().setView("dashboard");
    await render().openProject(project!.id);
    expect(render().undo()).toBe("Revise scope");
    expect(render().current?.description).toBe("Original scope");
    render().setView("dashboard");
    await render().openProject(project!.id, "assessment");
    expect(render().redo()).toBe("Revise scope");
    expect(render().current?.description).toBe("Updated scope");
    await render().closeProject();
    await render().openProject(project!.id);
    expect(render()).toMatchObject({ canUndo: false, canRedo: false });
  });

  it("discards prior edits from history when the saved copy was replaced with the same ID and timestamp", async () => {
    const project = await render().createProject({ name: "Review", description: "", vehicleType: "" });
    render().mutateProject(p => { p.description = "Local edit"; });
    await render().saveNow();
    const replacement = { ...render().current!, description: "Replacement scope" };
    if (backend === "browser store") memory.set("tara-agent.projects.v1", JSON.stringify([replacement]));
    else native.set(project!.id, replacement);
    await render().openProject(project!.id);
    expect(render()).toMatchObject({ current: { description: "Replacement scope" }, canUndo: false, canRedo: false });
  });
  it("opens the unfinished damage by identity and clears a stale impact shortcut", async () => {
    const rated = makeDamage({ id: "rated", title: "Display delay", impact: IMPACT(0) });
    const pending = makeDamage({ id: "pending", title: rated.title, impact: { ...IMPACT(0), privacy: null } });
    const project = makeProject({ items: [makeItem({ id: "boundary", assets: [
      makeAsset({ id: "first", damageScenarios: [rated] }), makeAsset({ id: "second", damageScenarios: [pending] }),
    ] })] });
    await render().importProject(project);
    await render().openProject(project.id, "impact");
    expect(render().consumePendingSelection()).toMatchObject({ id: "pending", kind: "damage", itemId: "boundary", assetId: "second", intent: "assessment" });
    render().mutateProject(p => { p.items[0].assets[1].damageScenarios[0].impact.privacy = 0; });
    await render().openProject(project.id, "impact");
    expect(render().pendingSelection).toBeNull();
    expect(render().current?.items[0].assets[1].damageScenarios[0].impact.privacy).toBe(0);
  });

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
  it("gives a new analysis the attack-potential default when no device choice was stored, and keeps an explicit one", async () => {
    const fresh = await render().createProject({ name: "Default method", description: "", vehicleType: "" });
    expect(fresh?.feasibilityMethod).toBe("attackPotential");
    render().setDefaultFeasibilityMethod("average");
    const explicit = await render().createProject({ name: "Explicit average", description: "", vehicleType: "" });
    expect(explicit?.feasibilityMethod).toBe("average");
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

  it.each(["create", "open"])("refreshes saved portfolio counts before a rapid %s transition", async (transition) => {
    const other = await render().createProject({ name: "Other", vehicleType: "", description: "" });
    const edited = await render().createProject({ name: "Edited", vehicleType: "", description: "" });
    render().mutateProject(p => { p.items = [newItem({ assets: [newAsset({ name: "Unsaved asset" })] })]; });
    if (transition === "create") await render().createProject({ name: "Next", vehicleType: "", description: "" });
    else await render().openProject(other!.id);
    // No debounce time has elapsed. Home must not show the pre-edit zero count.
    expect(render().projects.find(p => p.id === edited!.id)?.assetCount).toBe(1);
    expect((await render().loadProject(edited!.id))?.items[0].assets[0].name).toBe("Unsaved asset");
  });

  it.each(["create", "open", "close"])("keeps unsaved work open when its save fails during %s", async (transition) => {
    const other = await render().createProject({ name: "Other", vehicleType: "", description: "" });
    const edited = await render().createProject({ name: "Edited", vehicleType: "", description: "" });
    render().mutateProject(p => { p.description = "Still unsaved"; });
    vi.spyOn(console, "error").mockImplementation(() => {});
    if (backend === "browser store") {
      const originalSet = localStorage.setItem.bind(localStorage);
      vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
        if (key === "tara-agent.projects.v1" && JSON.parse(value).some((p: Project) => p.id === edited!.id && p.description === "Still unsaved")) throw Error("Storage unavailable");
        originalSet(key, value);
      });
    } else {
      const originalInvoke = harness.invoke.getMockImplementation()!;
      harness.invoke.mockImplementation(async (command, args) => {
        if (command === "save_project" && args.id === edited!.id) throw Error("Storage unavailable");
        return originalInvoke(command, args);
      });
    }
    if (transition === "create") expect(await render().createProject({ name: "Next", vehicleType: "", description: "" })).toBeNull();
    else if (transition === "open") await render().openProject(other!.id);
    else await render().closeProject();
    expect(render().canUndo).toBe(true);
    expect(render().current).toMatchObject({ id: edited!.id, description: "Still unsaved" });
    expect(render().saveState).toBe("error");
  });

  it("moves the latest dirty revision to Trash and restores all data with working autosave", async () => {
    const project = await render().createProject({ name: "Practice", vehicleType: "", description: "", template: "gateway-training" });
    render().mutateProject(p => { p.description = "Latest edit before deletion"; });
    const expected = structuredClone(render().current);
    const moving = render().deleteProject(project!.id);
    render().mutateProject(p => { p.description = "Must not race the move"; });
    expect(render().undo()).toBeUndefined();
    expect(await moving).toBe(true);
    expect(render().current).toBeNull();
    expect(await render().loadProject(project!.id)).toBeNull();
    const listing = await render().listTrashedProjects();
    expect(listing.entries).toHaveLength(1);
    expect(await render().restoreTrashedProject(listing.entries[0].entryId)).toBe(true);
    expect(render().current).toBeNull();
    expect(await render().loadProject(project!.id)).toEqual(expected);
    await render().openProject(project!.id);
    render().mutateProject(p => { p.description = "Edit after restore"; });
    await render().saveNow();
    expect((await render().loadProject(project!.id))?.description).toBe("Edit after restore");
    expect((await render().listTrashedProjects()).entries).toHaveLength(0);
  });

  it("keeps the current project and dirty revision when the pre-Trash save fails", async () => {
    const project = await render().createProject({ name: "Unfinished", vehicleType: "", description: "" });
    render().mutateProject(p => { p.description = "Unsaved work"; });
    vi.spyOn(console, "error").mockImplementation(() => {});
    if (backend === "browser store") vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw Error("Storage full"); });
    else harness.invoke.mockRejectedValueOnce(Error("Storage full"));
    expect(await render().deleteProject(project!.id)).toBe(false);
    expect(render().current).toMatchObject({ id: project!.id, description: "Unsaved work" });
    expect((await render().listTrashedProjects()).entries).toHaveLength(0);
    render().mutateProject(p => { p.description = "Still editable"; });
    expect(render().current?.description).toBe("Still editable");
  });

  it("refuses restore over a same-ID import and permanently removes only the archive", async () => {
    const project = await render().createProject({ name: "Original", vehicleType: "", description: "" });
    await render().deleteProject(project!.id);
    const [entry] = (await render().listTrashedProjects()).entries;
    await render().importProject({ ...project!, name: "Replacement" });
    expect(await render().restoreTrashedProject(entry.entryId)).toBe(false);
    expect((await render().loadProject(project!.id))?.name).toBe("Replacement");
    expect((await render().listTrashedProjects()).entries).toHaveLength(1);
    expect(await render().purgeTrashedProject(entry.entryId)).toBe(true);
    expect((await render().listTrashedProjects()).entries).toHaveLength(0);
    expect((await render().loadProject(project!.id))?.name).toBe("Replacement");
  });

  it("does not archive a project while its import replacement is still in flight", async () => {
    const project = await render().createProject({ name: "Original", vehicleType: "", description: "" });
    const importing = render().importProject({ ...project!, name: "Replacement" });
    expect(await render().deleteProject(project!.id)).toBe(false);
    await importing;
    expect(render().current).toMatchObject({ id: project!.id, name: "Replacement" });
    expect((await render().listTrashedProjects()).entries).toHaveLength(0);
    // The lock is released after import, and the later move archives that replacement.
    expect(await render().deleteProject(project!.id)).toBe(true);
    expect((await render().listTrashedProjects()).entries[0].name).toBe("Replacement");
  });

  if (backend === "browser store") it.each(["{broken", "{\"unexpected\":true}"])("preserves malformed active storage before a pending Trash flush: %s", async raw => {
    const project = await render().createProject({ name: "Current", vehicleType: "", description: "" });
    render().mutateProject(p => { p.description = "Unsaved work"; });
    memory.set("tara-agent.projects.v1", raw);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await render().deleteProject(project!.id)).toBe(false);
    expect(memory.get("tara-agent.projects.v1")).toBe(raw);
    expect(render().current).toMatchObject({ id: project!.id, description: "Unsaved work" });
    expect((await render().listTrashedProjects()).entries).toHaveLength(0);
    expect(render().saveState).toBe("error");
  });
});

it("keeps an edit made while a same-project native read is in flight", async () => {
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  const project = await render().createProject({ name: "Review", description: "", vehicleType: "" });
  const invoke = harness.invoke.getMockImplementation()!;
  let readStarted!: () => void, finishRead!: () => void;
  const started = new Promise<void>(resolve => { readStarted = resolve; });
  const wait = new Promise<void>(resolve => { finishRead = resolve; });
  harness.invoke.mockImplementation(async (command, args) => {
    const result = await invoke(command, args);
    if (command === "load_project") { readStarted(); await wait; }
    return result;
  });
  const reopening = render().openProject(project!.id, "impact");
  await started;
  const damage = makeDamage({ id: "late-impact", impact: { ...IMPACT(0), privacy: null } });
  render().mutateProject(p => { p.items = [makeItem({ assets: [makeAsset({ damageScenarios: [damage] })] })]; }, "Add impact evidence");
  await render().saveNow();
  finishRead();
  await reopening;
  expect(render().pendingSelection).toMatchObject({ id: damage.id, intent: "assessment" });
  await render().closeProject();
  expect(native.get(project!.id)?.items[0]?.assets[0]?.damageScenarios[0]?.id).toBe(damage.id);
});

describe("navigation while an import is refreshing the portfolio", () => {
  it.each(["close", "open", "settings", "replace in settings"] as const)("honors a later %s and keeps the imported file", async (destination) => {
    Object.assign(window, { __TAURI_INTERNALS__: {} });
    const other = await render().createProject({ name: "Other", vehicleType: "", description: "" });
    const original = await render().createProject({ name: "Original", vehicleType: "", description: "" });
    const incoming = destination === "replace in settings" ? { ...original!, name: "Imported" } : newProject({ name: "Imported" });
    let startRefresh!: () => void;
    let resumeRefresh!: () => void;
    const refreshStarted = new Promise<void>(resolve => { startRefresh = resolve; });
    const resume = new Promise<void>(resolve => { resumeRefresh = resolve; });
    const invoke = harness.invoke.getMockImplementation()!;
    let firstRefresh = true;
    harness.invoke.mockImplementation(async (command, args) => {
      if (command === "list_project_data" && firstRefresh) {
        firstRefresh = false;
        startRefresh();
        await resume;
      }
      return invoke(command, args);
    });
    const importing = render().importProject(incoming);
    await refreshStarted;
    if (destination === "close") await render().closeProject();
    if (destination === "open") await render().openProject(other!.id);
    if (destination === "settings" || destination === "replace in settings") render().setView("settings");
    resumeRefresh();
    expect((await importing)?.id).toBe(incoming.id);
    expect(native.get(incoming.id)?.name).toBe("Imported");
    if (destination === "close") expect(render()).toMatchObject({ current: null, view: "dashboard" });
    if (destination === "open") expect(render()).toMatchObject({ current: { id: other!.id }, view: "tara" });
    if (destination === "replace in settings") expect(render()).toMatchObject({ current: { id: original!.id, name: "Imported" }, view: "settings", canUndo: false });
    if (destination === "settings") expect(render()).toMatchObject({ current: { id: original!.id }, view: "settings" });
  });
});

describe("project list recovery", () => {
  it("distinguishes unreadable, partially readable and empty browser storage and preserves the last good list", async () => {
    const key = "tara-agent.projects.v1";
    const healthy = newProject({ name: "Healthy review" });
    memory.set(key, JSON.stringify([null, healthy]));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render().refreshProjects();
    expect(render().projectListStatus).toBe("partial");
    expect(render().projects.map(p => p.id)).toEqual([healthy.id]);
    expect(render().projectListWarnings[0]).toContain("Unknown project");
    expect(await render().loadProject(healthy.id)).toMatchObject({ id: healthy.id });
    memory.set(key, "{broken");
    await render().refreshProjects();
    expect(render().projectListStatus).toBe("unavailable");
    expect(render().projects.map(p => p.id)).toEqual([healthy.id]);
    expect(memory.get(key)).toBe("{broken");
    memory.set(key, "[]");
    await render().refreshProjects();
    expect(render()).toMatchObject({ projectListStatus: "ready", projects: [], projectListWarnings: [] });
  });

  it("retains a backup recovery from a superseded read without publishing its stale list or errors", async () => {
    Object.assign(window, { __TAURI_INTERNALS__: {} });
    let resolveRead!: (result: unknown) => void;
    harness.invoke.mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
    const older = render().refreshProjects();
    await render().refreshProjects();
    const recovery = "Recovered Workshop from its last valid backup.";
    resolveRead({ projects: [newProject({ name: "Earlier list" })], warnings: [recovery, "Earlier read error"] });
    await older;
    expect(render()).toMatchObject({ projectListStatus: "ready", projects: [], projectListWarnings: [], projectRecoveries: [recovery] });
    await render().refreshProjects();
    expect(render().projectRecoveries).toEqual([recovery]);
    render().acknowledgeProjectRecoveries();
    expect(render().projectRecoveries).toEqual([]);
  });
});
