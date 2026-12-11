import { describe, expect, it, vi, type Mock } from "vitest";
import { type OverlayId, type SaveState } from "./store-context";
import { assuranceTabForPendingSelection, capturedLegacyMethod, continuousAssuranceLoadWarning, createCanvasCommandDispatcher, createOverlayMutators, createPendingSelectionMutators, createProjectMutators, createSettingsWriteQueue, rebaseLoadedSettings, commitCanvasSavedViewsVia, commitContinuousAssuranceVia, commitGovernanceVia, ensureProtectedProjectState, importProjectVia, mergeAppearance, mutateProjectVia, persistenceErrorMessage, resolveAssetRecordSelection, resolveTaraSelectionOnEffect, restoreFocusVia, runScheduledSave, type Focusable, type ImportProjectPorts, type OverlayMutationPorts, type ProjectMutationPorts, deriveProjectMetas } from "./store-helpers";
import { DEFAULT_AI_SETTINGS } from "./providers";
import { createHistory } from "./history";
import type { CanvasSavedView, Project } from "./types";
import type { SearchHit } from "./search";
import { addGovernanceMember, ensureProjectGovernance } from "./governance";
import { addBomComponent, ensureProjectContinuousAssurance } from "./continuous-assurance";
import { applyAttackKnowledge, publishAttackKnowledge } from "./continuous-operations";
import { newProject, projectMeta } from "./engine";
import { withFeasibilityMethod } from "./feasibility-method";
import { readCanvasWorkspace } from "./tara-canvas-workspace";
import { recordRef, withRecordRefs } from "./record-refs";
import { makeAsset, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
// The literal text of store.tsx, for the source-level applyCurrent guard
// below -- Vite's `?raw` suffix imports a module's file content as a
// plain string (typed via vite/client, referenced from src/vite-env.d.ts;
// no node:fs needed, which this project has no @types/node to typecheck).
import storeSource from "./store.tsx?raw";

describe("ensureProtectedProjectState", () => {
  it("adds a complete reference map to a legacy project without rewriting its records", () => {
    const legacy = makeProject();
    const before = JSON.stringify(legacy.items);
    const ensured = ensureProtectedProjectState(legacy);
    expect(JSON.stringify(ensured.items)).toBe(before);
    expect(ensured.recordRefs?.byId[legacy.items[0].id]).toBe("IT-001");
    expect(ensured.recordRefs?.byId[legacy.items[0].assets[0].id]).toBe("AS-001");
  });

  // Order-dependent wiring: a legacy mitigation is a bare string with no id, so it can
  // only be numbered once ensureProjectControls has folded it into a registry control.
  // Running withRecordRefs first leaves the reference map keyed on `undefined` instead,
  // which no other test in the suite would notice.
  it("wraps legacy string mitigations into registry controls with references", () => {
    const threat = makeThreat();
    const legacy = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    (threat as unknown as { mitigations: string[] }).mitigations = ["Secure boot"];
    const ensured = ensureProtectedProjectState(legacy);
    const [control] = ensured.controls!;
    expect(control).toMatchObject({ title: "Secure boot", status: "proposed" });
    expect(ensured.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: control.id }]);
    expect(ensured.recordRefs?.byId[control.id]).toBe("MT-001");
  });

  // The registry migration and the staged-titles resolver both run at this same boundary
  // (in that order) -- a project imported/restored with a producer's staged titles still
  // present must come out the other side fully linked, with the transient field gone.
  it("resolves a staged pendingControlTitles into a link and drops the field", () => {
    const threat = makeThreat({ pendingControlTitles: ["Secure boot"] });
    const staged = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const ensured = ensureProtectedProjectState(staged);
    const resolvedThreat = ensured.items[0].assets[0].threatScenarios[0];
    expect(resolvedThreat.pendingControlTitles).toBeUndefined();
    expect(resolvedThreat.controlLinks).toEqual([{ controlId: ensured.controls![0].id }]);
    expect(ensured.controls![0].title).toBe("Secure boot");
  });
});

describe("persistenceErrorMessage", () => {
  it("normalizes Error, string, and object-shaped Tauri failures", () => {
    expect(persistenceErrorMessage("Save failed", new Error("disk is full")))
      .toBe("Save failed: disk is full");
    expect(persistenceErrorMessage("Open failed", "permission denied"))
      .toBe("Open failed: permission denied");
    expect(persistenceErrorMessage("Delete failed", { code: "EACCES" }))
      .toBe('Delete failed: {"code":"EACCES"}');
  });

  it("uses a safe fallback and bounds untrusted storage details", () => {
    expect(persistenceErrorMessage("Save failed", null))
      .toBe("Save failed: Unknown storage error");
    const message = persistenceErrorMessage("Save failed", "x".repeat(500));
    expect(message).toHaveLength("Save failed: ".length + 318);
    expect(message.endsWith("…")).toBe(true);
  });
});

// setTheme/setDensity must not flush staged (unsaved) settings edits to disk.
// The topbar's compact AppearanceControls is visible on every view, including
// Settings, so a user mid-edit on a provider's API key who clicks the theme
// toggle must have that edit survive in memory (so it isn't lost) without it
// being written to disk (so there's no silent, Save-button-less persistence of
// an in-progress edit). See mergeAppearance in store.tsx for the mechanism.
describe("mergeAppearance", () => {
  it("keeps a staged, unsaved edit out of what gets written to disk", () => {
    const persisted = { ...DEFAULT_AI_SETTINGS };
    // `memory` stands in for settingsRef.current: the last-persisted baseline
    // plus a staged edit (an in-progress systemPrompt rewrite) the user has not
    // saved yet.
    const memory = { ...persisted, systemPrompt: "DRAFT — do not persist yet" };

    const { memory: nextMemory, disk } = mergeAppearance(persisted, memory, "theme", "light");

    // The staged edit must not appear in what would be persisted...
    expect(disk.systemPrompt).toBe(persisted.systemPrompt);
    expect(disk.systemPrompt).not.toBe("DRAFT — do not persist yet");
    // ...disk should be exactly the last-persisted baseline plus only the
    // appearance change, nothing else...
    expect(disk).toEqual({ ...persisted, theme: "light" });
    // ...while memory must keep the staged edit, so it isn't lost.
    expect(nextMemory.systemPrompt).toBe("DRAFT — do not persist yet");
    expect(nextMemory).toEqual({ ...memory, theme: "light" });
  });

  it("does the same for density", () => {
    const persisted = { ...DEFAULT_AI_SETTINGS };
    const memory = { ...persisted, activeProviderId: "staged-provider-not-saved" };

    const { memory: nextMemory, disk } = mergeAppearance(persisted, memory, "density", "compact");

    expect(disk.activeProviderId).toBe(persisted.activeProviderId);
    expect(disk).toEqual({ ...persisted, density: "compact" });
    expect(nextMemory.activeProviderId).toBe("staged-provider-not-saved");
    expect(nextMemory).toEqual({ ...memory, density: "compact" });
  });

  it("still applies the appearance change to disk when nothing is staged", () => {
    const persisted = { ...DEFAULT_AI_SETTINGS };
    const { memory, disk } = mergeAppearance(persisted, persisted, "theme", "dark");
    expect(disk).toEqual(memory);
    expect(disk.theme).toBe("dark");
  });
});

describe("createSettingsWriteQueue", () => {
  it("serializes overlapping writes so the later document merges onto the freshest completed baseline", async () => {
    // The lost-update this queue exists to prevent: a density write queued while
    // a theme write is in flight used to compute its disk document from the
    // pre-theme baseline, and when it landed last the theme choice vanished.
    const written: Array<string | undefined> = [];
    let releaseFirst!: () => void;
    const firstWrite = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let blockNextWrite = true;
    const queue = createSettingsWriteQueue(async (next) => {
      if (blockNextWrite) await firstWrite;
      written.push(next.theme);
      return next;
    });
    queue.markReady();

    const themeWrite = queue.enqueue((b) => ({ ...(b ?? DEFAULT_AI_SETTINGS), theme: "dark" }));
    const densityWrite = queue.enqueue((b) => ({ ...(b ?? DEFAULT_AI_SETTINGS), density: "compact" }));
    expect(written).toEqual([]); // second task queued behind the in-flight first

    releaseFirst();
    blockNextWrite = false;
    await Promise.all([themeWrite, densityWrite]);
    // The density document carries the theme choice forward: it was computed
    // from the theme write's completed result, not the pre-theme baseline.
    expect(written).toEqual(["dark", "dark"]);
  });

  it("adopts the authoritative disk state for the next queued write", async () => {
    const queue = createSettingsWriteQueue(async (next) => next);
    queue.setBaseline({ ...DEFAULT_AI_SETTINGS, theme: "light" });
    queue.markReady();
    const saved = await queue.enqueue((b) => ({ ...(b ?? DEFAULT_AI_SETTINGS), density: "compact" }));
    expect(saved?.theme).toBe("light");
    expect(saved?.density).toBe("compact");
  });

  it("keeps the last successful baseline when a write fails", async () => {
    let fail = false;
    const queue = createSettingsWriteQueue(async (next) => (fail ? null : next));
    queue.setBaseline({ ...DEFAULT_AI_SETTINGS, theme: "light" });
    queue.markReady();
    fail = true;
    await queue.enqueue((b) => ({ ...(b ?? DEFAULT_AI_SETTINGS), theme: "dark" }));
    fail = false;
    const saved = await queue.enqueue((b) => ({ ...(b ?? DEFAULT_AI_SETTINGS), density: "compact" }));
    // The failed dark write never became the baseline the next write merges onto.
    expect(saved?.theme).toBe("light");
  });

  it("holds writes queued before the initial load until the real baseline arrives", async () => {
    // The destructive pre-load write: a theme click issued before load_settings
    // resolves used to persist the placeholder default plus one appearance
    // field, wiping the stored providers. The latch makes it wait for disk.
    const written: Array<{ systemPrompt?: string; theme?: string }> = [];
    const queue = createSettingsWriteQueue(async (next) => {
      written.push(next);
      return next;
    });
    const pending = queue.enqueue((b) => ({ ...(b ?? DEFAULT_AI_SETTINGS), theme: "dark" }));
    // Not ready: the write must not have computed a document from the null
    // baseline (the placeholder default).
    await Promise.resolve();
    expect(written).toEqual([]);

    queue.setBaseline({ ...DEFAULT_AI_SETTINGS, systemPrompt: "KEEP ME" });
    queue.markReady();
    await pending;
    // The theme change landed on the loaded settings, not on the placeholder.
    expect(written[0]).toMatchObject({ systemPrompt: "KEEP ME", theme: "dark" });
  });
});

describe("rebaseLoadedSettings", () => {
  it("replays a provider edit staged before the load onto the loaded document, preserving stored fields", () => {
    // The advisory scenario: without the rebase, memory stayed on the
    // placeholder-based document and the next explicit Save wrote it over the
    // stored provider configuration.
    const loaded = { ...DEFAULT_AI_SETTINGS, systemPrompt: "KEEP ME", theme: "dark" as const };
    const merged = rebaseLoadedSettings(loaded, [{ monitorScheduling: false }, { theme: "light" as const }]);
    expect(merged.systemPrompt).toBe("KEEP ME");
    expect(merged.monitorScheduling).toBe(false);
    // Later patches win, matching updateSettings semantics.
    expect(merged.theme).toBe("light");
  });

  it("returns the loaded document unchanged when nothing was staged", () => {
    const loaded = { ...DEFAULT_AI_SETTINGS, systemPrompt: "KEEP ME" };
    expect(rebaseLoadedSettings(loaded, [])).toBe(loaded);
  });
});

describe("settings load rebasing wiring", () => {
  // Provider-internals pins in this file's established source-level style:
  // the load path must rebase pre-load edits onto the loaded document and
  // mirror it into settingsRef EAGERLY — before the write latch opens — so a
  // Save queued during the load writes the rebased document, not the
  // placeholder it replaced.
  it("rebases patches and mirrors settingsRef before releasing queued writes", () => {
    expect(storeSource).toMatch(/const merged = rebaseLoadedSettings\(normalized, preLoadPatchesRef\.current\);/);
    const mirrored = storeSource.indexOf("settingsRef.current = merged;");
    const released = storeSource.indexOf("settingsWrite.markReady();");
    expect(mirrored).toBeGreaterThan(-1);
    expect(released).toBeGreaterThan(mirrored);
  });

  it("records updateSettings and appearance edits made before the load", () => {
    expect(storeSource).toMatch(/preLoadPatchesRef\.current\.push\(s\);/);
    expect(storeSource).toMatch(/preLoadPatchesRef\.current\.push\(\{ theme: next \}\);/);
    expect(storeSource).toMatch(/preLoadPatchesRef\.current\.push\(\{ density: next \}\);/);
  });
});

function project(name: string): Project {
  // `items: []` (not omitted) -- withRecordRefs, wired into updateProject, walks
  // `project.items` on every call, so a stub missing it entirely throws instead
  // of standing in for a project with nothing recorded yet.
  return { id: "p1", name, items: [] as Project["items"] } as Project;
}

function savedView(id: string): CanvasSavedView {
  return {
    id,
    name: id,
    lens: "system",
    viewport: { x: 20, y: 10, k: 1 },
    layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
    overlay: "none",
    overlayLens: { stride: "all", focus: "all" },
    collapsedGroupIds: [],
  };
}

function projectWithWorkspace(): Project {
  const next = newProject({ id: "saved-view-project", name: "Saved-view project" });
  next.updatedAt = "2026-08-26T10:00:00.000Z";
  next.architecture = {
    elements: [{ id: "gateway", name: "Gateway", kind: "process", description: "", boundaries: [], position: { x: 10, y: 20 } }],
    flows: [],
  };
  next.canvasWorkspace = {
    schemaVersion: 1,
    layouts: { system: { "architectureElement:gateway": { x: 10, y: 20 } } },
    groups: [{ id: "working-set", lens: "system", name: "Working set", memberKeys: ["architectureElement:gateway"] }],
    collapsedGroupIds: ["working-set"],
    lockedObjectKeys: ["architectureElement:gateway"],
    savedViews: [savedView("before")],
  };
  return next;
}

function commandProject(): Project {
  const next = newProject({ id: "command-project", name: "Command project" });
  next.architecture = {
    elements: [{
      id: "gateway",
      name: "Central gateway",
      kind: "process",
      description: "Vehicle gateway",
      boundaries: [],
      position: { x: 120, y: 160 },
    }],
    flows: [],
  };
  return next;
}

describe("createCanvasCommandDispatcher", () => {
  it("reads the latest open project for every preview and execution", () => {
    const currentRef: { current: Project | null } = { current: project("stale") };
    const calls: Array<{ label?: string; project: Project }> = [];
    const dispatch = createCanvasCommandDispatcher({
      currentRef,
      updateProject: (fn, label) => calls.push({ label, project: fn(project("ignored")) }),
    });
    currentRef.current = commandProject();

    expect(dispatch.preview({
      kind: "elements.move",
      positions: { gateway: { x: 9, y: 10 } },
    }).status).toBe("ready");
    currentRef.current = null;
    expect(dispatch.preview({
      kind: "elements.move",
      positions: { gateway: { x: 9, y: 10 } },
    }).status).toBe("rejected");
    expect(dispatch.execute({
      kind: "elements.move",
      positions: { gateway: { x: 9, y: 10 } },
    }).status).toBe("rejected");
    currentRef.current = commandProject();
    expect(dispatch.execute({
      kind: "elements.move",
      positions: { gateway: { x: 9, y: 10 } },
    }).status).toBe("applied");
    expect(calls).toHaveLength(1);
  });

  it("does not update the project when command execution is rejected", () => {
    const updateProject = vi.fn();
    const dispatch = createCanvasCommandDispatcher({
      currentRef: { current: commandProject() },
      updateProject,
    });

    const result = dispatch.execute({
      kind: "elements.move",
      positions: { missing: { x: 1, y: 2 } },
    });

    expect(result.status).toBe("rejected");
    expect(updateProject).not.toHaveBeenCalled();
  });

  it("forwards one applied project and its exact deterministic label", () => {
    const calls: Array<{ label?: string; project: Project }> = [];
    const current = commandProject();
    const dispatch = createCanvasCommandDispatcher({
      currentRef: { current },
      updateProject: (fn, label) => calls.push({ label, project: fn(project("unrelated")) }),
    });

    const result = dispatch.execute({
      kind: "elements.move",
      positions: { gateway: { x: 9, y: 10 } },
    });

    expect(result.status).toBe("applied");
    expect(calls).toHaveLength(1);
    expect(calls[0].label).toBe("Move architecture element");
    expect(calls[0].project).toBe(result.status === "applied" ? result.project : undefined);
  });

  it("returns a complete rejected preview without an open project", () => {
    const updateProject = vi.fn();
    const dispatch = createCanvasCommandDispatcher({
      currentRef: { current: null },
      updateProject,
    });
    const command = { kind: "elements.move" as const, positions: { gateway: { x: 9, y: 10 } } };

    expect(dispatch.preview(command)).toEqual({
      status: "rejected",
      command,
      affectedRefs: [],
      warnings: [],
      reason: "No project is open.",
    });
    expect(updateProject).not.toHaveBeenCalled();
  });

  it("returns a complete rejected execution without an open project", () => {
    const updateProject = vi.fn();
    const dispatch = createCanvasCommandDispatcher({
      currentRef: { current: null },
      updateProject,
    });
    const command = { kind: "elements.move" as const, positions: { gateway: { x: 9, y: 10 } } };

    expect(dispatch.execute(command)).toEqual({
      status: "rejected",
      command,
      affectedRefs: [],
      warnings: [],
      reason: "No project is open.",
    });
    expect(updateProject).not.toHaveBeenCalled();
  });
});

// createProjectMutators is the wiring behind updateProject/mutateProject's
// undo/redo, extracted out of AppProvider so it's callable directly in a
// test -- there is no jsdom/happy-dom dependency in this project and
// vitest.config.ts runs tests under the "node" environment, so mounting
// AppProvider through a real DOM isn't possible here. `harness()` stands in
// for AppProvider's refs and state setters with plain objects a test fully
// controls, while still exercising the real, unmodified createProjectMutators
// (and, through it, the real history.ts ring buffer) that AppProvider wires
// up to actual React state.
function harness() {
  const historyRef = { current: createHistory() };
  const redoBufferRef: { current: Project[] } = { current: [] };
  const currentRef: { current: Project | null } = { current: project("original") };
  // applyCurrent is now the only way any of these functions assign
  // `current` -- there is no functional-updater form left to simulate, so
  // this can just write the ref directly (see reactHarness() below for the
  // harness that models the queuing gap a real AppProvider still has
  // between applyCurrent's ref write and the next render).
  const applyCurrent: ProjectMutationPorts["applyCurrent"] = (next) => { currentRef.current = next; };
  const scheduleSave = vi.fn<(next: Project) => void>();
  const syncHistoryFlags = vi.fn<() => void>();
  const mutators = createProjectMutators({
    currentRef, historyRef, redoBufferRef, applyCurrent, scheduleSave, syncHistoryFlags,
  });
  return { mutators, historyRef, redoBufferRef, currentRef, applyCurrent, scheduleSave, syncHistoryFlags };
}

describe("commitCanvasSavedViewsVia", () => {
  it("normalizes a malformed existing workspace before persisting saved views", () => {
    const h = harness();
    const current = projectWithWorkspace();
    current.canvasWorkspace = {
      schemaVersion: 0,
      layouts: { system: { "architectureElement:gateway": { x: 10, y: 20 } } },
      groups: [],
      collapsedGroupIds: [],
      lockedObjectKeys: [],
      savedViews: [],
    } as unknown as Project["canvasWorkspace"];
    h.currentRef.current = current;

    commitCanvasSavedViewsVia(h, () => [savedView("recovered")]);

    expect(h.currentRef.current?.canvasWorkspace?.schemaVersion).toBe(1);
    expect(readCanvasWorkspace(h.currentRef.current!)).toEqual(expect.objectContaining({
      savedViews: [savedView("recovered")],
    }));
    expect(h.scheduleSave).toHaveBeenCalledTimes(1);
  });

  it("owns nested saved-view presentation data after the transform returns", () => {
    const h = harness();
    h.currentRef.current = projectWithWorkspace();
    const returned: CanvasSavedView[] = [{
      ...savedView("owned"),
      viewport: { x: 20, y: 10, k: 1 },
      layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
      overlayLens: { stride: "all", focus: "all" },
    }];

    commitCanvasSavedViewsVia(h, () => returned);
    returned[0].viewport.x = 999;
    returned[0].layers.elements = false;
    returned[0].overlayLens.stride = "tampering";

    expect(h.currentRef.current?.canvasWorkspace?.savedViews).toEqual([savedView("owned")]);
    expect(h.scheduleSave.mock.calls[0][0].canvasWorkspace?.savedViews).toEqual([savedView("owned")]);
  });

  it("persists only sanitized saved views without changing analytical state or history", () => {
    const h = harness();
    const previous = projectWithWorkspace();
    const governed = ensureProjectGovernance(previous, "2026-08-26T10:00:00.000Z", "audit-genesis");
    const current = ensureProjectContinuousAssurance(governed, "2026-08-26T10:00:01.000Z", "caudit-genesis");
    h.currentRef.current = current;
    const protectedGovernance = current.governance;
    const protectedAssurance = current.continuousAssurance;
    const protectedWorkspace = structuredClone(current.canvasWorkspace);
    let received: CanvasSavedView[] | undefined;

    commitCanvasSavedViewsVia(h, (views) => {
      received = views;
      views[0].name = "Mutated only in the transform";
      return [...views, { ...savedView("review"), selected: { kind: "architectureElement", id: "missing" } }];
    });

    expect(received).toEqual([{ ...savedView("before"), name: "Mutated only in the transform" }]);
    expect(received).not.toBe(current.canvasWorkspace?.savedViews);
    expect(current.canvasWorkspace?.savedViews).toEqual([savedView("before")]);
    expect(h.currentRef.current?.updatedAt).toBe(current.updatedAt);
    expect(h.currentRef.current?.canvasWorkspace).toEqual({
      ...protectedWorkspace,
      savedViews: [
        { ...savedView("before"), name: "Mutated only in the transform" },
        savedView("review"),
      ],
    });
    expect(h.currentRef.current?.governance).toBe(protectedGovernance);
    expect(h.currentRef.current?.continuousAssurance).toBe(protectedAssurance);
    expect(h.historyRef.current.size()).toBe(0);
    expect(h.syncHistoryFlags).not.toHaveBeenCalled();
    expect(h.scheduleSave).toHaveBeenCalledTimes(1);
    expect(h.scheduleSave).toHaveBeenCalledWith(h.currentRef.current);
  });

  it("keeps the latest saved views while analytical undo and redo restore their own state", () => {
    const h = harness();
    h.currentRef.current = projectWithWorkspace();

    h.mutators.updateProject((project) => {
      const next = structuredClone(project);
      next.name = "analytical edit";
      next.canvasWorkspace!.layouts.system!["architectureElement:gateway"] = { x: 100, y: 200 };
      return next;
    }, "Rename");
    commitCanvasSavedViewsVia(h, () => [savedView("latest")]);

    h.mutators.undo();
    expect(h.currentRef.current?.name).toBe("Saved-view project");
    expect(h.currentRef.current?.canvasWorkspace?.layouts.system?.["architectureElement:gateway"]).toEqual({ x: 10, y: 20 });
    expect(h.currentRef.current?.canvasWorkspace?.savedViews).toEqual([savedView("latest")]);

    h.mutators.redo();
    expect(h.currentRef.current?.name).toBe("analytical edit");
    expect(h.currentRef.current?.canvasWorkspace?.layouts.system?.["architectureElement:gateway"]).toEqual({ x: 100, y: 200 });
    expect(h.currentRef.current?.canvasWorkspace?.savedViews).toEqual([savedView("latest")]);
  });

  it("keeps a deliberately empty current saved-view list empty through analytical undo and redo", () => {
    const h = harness();
    h.currentRef.current = projectWithWorkspace();

    h.mutators.updateProject((project) => ({ ...project, name: "analytical edit" }), "Rename");
    commitCanvasSavedViewsVia(h, () => []);

    h.mutators.undo();
    expect(h.currentRef.current?.canvasWorkspace?.savedViews).toEqual([]);
    h.mutators.redo();
    expect(h.currentRef.current?.canvasWorkspace?.savedViews).toEqual([]);
  });
});

describe("createProjectMutators", () => {
  it("preserves attached receipts across edits and undo without admitting injected receipts", () => {
    const h = harness();
    const receipt = { version: 1 as const, algorithm: "Ed25519" as const, payload: "unverified fixture", signature: "fixture" };
    h.mutators.updateProject(p => ({ ...p, name: "edited", teamApprovals: [receipt] }));
    expect(h.currentRef.current?.teamApprovals).toBeUndefined();
    h.currentRef.current = { ...h.currentRef.current!, teamApprovals: [receipt] };
    h.mutators.undo();
    expect(h.currentRef.current?.teamApprovals).toEqual([receipt]);
    h.mutators.redo();
    expect(h.currentRef.current?.teamApprovals).toEqual([receipt]);
    h.mutators.updateProject(p => ({ ...p, teamApprovals: [] }));
    expect(h.currentRef.current?.teamApprovals).toEqual([receipt]);
  });

  it("does not attach an async result to another analysis or alter its history and autosave", () => {
    const h = harness();
    const current = h.currentRef.current!;
    h.mutators.updateProject((p) => ({ ...p, description: "Narrative from another analysis" }), "Draft report narrative", "another-project");
    expect(h.currentRef.current).toBe(current);
    expect(h.historyRef.current.size()).toBe(0);
    expect(h.scheduleSave).not.toHaveBeenCalled();
    const stale = vi.fn((p: Project) => ({ ...p, description: "Outdated draft" }));
    h.mutators.updateProject(stale, "Draft report narrative", current.id, () => false);
    expect(stale).not.toHaveBeenCalled();
    expect(h.historyRef.current.size()).toBe(0);
    expect(h.scheduleSave).not.toHaveBeenCalled();
    h.mutators.updateProject((p) => ({ ...p, description: "Narrative for this analysis" }), "Draft report narrative", current.id);
    expect(h.currentRef.current?.description).toBe("Narrative for this analysis");
    expect(h.historyRef.current.size()).toBe(1);
    expect(h.scheduleSave).toHaveBeenCalledOnce();
  });

  it("keeps rejected canvas commands out of history and autosave", () => {
    const h = harness();
    const current = commandProject();
    h.currentRef.current = current;
    const dispatch = createCanvasCommandDispatcher({
      currentRef: h.currentRef,
      updateProject: h.mutators.updateProject,
    });

    expect(dispatch.execute({
      kind: "elements.move",
      positions: { missing: { x: 1, y: 2 } },
    }).status).toBe("rejected");
    expect(h.currentRef.current).toBe(current);
    expect(h.historyRef.current.size()).toBe(0);
    expect(h.historyRef.current.canUndo()).toBe(false);
    expect(h.scheduleSave).not.toHaveBeenCalled();
  });

  it("records one history entry for one keyboard boundary resize command", () => {
    const h = harness();
    const current = commandProject();
    current.architecture!.boundaries = [{
      id: "vehicle",
      name: "Vehicle",
      x: 10,
      y: 20,
      width: 540,
      height: 260,
    }];
    h.currentRef.current = current;
    const dispatch = createCanvasCommandDispatcher({
      currentRef: h.currentRef,
      updateProject: h.mutators.updateProject,
    });

    const result = dispatch.execute({
      kind: "boundary.replace-all",
      boundaries: [{ id: "vehicle", name: "Vehicle", x: 10, y: 20, width: 560, height: 260 }],
    });

    expect(result).toEqual(expect.objectContaining({
      status: "applied",
      announcement: "Trust boundary geometry updated",
    }));
    expect(h.currentRef.current?.architecture?.boundaries?.[0].width).toBe(560);
    expect(h.historyRef.current.size()).toBe(1);
    expect(h.historyRef.current.undo()?.label).toBe("Edit trust boundary");
    expect(h.scheduleSave).toHaveBeenCalledTimes(1);
  });

  it("keeps governance and continuous assurance outside reversible analytical history", () => {
    const h = harness();
    let governed = ensureProjectGovernance(newProject({ id: "p1", name: "original" }), "2026-08-25T10:00:00.000Z", "audit-genesis");
    governed = addGovernanceMember(governed, { name: "Ava", role: "owner" }, undefined, "2026-08-25T10:00:01.000Z", "owner", "audit-owner");
    governed = ensureProjectContinuousAssurance(governed, "2026-08-25T10:00:02.000Z", "caudit-genesis");
    governed = addBomComponent(governed, { name: "Gateway firmware", version: "1.0.0", type: "firmware" }, "owner", "2026-08-25T10:00:03.000Z", "component-1", "caudit-component");
    h.currentRef.current = governed;

    h.mutators.updateProject((p) => ({ ...p, name: "renamed", governance: undefined, continuousAssurance: undefined }), "Rename");
    expect(h.currentRef.current?.governance?.members).toHaveLength(1);
    expect(h.currentRef.current?.continuousAssurance?.components).toHaveLength(1);
    h.mutators.undo();
    expect(h.currentRef.current?.name).toBe("original");
    expect(h.currentRef.current?.governance?.members[0].name).toBe("Ava");
    expect(h.currentRef.current?.continuousAssurance?.components[0].name).toBe("Gateway firmware");
    h.mutators.redo();
    expect(h.currentRef.current?.name).toBe("renamed");
    expect(h.currentRef.current?.governance?.auditLog).toHaveLength(2);
    expect(h.currentRef.current?.continuousAssurance?.auditLog).toHaveLength(2);
  });

  it("commits valid governance changes without adding an undo entry", () => {
    const h = harness();
    h.currentRef.current = ensureProjectGovernance(newProject({ id: "p1" }), "2026-08-25T10:00:00.000Z", "audit-genesis");
    commitGovernanceVia(h, (project) => addGovernanceMember(
      project,
      { name: "Ava", role: "owner" },
      undefined,
      "2026-08-25T10:00:01.000Z",
      "owner",
      "audit-owner",
    ));
    expect(h.currentRef.current?.governance?.members).toHaveLength(1);
    expect(h.historyRef.current.size()).toBe(0);
    expect(h.scheduleSave).toHaveBeenCalledTimes(1);
  });

  it("commits valid continuous-assurance records without adding an undo entry", () => {
    const h = harness();
    let project = ensureProjectGovernance(newProject({ id: "p1" }), "2026-08-25T10:00:00.000Z", "audit-genesis");
    project = addGovernanceMember(project, { name: "Ava", role: "owner" }, undefined, "2026-08-25T10:00:01.000Z", "owner", "audit-owner");
    h.currentRef.current = ensureProjectContinuousAssurance(project, "2026-08-25T10:00:02.000Z", "caudit-genesis");
    commitContinuousAssuranceVia(h, (current) => addBomComponent(
      current,
      { name: "Gateway firmware", version: "1.0.0", type: "firmware" },
      "owner",
      "2026-08-25T10:00:03.000Z",
      "component-1",
      "caudit-component",
    ));
    expect(h.currentRef.current?.continuousAssurance?.components).toHaveLength(1);
    expect(h.historyRef.current.size()).toBe(0);
    expect(h.scheduleSave).toHaveBeenCalledTimes(1);
  });

  // An async producer (OSV/NVD fetch) captured a project id before its await;
  // after a project switch the commit must be refused rather than sealed into
  // the wrong analysis under the originating actor id.
  it("refuses a continuous-assurance commit targeted at another analysis", () => {
    const h = harness();
    let project = ensureProjectGovernance(newProject(), "2026-08-25T10:00:00.000Z", "audit-genesis");
    project = addGovernanceMember(project, { name: "Ava", role: "owner" }, undefined, "2026-08-25T10:00:01.000Z", "owner", "audit-owner");
    h.currentRef.current = ensureProjectContinuousAssurance(project, "2026-08-25T10:00:02.000Z", "caudit-genesis");
    const before = h.currentRef.current;
    // newProject always generates its own id (uid("prj")); read the real one back.
    const projectId = before.id;

    const refused = commitContinuousAssuranceVia(h, (current) => addBomComponent(
      current,
      { name: "Gateway firmware", version: "1.0.0", type: "firmware" },
      "owner",
      "2026-08-25T10:00:03.000Z",
      "component-x",
      "caudit-component-x",
    ), "another-project");

    expect(refused).toBe(false);
    expect(h.currentRef.current).toBe(before);
    expect(h.scheduleSave).not.toHaveBeenCalled();

    const committed = commitContinuousAssuranceVia(h, (current) => addBomComponent(
      current,
      { name: "Gateway firmware", version: "1.0.0", type: "firmware" },
      "owner",
      "2026-08-25T10:00:04.000Z",
      "component-1",
      "caudit-component",
    ), projectId);
    expect(committed).toBe(true);
    expect(h.currentRef.current?.continuousAssurance?.components).toHaveLength(1);
  });

  // A control an ordinary analytical edit creates gets its reference through
  // `updateProject`'s own `withRecordRefs(resolvePendingControls(...))` call.
  // `commitContinuousAssuranceVia` is a separate commit path (attack-knowledge apply
  // among others) that can create a registry control too (`applyAttackKnowledge` ->
  // `updateThreatFromKnowledge` -> `linkControlsByTitle`) but bypasses `updateProject`
  // entirely, so without its own call the new control would sit unreferenced until the
  // next analytical edit happened to touch the project.
  it("gives a control created via an attack-knowledge apply a reference immediately", () => {
    const h = harness();
    const threat = makeThreat({ id: "threat-1", title: "Spoof update server" });
    let project = makeProject({ id: "project-1", items: [makeItem({ id: "item-1", assets: [makeAsset({ id: "asset-1", threatScenarios: [threat] })] })] });
    project = ensureProjectGovernance(project, "2026-08-25T10:00:00.000Z", "gaudit-genesis");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, "2026-08-25T10:00:00.000Z", "owner", "gaudit-owner");
    project = ensureProjectContinuousAssurance(project, "2026-08-25T10:00:00.000Z", "caudit-genesis");
    project = publishAttackKnowledge(project, {
      kind: "control", status: "active", title: "Signed update enforcement",
      description: "Reject unsigned firmware.", source: "capec", externalId: "CAPEC-184",
      attackSteps: ["Deliver a forged firmware package"], mitigations: ["Verify update signatures"],
      componentTypes: ["firmware"],
    }, "owner", "2026-08-25T10:01:00.000Z", "knowledge-rev-1", "caudit-knowledge-1", "knowledge-1");
    h.currentRef.current = project;

    commitContinuousAssuranceVia(h, (current) =>
      applyAttackKnowledge(current, "knowledge-rev-1", "threat-1", "owner", undefined, "2026-08-25T10:02:00.000Z", "application-1", "caudit-apply"));

    const updated = h.currentRef.current!;
    const newControl = updated.controls!.find((c) => c.title === "Verify update signatures");
    expect(newControl).toBeDefined();
    expect(recordRef(updated, newControl!.id)).toBeDefined();
  });

  it("undo restores the value from before the mutation", () => {
    const { mutators, currentRef } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
    expect(currentRef.current?.name).toBe("renamed");

    mutators.undo();
    expect(currentRef.current?.name).toBe("original");
  });

  it("redo returns to the mutated value after an undo", () => {
    const { mutators, currentRef } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
    mutators.undo();
    expect(currentRef.current?.name).toBe("original");

    mutators.redo();
    expect(currentRef.current?.name).toBe("renamed");
  });

  it("schedules the autosave on undo, without recording the restore as a new history entry", () => {
    const { mutators, historyRef, scheduleSave } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
    expect(historyRef.current.size()).toBe(1);
    scheduleSave.mockClear();

    mutators.undo();

    expect(scheduleSave).toHaveBeenCalledTimes(1);
    expect(scheduleSave).toHaveBeenCalledWith(expect.objectContaining({ name: "original" }));
    // If undo pushed the restored value back onto the stack, size would be
    // back to 1 (or more); it must instead have moved to the redo stack.
    expect(historyRef.current.size()).toBe(0);
    expect(historyRef.current.canRedo()).toBe(true);
  });

  it("undo twice then redo twice walks back through the chain in order", () => {
    // Exercises redoBufferRef across more than one step -- a redo
    // implementation that used historyRef.current.redo()'s own snapshot
    // (rather than the live value undo() displaced) would pass a single-step
    // test by coincidence but desync here: after two undos this asserts the
    // *second* redo returns "b", not "a" again.
    const { mutators, currentRef } = harness();
    mutators.updateProject((p) => ({ ...p, name: "a" }), "Step 1");
    mutators.updateProject((p) => ({ ...p, name: "b" }), "Step 2");
    expect(currentRef.current?.name).toBe("b");

    mutators.undo();
    expect(currentRef.current?.name).toBe("a");
    mutators.undo();
    expect(currentRef.current?.name).toBe("original");

    mutators.redo();
    expect(currentRef.current?.name).toBe("a");
    mutators.redo();
    expect(currentRef.current?.name).toBe("b");
  });

  it("clearHistory empties the undo and redo stacks", () => {
    const { mutators, historyRef, redoBufferRef } = harness();
    // Distinct labels: two edits with the same label inside the 500ms
    // coalescing window would collapse into a single history entry, which
    // would make canUndo() false (not true) after just one undo below --
    // see history.ts's coalescing rules.
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
    mutators.updateProject((p) => ({ ...p, name: "renamed again" }), "Add note");
    mutators.undo();
    expect(historyRef.current.canUndo()).toBe(true);
    expect(historyRef.current.canRedo()).toBe(true);
    expect(redoBufferRef.current.length).toBe(1);

    mutators.clearHistory();

    expect(historyRef.current.canUndo()).toBe(false);
    expect(historyRef.current.canRedo()).toBe(false);
    expect(redoBufferRef.current.length).toBe(0);
  });

  it("defaults the label when updateProject is called without one", () => {
    const { mutators, historyRef } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }));
    expect(historyRef.current.undo()?.label).toBe("Edit");
  });

  // The StrictMode guard: src/main.tsx renders the app in React.StrictMode,
  // which deliberately invokes functions passed to a state setter twice in
  // development. If history.push lived inside the updater passed to
  // setCurrent (instead of in updateProject itself, before setCurrent is
  // ever called), this would record two entries instead of one -- see the
  // comment on ProjectMutationPorts in store.tsx.
  it("calls syncHistoryFlags on every path so canUndo/canRedo state never goes stale", () => {
    // syncHistoryFlags is how AppProvider's canUndo/canRedo state gets
    // refreshed. To be clear about what that state is and isn't: *nothing*
    // outside store.tsx and this file reads canUndo/canRedo. No Undo/Redo
    // buttons exist anywhere in the app -- undo/redo are keyboard-only
    // (shortcuts.ts) and the palette's own commands don't gate on these
    // flags. (This comment used to claim they were "what Task 7's Undo/Redo
    // buttons bind their enabled state to", which was never true and would
    // have had the next reader looking for an affordance that was never
    // built.) The flags stay because they are the only prepared surface for
    // such a control, and because commands.test.ts's AppContext stub
    // supplies them; whether to build the buttons is a design decision, not
    // a review fix.
    //
    // Dropping the syncHistoryFlags call on any path here would still be a
    // real defect the day anything binds to those flags, and the call is
    // cheap, so pin all four paths regardless.
    const { mutators, syncHistoryFlags, historyRef } = harness();

    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
    expect(syncHistoryFlags).toHaveBeenCalledTimes(1);
    expect(historyRef.current.canUndo()).toBe(true);

    mutators.undo();
    expect(syncHistoryFlags).toHaveBeenCalledTimes(2);
    expect(historyRef.current.canUndo()).toBe(false);
    expect(historyRef.current.canRedo()).toBe(true);

    mutators.redo();
    expect(syncHistoryFlags).toHaveBeenCalledTimes(3);
    expect(historyRef.current.canUndo()).toBe(true);
    expect(historyRef.current.canRedo()).toBe(false);

    mutators.clearHistory();
    expect(syncHistoryFlags).toHaveBeenCalledTimes(4);
    expect(historyRef.current.canUndo()).toBe(false);
    expect(historyRef.current.canRedo()).toBe(false);
  });

  it("schedules the autosave on redo", () => {
    // Symmetric to the undo autosave assertion above -- without it, a
    // redone value would live only in memory and be silently overwritten
    // by the next save of whatever was there before.
    const { mutators, scheduleSave } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
    mutators.undo();
    scheduleSave.mockClear();

    mutators.redo();

    expect(scheduleSave).toHaveBeenCalledTimes(1);
    expect(scheduleSave).toHaveBeenCalledWith(expect.objectContaining({ name: "renamed" }));
  });

  it("redo drains history's own redo stack, not merely observes it", () => {
    // A redo() that checked historyRef.current.canRedo() but never actually
    // called historyRef.current.redo() would restore the right live value
    // (via redoBufferRef) yet leave history's own undo/redo bookkeeping
    // untouched -- canRedo() would stay true forever and a later undo()
    // would find nothing on history's undo stack to pop. Pin the
    // bookkeeping itself, not just the value undo/redo hands back.
    const { mutators, historyRef } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
    mutators.undo();
    expect(historyRef.current.canRedo()).toBe(true);
    expect(historyRef.current.canUndo()).toBe(false);

    mutators.redo();

    expect(historyRef.current.canRedo()).toBe(false);
    expect(historyRef.current.canUndo()).toBe(true);
    expect(historyRef.current.size()).toBe(1);
    expect(historyRef.current.undo()?.snapshot.name).toBe("original");
  });

  // Task 7's undo/redo toast (spec §4.2: "a toast confirms what was undone,
  // naming the action") reads these return values directly -- before this
  // round both functions returned void, so the label a change was pushed
  // with reached nowhere past history.ts itself.
  it("undo returns the label of the change it just reverted", () => {
    const { mutators } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Add asset");
    expect(mutators.undo()).toBe("Add asset");
  });

  it("undo returns undefined when there is nothing to undo", () => {
    const { mutators } = harness();
    expect(mutators.undo()).toBeUndefined();
  });

  it("redo returns the label of the change it just reapplied", () => {
    const { mutators } = harness();
    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Add asset");
    mutators.undo();
    expect(mutators.redo()).toBe("Add asset");
  });

  it("redo returns undefined when there is nothing to redo", () => {
    const { mutators } = harness();
    expect(mutators.redo()).toBeUndefined();
  });

  // This test used to construct a fake `setCurrent` port, capture the
  // function updateProject passed it, and invoke that function twice to
  // simulate React StrictMode double-invoking a state updater -- proving
  // that history was only pushed once regardless. That's no longer
  // something this code can do: updateProject was rewritten (see the
  // comment on applyCurrent in store.tsx) to compute `next` itself and pass
  // the plain *value* to applyCurrent, never a function to any state
  // setter. There is nothing left for React (or a test) to invoke twice --
  // ProjectMutationPorts doesn't even expose a raw setCurrent anymore, so
  // this is now a type-level guarantee, not just a runtime-proven one. What
  // replaces it: a direct check that updateProject calls applyCurrent
  // exactly once, with a plain value, per call.
  it("passes applyCurrent a plain value, once, never a function to invoke", () => {
    const historyRef = { current: createHistory() };
    const redoBufferRef: { current: Project[] } = { current: [] };
    const currentRef: { current: Project | null } = { current: project("original") };
    const applyCurrentCalls: Array<Project | null> = [];
    const applyCurrent: ProjectMutationPorts["applyCurrent"] = (next) => {
      applyCurrentCalls.push(next);
      currentRef.current = next;
    };
    const mutators = createProjectMutators({
      currentRef, historyRef, redoBufferRef, applyCurrent,
      scheduleSave: vi.fn(), syncHistoryFlags: vi.fn(),
    });

    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");

    expect(applyCurrentCalls).toHaveLength(1);
    expect(applyCurrentCalls[0]).toEqual(expect.objectContaining({ name: "renamed" }));
    expect(historyRef.current.size()).toBe(1);
  });

  // IMPORTANT 2: the history snapshot must be lazy. history.push returns
  // early on a coalescing push -- the normal case while typing, one push per
  // character -- so an eagerly-evaluated `structuredClone(prev)` argument
  // deep-clones the entire project for every keystroke only for push to throw
  // it away. history.test.ts pins that push itself doesn't evaluate the thunk;
  // this pins that updateProject actually passes one, i.e. that the call site
  // benefits. Counted through structuredClone directly, which is the thing
  // whose cost this is about (+4.7ms per keystroke on a 1.9MiB project,
  // +20.8ms on a 7.5MiB one).
  it("deep-clones once, not twice, for two same-label edits inside the coalescing window", () => {
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      const { mutators, historyRef } = harness();
      // Same label, same tick -> history coalesces the second push. The
      // updater is `(p) => ({ ...p, ... })`, a shallow copy, so every
      // structuredClone counted here is a history snapshot and nothing else.
      mutators.updateProject((p) => ({ ...p, name: "a" }), "Edit");
      expect(clone).toHaveBeenCalledTimes(1);

      mutators.updateProject((p) => ({ ...p, name: "ab" }), "Edit");
      expect(clone).toHaveBeenCalledTimes(1);
      expect(historyRef.current.size()).toBe(1);

      // Not vacuous: a non-coalescing push still costs its one clone.
      mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
      expect(clone).toHaveBeenCalledTimes(2);
      expect(historyRef.current.size()).toBe(2);
    } finally {
      clone.mockRestore();
    }
  });

  it("still snapshots the pre-change project, and undo still returns to it", () => {
    // The laziness must not change *what* is recorded: history.push invokes
    // the thunk synchronously, before updateProject applies `fn`, so the
    // entry still holds the state from before the change -- and it is a deep
    // copy, not a live reference into the project that is about to be
    // mutated in place by mutateProjectVia.
    const { mutators, currentRef, historyRef } = harness();
    const before = currentRef.current as Project;

    mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");

    const entry = historyRef.current.undo();
    expect(entry?.snapshot.name).toBe("original");
    expect(entry?.snapshot).not.toBe(before);
  });

  it("assigns a reference to every record a mutation creates and releases it on undo", () => {
    const h = harness();
    h.currentRef.current = withRecordRefs(makeProject());

    h.mutators.updateProject((prev) => {
      const clone = structuredClone(prev);
      clone.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-new" }));
      return clone;
    }, "Add threat scenario");
    expect(h.currentRef.current?.recordRefs?.byId["thr-new"]).toBe("TS-001");
    expect(h.currentRef.current?.recordRefs?.next.TS).toBe(2);

    h.mutators.undo();
    // The mapping is released -- the record is gone -- but the counter that
    // minted TS-001 must not roll back with it: a sealed baseline or export
    // may already cite TS-001, so the next threat scenario has to be TS-002,
    // never a second TS-001.
    expect(h.currentRef.current?.recordRefs?.byId["thr-new"]).toBeUndefined();
    expect(h.currentRef.current?.recordRefs?.next.TS).toBe(2);

    h.mutators.updateProject((prev) => {
      const clone = structuredClone(prev);
      clone.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-new-2" }));
      return clone;
    }, "Add threat scenario");
    expect(h.currentRef.current?.recordRefs?.byId["thr-new-2"]).toBe("TS-002");
  });

  // The second choke point (updateProject itself) resolves staged titles on the very edit
  // that inserted them -- a producer never has to reach for the project's own registry to
  // link by title; it stages titles and the store resolves them immediately.
  it("resolves a producer's staged pendingControlTitles on the very edit that inserted it", () => {
    const h = harness();
    h.currentRef.current = withRecordRefs(makeProject());

    h.mutators.updateProject((prev) => {
      const clone = structuredClone(prev);
      clone.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-new", pendingControlTitles: ["Secure boot"] }));
      return clone;
    }, "Add threat scenario");

    const threat = h.currentRef.current!.items[0].assets[0].threatScenarios[0];
    expect(threat.pendingControlTitles).toBeUndefined();
    expect(threat.controlLinks).toEqual([{ controlId: h.currentRef.current!.controls![0].id }]);
    expect(h.currentRef.current!.controls![0].title).toBe("Secure boot");
  });
});

// mutateProjectVia is what AppProvider's real mutateProject is a thin
// useCallback wrapper around -- there is no DOM under vitest to mount
// AppProvider and observe mutateProject itself, so this is the only place
// its label-forwarding and clone-not-mutate-in-place behavior are pinned
// directly. commands.test.ts separately proves commands.ts *passes* the
// right label to app.mutateProject; this proves the store's own plumbing
// actually forwards what it's given instead of dropping it on the floor.
describe("mutateProjectVia", () => {
  it("forwards the label to updateProject unchanged", () => {
    const calls: Array<{ label: string | undefined }> = [];
    const updateProject = (_fn: (p: Project) => Project, label?: string) => { calls.push({ label }); };

    mutateProjectVia(updateProject, (p) => { p.name = "mutated"; }, "Add asset");

    expect(calls).toHaveLength(1);
    expect(calls[0].label).toBe("Add asset");
  });

  // Not "defaults to Edit" -- updateProject itself already owns that
  // default (see store.test.ts's "defaults the label when updateProject is
  // called without one" above). Pinning that mutateProjectVia passes
  // `undefined` through, rather than substituting its own default, is what
  // keeps the two functions from disagreeing about what "no label" means.
  it("passes label through as undefined when the caller supplies none", () => {
    const calls: Array<{ label: string | undefined }> = [];
    const updateProject = (_fn: (p: Project) => Project, label?: string) => { calls.push({ label }); };

    mutateProjectVia(updateProject, (p) => { p.name = "mutated"; });

    expect(calls).toHaveLength(1);
    expect(calls[0].label).toBeUndefined();
  });

  it("hands updateProject a function that mutates a clone, leaving the original project object untouched", () => {
    const original = project("original");
    const capturedFns: Array<(p: Project) => Project> = [];
    const updateProject = (fn: (p: Project) => Project) => { capturedFns.push(fn); };

    mutateProjectVia(updateProject, (p) => { p.name = "changed"; });

    expect(capturedFns).toHaveLength(1);
    const produced = capturedFns[0](original);
    expect(original.name).toBe("original");
    expect(produced.name).toBe("changed");
    expect(produced).not.toBe(original);
  });
});

// runScheduledSave is what scheduleSave's 700ms debounce timer actually runs
// once it fires -- extracted the same way mutateProjectVia is above, since
// there's no DOM under vitest to mount AppProvider and let its real
// window.setTimeout fire. The bug this pins: persistProject (AppProvider)
// never rethrows -- it sets saveState to "saved" on every success path and
// "error" in its own catch, then returns normally either way -- so a naive
// `.then(() => setSaveState("saved"))` chained onto it fires unconditionally,
// clobbering an "error" outcome back to "saved". A user editing a project
// whose Tauri save_project invoke is failing would see "All changes saved"
// for work that was never persisted. runScheduledSave must not do that: it
// awaits persistProject and reports nothing further of its own.
describe("runScheduledSave", () => {
  // `nothingDeleted` stands in for AppProvider's real
  // `(id) => deletedIds.current.has(id)` on the paths where no project has
  // been deleted -- the guard's own behaviour is pinned in its own describe
  // block below.
  const nothingDeleted = () => false;

  it("leaves saveState as \"error\" after a failing persistProject, not \"saved\"", async () => {
    const states: SaveState[] = [];
    const setSaveState = (s: SaveState) => { states.push(s); };
    // Stands in for the real persistProject's catch branch: it sets "error"
    // itself and resolves normally (never rejects), exactly like the real
    // Tauri failure path.
    const persistProject = async (_p: Project) => { setSaveState("error"); };

    await runScheduledSave(persistProject, setSaveState, project("p1"), nothingDeleted);

    expect(states).toEqual(["saving", "error"]);
  });

  it("leaves saveState as \"saved\" after a successful persistProject", async () => {
    const states: SaveState[] = [];
    const setSaveState = (s: SaveState) => { states.push(s); };
    const persistProject = async (_p: Project) => { setSaveState("saved"); };

    await runScheduledSave(persistProject, setSaveState, project("p1"), nothingDeleted);

    expect(states).toEqual(["saving", "saved"]);
  });

  it("passes the project through to persistProject unchanged", async () => {
    const calls: Project[] = [];
    const persistProject = async (p: Project) => { calls.push(p); };
    const target = project("p2");

    await runScheduledSave(persistProject, () => {}, target, nothingDeleted);

    expect(calls).toEqual([target]);
  });
});

// IMPORTANT 1: a deleted project must not be resurrected by its own pending
// autosave. scheduleSave's 700ms debounce closes over the project *value*, so
// the queued callback still holds a full copy of a project that deleteProject
// has since removed -- and window.confirm ("This cannot be undone") blocks the
// event loop, so an already-expired timer's task is still queued when the
// delete runs. Phase 4 made this reachable from the dashboard: Cmd-Z/Cmd-Shift-Z
// now schedule a save from a document-level listener with no view guard, so the
// timer can be armed for the open project while the user is looking at its
// delete button.
//
// deleteProject cancels that timer (pinned separately, against store.tsx's
// source, below -- it lives inside AppProvider where there is no DOM to mount
// it against); this is the belt-and-braces half that also covers a save
// scheduled for a project openProject has since replaced as current.
describe("runScheduledSave — deleted projects", () => {
  it("does not write a project that has been deleted since the save was scheduled", async () => {
    const written: Project[] = [];
    const states: SaveState[] = [];
    const doomed = project("about to be deleted");
    const deleted = new Set([doomed.id]);

    await runScheduledSave(
      async (p) => { written.push(p); },
      (s) => { states.push(s); },
      doomed,
      (id) => deleted.has(id),
    );

    expect(written).toEqual([]);
    // And it must report nothing either: "All changes saved" for a project
    // that was just deleted, with none open, is its own bug.
    expect(states).toEqual([]);
  });

  it("still writes a project whose id was never deleted, even after some other project was", async () => {
    // Non-vacuous companion to the case above: a guard that bailed
    // unconditionally would pass that test and silently stop autosaving
    // everything. Different id, same deleted set.
    const written: Project[] = [];
    const survivor = { ...project("still here"), id: "p-survivor" } as Project;
    const deleted = new Set(["p-deleted"]);

    await runScheduledSave(
      async (p) => { written.push(p); },
      () => {},
      survivor,
      (id) => deleted.has(id),
    );

    expect(written).toEqual([survivor]);
  });

  it("asks about the project it is about to write, not about whatever is current", async () => {
    // The guard is "has this project been deleted", not "is this project
    // still the current one" -- those differ, and the second would be wrong:
    // openProject replaces `current` without cancelling or flushing the
    // debounce, so editing a project and opening another within 700ms leaves
    // a pending save for a project that is no longer current but very much
    // still exists. That save has to land, not be dropped.
    const asked: string[] = [];
    const target = { ...project("not current any more"), id: "p-was-current" } as Project;
    const written: Project[] = [];

    await runScheduledSave(
      async (p) => { written.push(p); },
      () => {},
      target,
      (id) => { asked.push(id); return false; },
    );

    expect(asked).toEqual(["p-was-current"]);
    expect(written).toEqual([target]);
  });
});

// importProjectVia is importProject's actual behavior, extracted the same way
// runScheduledSave above is: no DOM under vitest to mount AppProvider and
// drive its own saveTimer/refreshProjects/clearHistory plumbing. Stands in
// for AppProvider's real ports with plain trackers a test fully controls.
function importProjectHarness(overrides: Partial<ImportProjectPorts> = {}) {
  const saveTimer: { current: number | null } = { current: null };
  const currentRef: { current: Project | null } = { current: null };
  const deletedIds: { current: Set<string> } = { current: new Set() };
  const clearedTimers: number[] = [];
  const calls: string[] = [];
  const applied: Project[] = [];
  const views: string[] = [];
  const ports: ImportProjectPorts = {
    saveTimer,
    currentRef,
    deletedIds,
    clearTimer: (id) => { clearedTimers.push(id); },
    validatePrepared: () => null,
    captureFeasibilityMethod: (p) => withFeasibilityMethod(p, "average"),
    persistProject: async (_p) => { calls.push("persistProject"); return true; },
    shouldOpen: () => true,
    finishReplacement: () => {},
    refreshProjects: async () => { calls.push("refreshProjects"); },
    clearHistory: () => { calls.push("clearHistory"); },
    applyCurrent: (p) => { calls.push("applyCurrent"); applied.push(p); },
    setView: (v) => { calls.push("setView"); views.push(v); },
    ...overrides,
  };
  return { ports, saveTimer, currentRef, deletedIds, clearedTimers, calls, applied, views };
}

describe("importProjectVia", () => {
  // The Critical this wave fixes: delete a project, then re-import its own
  // export. deleteProject's `deletedIds` guard (see runScheduledSave above)
  // is meant to stop a stale autosave from resurrecting a project that no
  // longer exists -- but import hands the same id back to a brand new, very
  // much live project, and nothing before this fix ever told the guard that.
  // Every edit after the import would schedule an autosave that silently
  // bailed on `isDeleted`, before ever reporting "saving", so the indicator
  // kept saying "saved" while nothing was actually being written.
  it("re-admits a previously deleted id so autosave persists it again", async () => {
    const incoming = makeProject({ id: "prj-1" });
    const { ports, deletedIds } = importProjectHarness();
    deletedIds.current.add("prj-1");

    const result = await importProjectVia(ports, incoming);

    expect(result?.id).toBe("prj-1");
    expect(deletedIds.current.has("prj-1")).toBe(false);

    // The regression itself: runScheduledSave must no longer bail for this id.
    const written: Project[] = [];
    const states: SaveState[] = [];
    await runScheduledSave(
      async (p) => { written.push(p); },
      (s) => { states.push(s); },
      incoming,
      (id) => deletedIds.current.has(id),
    );
    expect(written).toEqual([incoming]);
    expect(states).toEqual(["saving"]);
  });

  it("cancels a pending autosave timer for the project being replaced", async () => {
    const incoming = makeProject({ id: "prj-1" });
    const { ports, saveTimer, currentRef, clearedTimers } = importProjectHarness();
    saveTimer.current = 42;
    currentRef.current = makeProject({ id: "prj-1" });

    await importProjectVia(ports, incoming);

    expect(clearedTimers).toEqual([42]);
    expect(saveTimer.current).toBeNull();
  });

  it("leaves a pending autosave timer for a different open project alone", async () => {
    const incoming = makeProject({ id: "prj-1" });
    const { ports, saveTimer, currentRef, clearedTimers } = importProjectHarness();
    saveTimer.current = 42;
    currentRef.current = makeProject({ id: "prj-other" });

    await importProjectVia(ports, incoming);

    expect(clearedTimers).toEqual([]);
    expect(saveTimer.current).toBe(42);
  });

  it("returns null and never opens the project when persistProject resolves false", async () => {
    const incoming = makeProject({ id: "prj-1" });
    const { ports, calls, applied, views } = importProjectHarness({
      persistProject: async () => { calls.push("persistProject"); return false; },
    });

    const result = await importProjectVia(ports, incoming);

    expect(result).toBeNull();
    expect(calls).toEqual(["persistProject"]);
    expect(applied).toEqual([]);
    expect(views).toEqual([]);
  });

  it("on success: persists, refreshes, clears history, applies, then opens, in that order", async () => {
    const incoming = makeProject({ id: "prj-1" });
    const { ports, calls, applied, views } = importProjectHarness();

    const result = await importProjectVia(ports, incoming);

    expect(calls).toEqual(["persistProject", "refreshProjects", "clearHistory", "applyCurrent", "setView"]);
    expect(applied).toHaveLength(1);
    expect(applied[0].id).toBe(incoming.id);
    expect(views).toEqual(["tara"]);
    expect(result?.id).toBe(incoming.id);
  });

  // P1 from integration review: the stamped object — not a disk-only copy —
  // must become the open project. A bare legacy import stamped only inside
  // the persist path left `current` unstamped, so its method resolved through
  // the device default forever and toggling the default silently re-rated an
  // imported analysis.
  it("stamps a bare legacy import once, and opens that same stamped object", async () => {
    const incoming = makeProject({ id: "prj-1" }); // no feasibilityMethod
    const persisted: Project[] = [];
    const captured: number[] = [];
    const { ports, applied } = importProjectHarness({
      captureFeasibilityMethod: (p) => { captured.push(1); return withFeasibilityMethod(p, "max"); },
      persistProject: async (p) => { persisted.push(p); return true; },
    });

    const result = await importProjectVia(ports, incoming);

    expect(captured).toHaveLength(1);                      // one captured default, not per-consumer reads
    expect(persisted[0].feasibilityMethod).toBe("max");    // what disk gets
    expect(applied[0]).toBe(persisted[0]);                 // what memory gets: the SAME object
    expect(applied[0].feasibilityMethod).toBe("max");
    expect(result).toBe(persisted[0]);
  });

  it("keeps a stored import method; the capture never overrides the file's choice", async () => {
    const incoming = { ...makeProject({ id: "prj-1" }), feasibilityMethod: "average" as const };
    const { ports, applied } = importProjectHarness({
      captureFeasibilityMethod: (p) => withFeasibilityMethod(p, "max"),
    });

    await importProjectVia(ports, incoming);

    expect(applied[0].feasibilityMethod).toBe("average");
  });

  // P2 from integration review: preparation (ensureProtectedProjectState)
  // throws for a corrupt import — and before this fix's reorder it ran after
  // the same-id pending autosave was already cancelled, so a rejected import
  // silently dropped the open project's last edit out of its debounce.
  it("rejects a corrupt import before touching any lifecycle state", async () => {
    const incoming = {
      ...makeProject({ id: "prj-1" }),
      continuousAssurance: { schemaVersion: 999 } as unknown as Project["continuousAssurance"],
    };
    const { ports, saveTimer, currentRef, deletedIds, clearedTimers, calls, applied } = importProjectHarness();
    saveTimer.current = 42;
    currentRef.current = makeProject({ id: "prj-1" }); // same id: the timer IS this import's to cancel
    deletedIds.current.add("prj-1");

    await expect(importProjectVia(ports, incoming)).rejects.toThrow(/schema version/);

    expect(clearedTimers).toEqual([]);            // pending autosave untouched
    expect(saveTimer.current).toBe(42);
    expect(deletedIds.current.has("prj-1")).toBe(true); // id not re-admitted
    expect(calls).toEqual([]);                    // nothing persisted, refreshed or applied
    expect(applied).toEqual([]);
  });

  // Post-migration validation gate (integration round 2): migrations can
  // create states no raw-file check can see -- the legacy bare-string
  // mitigation fold generates deterministic ctl_<sha16> ids that can collide
  // with ids already in the tree. The gate validates the PREPARED object
  // (migrated + stamped) and must reject before any lifecycle mutation.
  it("rejects on the post-migration validator's sentence, before any lifecycle mutation", async () => {
    const incoming = makeProject({ id: "prj-1" });
    const { ports, saveTimer, currentRef, clearedTimers, calls, applied, deletedIds } = importProjectHarness({
      validatePrepared: () => "a control id collides with a legacy-migrated control",
    });
    saveTimer.current = 42;
    currentRef.current = makeProject({ id: "prj-1" });
    deletedIds.current.add("prj-1");

    await expect(importProjectVia(ports, incoming)).rejects.toThrow("a control id collides with a legacy-migrated control");

    expect(clearedTimers).toEqual([]);
    expect(saveTimer.current).toBe(42);
    expect(deletedIds.current.has("prj-1")).toBe(true);
    expect(calls).toEqual([]);
    expect(applied).toEqual([]);
  });
});

// harness() above applies applyCurrent(...) synchronously and refreshes
// currentRef in the same call -- accurate enough for the single-mutator
// tests above, but not what React actually does: AppProvider's real
// setCurrent(...) only *queues* an update, and currentRef.current only
// refreshes at the next render's render-body assignment
// (`currentRef.current = current;`) -- applyCurrent's own eager write closes
// most of that gap, but a *render* still has to happen before `current`
// itself (as opposed to the ref) reflects a queued update. reactHarness()
// below models the queuing explicitly: setCurrent pushes onto a queue, and
// only an explicit render() call applies it -- so a test can express "no
// render happened between these two calls" instead of that being silently
// impossible to represent. (Nothing in createProjectMutators passes a
// function to setCurrent any more -- applyCurrent is plain-value-only, see
// its type -- but this harness keeps the general queue model anyway, since
// it stands in for AppProvider's real setCurrent, which is an ordinary
// React dispatch function capable of either form.)
//
// This is what actually proves the Critical fix: without every direct
// assignment to `current` in store.tsx (openProject/closeProject/
// createProject/deleteProject, undo/redo, and updateProject) going through
// applyCurrent, which writes currentRef.current immediately, a same-tick
// sequence with no render in between reads a stale ref -- exactly
// Dashboard.tsx's "load sample project", where createProject's
// applyCurrent(p) is immediately followed by a synchronous
// mutateProject(seed) call, and in the packaged Tauri build the `await`s
// inside createProject resume from a microtask that runs before the next
// render.
function reactHarness(initial: Project | null) {
  const historyRef = { current: createHistory() };
  const redoBufferRef: { current: Project[] } = { current: [] };
  const currentRef: { current: Project | null } = { current: initial };
  let state: Project | null = initial;
  const queue: Array<Project | null | ((prev: Project | null) => Project | null)> = [];
  const setCurrent = (next: Project | null | ((prev: Project | null) => Project | null)) => { queue.push(next); };
  // Applies whatever's queued, in order, then refreshes currentRef -- the
  // same two things a real React commit followed by store.tsx's render-body
  // `currentRef.current = current;` do together.
  const render = () => {
    for (const next of queue) {
      state = typeof next === "function" ? (next as (p: Project | null) => Project | null)(state) : next;
    }
    queue.length = 0;
    currentRef.current = state;
  };
  // Mirrors AppProvider's real applyCurrent: update the ref immediately, in
  // addition to the (queued) setCurrent -- never rely on the next render to
  // do it. Passed to createProjectMutators below (so undo()/redo()/
  // updateProject all use it, same as production) and also returned
  // directly, standing in for openProject/createProject/closeProject/
  // deleteProject's own applyCurrent calls, which live in AppProvider and
  // can't be invoked directly here.
  const applyCurrent: ProjectMutationPorts["applyCurrent"] = (next) => { currentRef.current = next; setCurrent(next); };
  const scheduleSave = vi.fn<(next: Project) => void>();
  const syncHistoryFlags = vi.fn<() => void>();
  const mutators = createProjectMutators({
    currentRef, historyRef, redoBufferRef, applyCurrent, scheduleSave, syncHistoryFlags,
  });
  return {
    mutators, historyRef, redoBufferRef, currentRef, scheduleSave, syncHistoryFlags,
    render, applyCurrent, getState: () => state,
  };
}

describe("createProjectMutators against React's actual setCurrent timing", () => {
  it("Case A -- seeding a freshly created project with no render in between is not dropped", () => {
    // Nothing was open before (the common path: a fresh app, "load sample
    // project"). createProject's fixed sequence: eagerly sync the ref,
    // *then* the (queued) setCurrent -- no render runs before the seed.
    const h = reactHarness(null);
    h.applyCurrent(project("fresh"));

    // Dashboard.tsx's seeding call, synchronous and immediate -- mutateProject
    // is just updateProject's clone-and-mutate wrapper.
    h.mutators.updateProject((p) => ({ ...p, name: "fresh+seeded" }), "Seed");
    h.render();

    expect(h.getState()?.name).toBe("fresh+seeded");
  });

  it("Case B -- seeding a freshly created project never pushes the previous project's snapshot into its history", () => {
    // A project was already open (the user navigated to the dashboard
    // without closing it, then created a new/sample project).
    const h = reactHarness(project("old"));
    // createProject clears history before assigning current -- replicate
    // that so the scenario matches production exactly.
    h.historyRef.current.clear();
    h.redoBufferRef.current = [];
    h.applyCurrent(project("fresh"));

    h.mutators.updateProject((p) => ({ ...p, name: "fresh+seeded" }), "Seed");
    h.render();

    expect(h.getState()?.name).toBe("fresh+seeded");
    // The one history entry that exists must be a snapshot of the *fresh*
    // project, never the old one -- otherwise undoing the seed would jump
    // back to the previous, unrelated project instead of pre-seed "fresh".
    expect(h.historyRef.current.size()).toBe(1);
    expect(h.historyRef.current.undo()?.snapshot.name).toBe("fresh");
  });

  it("same-tick undo(); undo() with no render in between still produces the correct redo sequence", () => {
    // IMPORTANT 1: harness() above refreshes currentRef synchronously inside
    // its own setCurrent, so it cannot see this -- every mutator call there
    // is implicitly "as if a render happened immediately after". This
    // harness makes the no-render-in-between case representable, which is
    // exactly what undo()/redo()'s own eager ref writes (see store.tsx) are
    // for.
    const h = reactHarness(project("original"));
    h.mutators.updateProject((p) => ({ ...p, name: "a" }), "Step 1");
    h.render();
    h.mutators.updateProject((p) => ({ ...p, name: "b" }), "Step 2");
    h.render();
    expect(h.getState()?.name).toBe("b");

    // No render() between these two undos.
    h.mutators.undo();
    h.mutators.undo();
    h.render();
    expect(h.getState()?.name).toBe("original");

    // The redo sequence is what actually catches a stale-ref regression: a
    // second undo() that read a stale (pre-first-undo) currentRef would
    // stash the wrong "displaced" value, and the *first* redo below would
    // come back as "b" again instead of "a".
    h.mutators.redo();
    h.render();
    expect(h.getState()?.name).toBe("a");
    h.mutators.redo();
    h.render();
    expect(h.getState()?.name).toBe("b");
  });

  it("two mutateProject calls in one tick, with distinct labels, push different snapshots (Task 7 arms this)", () => {
    // updateProject reads currentRef.current for the history snapshot. Two
    // synchronous updateProject calls with NO render in between -- exactly
    // what a handler calling mutateProject twice in a row does -- must each
    // see the *other's* result, not the same stale "before" state twice.
    // Today (before this round's fix) both calls read S0 -- React's queued
    // functional updaters still thread the *project value* through
    // correctly (state ends up S2, asserted below), but history ends up
    // with two entries that both hold S0, so undo lands on S0 twice and S1
    // is unreachable. It's currently masked because every real call site
    // uses the same default label, and same-label same-millisecond pushes
    // coalesce into one entry, which happens to hold the right thing (S0)
    // by accident. Distinct labels -- which Task 7 introduces so its undo
    // toast can name the action -- remove that mask.
    const h = reactHarness(project("S0"));
    h.mutators.updateProject((p) => ({ ...p, name: "S1" }), "Step 1");
    h.mutators.updateProject((p) => ({ ...p, name: "S2" }), "Step 2");
    h.render();

    // The live project value is correct either way -- this alone would not
    // catch the bug.
    expect(h.getState()?.name).toBe("S2");
    expect(h.historyRef.current.size()).toBe(2);

    // This is what catches it: undo must walk S2 -> S1 -> S0, not S0 twice.
    h.mutators.undo();
    h.render();
    expect(h.getState()?.name).toBe("S1");
    h.mutators.undo();
    h.render();
    expect(h.getState()?.name).toBe("S0");
  });
});

// The applyCurrent rule (see its definition and the comment on
// ProjectMutationPorts in store.tsx) is now a type-level guarantee inside
// createProjectMutators -- there is no `setCurrent` port left for
// updateProject/undo/redo to call even if someone wanted to. It is *not* a
// type-level guarantee inside AppProvider itself: AppProvider still holds
// the real `setCurrent` closure from useState (applyCurrent needs it), so
// nothing in the type system stops a future direct-assignment call site
// there (a project-import path, a revert-to-revision, anything) from
// calling it directly instead of going through applyCurrent, the way
// openProject/closeProject/createProject/deleteProject used to before this
// was introduced -- silently reopening the Critical bug this fixed. That's
// a shape-of-the-source property, not a type property, so it's pinned by
// reading the actual source, the same technique scripts/lint-styles.mjs
// uses to enforce "no raw color literals outside tokens.css".
describe("store.tsx applyCurrent invariant", () => {
  it("has no direct setCurrent(...) call for the current project outside applyCurrent", () => {
    const source = storeSource;
    // Strip comments first -- both styles, `//` lines and `/** ... */`
    // blocks -- since this file's own comments (including this test's, and
    // the docblocks on ProjectMutationPorts/applyCurrent) mention
    // "setCurrent(...)" several times in prose explaining the rule this
    // test pins, which would otherwise count as false matches. (The first
    // version of this test only stripped `//` lines and missed a
    // `/** */` docblock occurrence -- caught immediately by this test
    // itself going red with 2 matches instead of 1 the first time a
    // docblock mentioned "setCurrent(" -- which is exactly the kind of
    // self-correcting feedback this test is supposed to provide.) There is
    // no "//" or "/*" inside a string literal anywhere in store.tsx (no
    // URLs, no comment-like content in a template string) to worry about
    // cutting off mid-statement; if that ever changes this heuristic needs
    // revisiting.
    const codeOnly = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .map((line) => line.split("//")[0])
      .join("\n");

    // A bare call to the `setCurrent` closure itself -- not the
    // `const [current, setCurrent] = useState(...)` declaration, which has
    // no "(" immediately after the identifier and so never matches, and not
    // a call through some other object (nothing currently has one, but the
    // (?<![.\w]) guard means a hypothetical `ports.setCurrent(...)` still
    // wouldn't count as a bare call either). `\s*` before the paren, not a
    // literal `(` -- the first version of this pattern required the paren
    // immediately adjacent, so `setCurrent (null)` (one space) evaded it
    // entirely: injected into deleteProject during review, it left this
    // test green with the Critical live on that path. There is no
    // ESLint/formatter in this project to rule the spacing out structurally.
    const bareCallPattern = /(?<![.\w])setCurrent\s*\(/g;
    const allBareCalls = codeOnly.match(bareCallPattern) ?? [];
    expect(allBareCalls.length).toBe(1);

    // And that one call must be the one inside applyCurrent's own body --
    // not just "exactly one somewhere", which could pass by coincidence if
    // a future edit moved the legitimate call and added a stray one
    // elsewhere.
    const applyCurrentBody = codeOnly.match(
      /const applyCurrent = useCallback\(\(next: Project \| null\) => \{[\s\S]*?\}, \[\]\);/,
    );
    expect(applyCurrentBody).not.toBeNull();
    expect(applyCurrentBody?.[0].match(bareCallPattern)?.length).toBe(1);

    // The body containing exactly one setCurrent(...) call proves nobody
    // else *dispatches* current -- it does not prove applyCurrent actually
    // keeps the ref in sync before doing so. Deleting
    // `currentRef.current = next;` from applyCurrent reopens the Critical
    // in full (currentRef.current would silently stop tracking `current`
    // at all) while leaving this file's shape -- one setCurrent(...) call,
    // inside applyCurrent -- completely unchanged, so every check above
    // would still pass. This is the one line the entire round 1-3 fix
    // rests on; pin it directly rather than trusting the shape around it.
    expect(applyCurrentBody?.[0]).toContain("currentRef.current = next");
  });
});

// IMPORTANT 1, the half that lives inside AppProvider. deleteProject and
// scheduleSave are closures over React refs and window.setTimeout; vitest runs
// this project under the "node" environment with no jsdom, so there is no way
// to mount AppProvider and drive them. Their *shape* is still a real property
// of the source, pinned the same way the applyCurrent invariant above is (and
// the same way scripts/lint-styles.mjs pins "no raw color literals"). The
// behaviour these two lines feed -- runScheduledSave's own bail -- is pinned
// properly, against the real function, in "runScheduledSave — deleted
// projects" above.
describe("store.tsx deleteProject autosave invariant", () => {
  /** store.tsx with comments removed -- this file's own prose describes the
   *  very lines being matched. Same treatment as the applyCurrent guard. */
  function codeOnly(): string {
    return storeSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .map((line) => line.split("//")[0])
      .join("\n");
  }

  function bodyOf(declaration: string): string {
    // Every useCallback in AppProvider closes with a dependency array at two
    // spaces of indentation, and nothing inside a body is indented that
    // shallowly, so the first "\n  );" after the declaration ends it.
    const match = codeOnly().match(new RegExp(`const ${declaration} = useCallback\\([\\s\\S]*?\\n  \\);`));
    expect(match, `could not find ${declaration}'s useCallback body in store.tsx`).not.toBeNull();
    return match?.[0] ?? "";
  }

  it("cancels the pending autosave debounce before the project can go away", () => {
    // Without this, the 700ms timer armed by the user's last edit (or by
    // Cmd-Z, which Phase 4 lets them press on the dashboard) fires after the
    // delete and writes its captured copy of the project straight back to
    // storage -- the project reappears on the next refresh, having been
    // deleted behind an explicit "This cannot be undone" confirmation.
    // closeProject has always done this; deleteProject never touched
    // saveTimer at all.
    const body = bodyOf("deleteProject");
    expect(body).toContain("window.clearTimeout(saveTimer.current)");

    // ...and before anything that removes the project or yields to the event
    // loop, since the queued timer task runs at the first yield.
    const cancelAt = body.indexOf("window.clearTimeout(saveTimer.current)");
    expect(cancelAt).toBeGreaterThanOrEqual(0);
    expect(cancelAt).toBeLessThan(body.indexOf("await"));
    expect(cancelAt).toBeLessThan(body.indexOf(".archive(id, entryId, deletedAt)"));
  });

  it("freezes edits before flushing and marks deletion only after pending edits are saved", () => {
    // The belt-and-braces half: the cancel above is conditional on the
    // deleted project being the current one (cancelling unconditionally would
    // throw away an unrelated open project's unsaved edit), and under Tauri
    // the delete yields at its invoke. Recording the id synchronously means a
    // timer that fires during either gap still finds out.
    const body = bodyOf("deleteProject");
    const recordAt = body.indexOf("deletedIds.current.add(id)");
    expect(recordAt).toBeGreaterThanOrEqual(0);
    expect(body.indexOf("trashBusyIds.current.add(id)")).toBeLessThan(body.indexOf("await"));
    expect(recordAt).toBeGreaterThan(body.indexOf("await projectSaves.flush()"));
    expect(recordAt).toBeLessThan(body.indexOf('invoke("trash_project"'));
  });

  it("scheduleSave actually hands runScheduledSave that deleted-id check", () => {
    // Without this wiring the unit-tested guard would be dead code in the
    // running app: runScheduledSave would be called with something that
    // always answers "not deleted".
    expect(bodyOf("scheduleSave")).toContain("deletedIds.current.has(id)");
  });
});

// IMPORTANT 2, the same half-inside-AppProvider situation as the deleteProject
// pins above: loadProject is a closure over Tauri IPC / webStore and React
// refs, which this node-environment suite has no DOM to mount. The chain check
// itself is a pure exported helper (tested directly below); its wiring inside
// loadProject — on the POST-migration state, through the de-duplicating
// notifyStorageWarning, before the project is returned — is pinned at source
// exactly the way the applyCurrent and deleteProject guards above are.
describe("continuousAssuranceLoadWarning", () => {
  const T0 = "2026-08-25T10:00:00.000Z";

  function assured(): Project {
    return ensureProjectContinuousAssurance(makeProject({ id: "project-1" }), T0, "caudit-genesis");
  }

  it("warns with the verifier's own reason when the opened history was tampered", () => {
    const project = assured();
    const tampered = structuredClone(project.continuousAssurance!);
    tampered.auditLog[0].summary = "Altered after sealing";
    expect(continuousAssuranceLoadWarning({ ...project, continuousAssurance: tampered }))
      .toBe('Continuous-assurance history in "Fixture project" needs review: a continuous-assurance audit entry was modified.');
  });

  it("stays silent for a verifying history, and for projects that predate the subsystem", () => {
    expect(continuousAssuranceLoadWarning(assured())).toBeUndefined();
    const bare = makeProject({ id: "project-2" });
    expect(bare.continuousAssurance).toBeUndefined();
    expect(continuousAssuranceLoadWarning(bare)).toBeUndefined();
  });

  it("answers a bounded sentence — never a throw — for a malformed state, so the project still opens", () => {
    const project = assured();
    const truncated = { schemaVersion: 2 } as unknown as Project["continuousAssurance"];
    expect(continuousAssuranceLoadWarning({ ...project, continuousAssurance: truncated }))
      .toBe('Continuous-assurance history in "Fixture project" needs review: it is malformed and cannot be verified.');
  });

  it("wires the check into loadProject after the protected-state migration, through the de-duplicating notifier", () => {
    // store.tsx with comments removed, so this file's own prose cannot satisfy
    // the pin — same treatment as the applyCurrent guard.
    const codeOnly = storeSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .map((line) => line.split("//")[0])
      .join("\n");
    const body = codeOnly.match(
      /const loadProject = useCallback\(async \(id: string\): Promise<Project \| null> => \{[\s\S]*?\}, \[notifyStorageWarning, recordProjectRecovery\]\);/,
    );
    expect(body, "could not find loadProject's useCallback body in store.tsx").not.toBeNull();
    const wiring = body?.[0].indexOf("notifyStorageWarning(continuousAssuranceLoadWarning(project))") ?? -1;
    expect(wiring).toBeGreaterThanOrEqual(0);
    // Judged on the POST-migration state: a v1 file the migration verified (or a
    // pre-subsystem file it initialized) must never warn.
    expect(wiring).toBeGreaterThan(body![0].indexOf("ensureProtectedProjectState(stored)"));
    // And it must not gate the open: the project is still returned.
    expect(wiring).toBeLessThan(body![0].indexOf("return project"));
  });
});

// createOverlayMutators is openOverlay/closeOverlay's real logic, extracted the
// same way createProjectMutators is above -- see the comment on it in store.tsx.
// `overlayHarness()` stands in for AppProvider's overlayRef/openerRef/setOverlay
// wiring with plain objects a test fully controls; `setOverlay` here mirrors
// overlayRef.current synchronously (the same simplification `harness()` above
// makes for currentRef) so assertions can read `overlayRef.current` directly
// without simulating React's render timing.
function overlayHarness() {
  const overlayRef: { current: OverlayId | null } = { current: null };
  const openerRef: { current: Focusable | null } = { current: null };
  const setOverlay = vi.fn((next: OverlayId | null) => { overlayRef.current = next; });
  const activeElement: { current: Focusable | null } = { current: null };
  const getActiveElement = vi.fn<OverlayMutationPorts["getActiveElement"]>(() => activeElement.current);
  // Stands in for AppProvider's real port, which defers to
  // requestAnimationFrame and falls back to #main-content -- see
  // restoreFocusVia, whose own behaviour is pinned separately below. Here it
  // just forwards synchronously, so the assertions about *what closeOverlay
  // hands it* stay about closeOverlay.
  const restoreFocus = vi.fn<OverlayMutationPorts["restoreFocus"]>((opener) => { opener?.focus(); });
  const mutators = createOverlayMutators({ overlayRef, openerRef, getActiveElement, setOverlay, restoreFocus });
  return { mutators, overlayRef, openerRef, setOverlay, activeElement, getActiveElement, restoreFocus };
}

function focusable(): Focusable & { focus: Mock<() => void> } {
  return { focus: vi.fn<() => void>() };
}

describe("createOverlayMutators", () => {
  it("opens the overlay and captures what had focus", () => {
    const { mutators, overlayRef, openerRef, activeElement } = overlayHarness();
    const trigger = focusable();
    activeElement.current = trigger;

    mutators.openOverlay("palette");

    expect(overlayRef.current).toBe("palette");
    expect(openerRef.current).toBe(trigger);
  });

  it("only replaces the overlay id, not the captured opener, when switching overlays", () => {
    // The trap: if opening a second overlay re-captured document.activeElement,
    // it would grab an element that belongs to the first overlay's own chrome
    // (about to unmount with it) instead of the page element the user was on
    // before any overlay opened.
    const { mutators, overlayRef, openerRef, activeElement } = overlayHarness();
    const pageButton = focusable();
    activeElement.current = pageButton;
    mutators.openOverlay("palette");
    expect(openerRef.current).toBe(pageButton);

    // Simulate focus having moved to something inside the palette itself.
    activeElement.current = focusable();
    mutators.openOverlay("search");

    expect(overlayRef.current).toBe("search");
    expect(openerRef.current).toBe(pageButton);
  });

  it("closeOverlay clears the overlay and restores focus to the captured opener", () => {
    const { mutators, overlayRef, openerRef, activeElement } = overlayHarness();
    const trigger = focusable();
    activeElement.current = trigger;
    mutators.openOverlay("shortcuts");

    mutators.closeOverlay();

    expect(overlayRef.current).toBeNull();
    expect(openerRef.current).toBeNull();
    expect(trigger.focus).toHaveBeenCalledTimes(1);
  });

  it("closeOverlay is a no-op when nothing is open", () => {
    const { mutators, overlayRef, setOverlay, restoreFocus } = overlayHarness();

    expect(() => mutators.closeOverlay()).not.toThrow();

    expect(overlayRef.current).toBeNull();
    expect(setOverlay).not.toHaveBeenCalled();
    expect(restoreFocus).not.toHaveBeenCalled();
  });

  // IMPORTANT 3: closeOverlay must hand the restore to its port rather than
  // calling opener.focus() itself. It runs inside a discrete event handler,
  // before React has committed -- so a synchronous focus() lands on an
  // element that is about to be unmounted by the very navigation the overlay
  // triggered, and document.activeElement falls back to <body>. Only the port
  // can defer past the commit (see restoreFocusVia's own tests below).
  it("closeOverlay hands the captured opener to restoreFocus, exactly once", () => {
    const { mutators, openerRef, activeElement, restoreFocus } = overlayHarness();
    const trigger = focusable();
    activeElement.current = trigger;
    mutators.openOverlay("search");

    mutators.closeOverlay();

    expect(restoreFocus).toHaveBeenCalledTimes(1);
    expect(restoreFocus).toHaveBeenCalledWith(trigger);
    expect(openerRef.current).toBeNull();
  });

  it("closeOverlay still calls restoreFocus when there was no opener to capture", () => {
    // The port owns the "nothing left to focus" case -- in AppProvider that
    // is the #main-content fallback, which is the whole point for a keyboard
    // user whose opener was unmounted. A `opener?.focus()`-shaped call site
    // (what this replaced) simply does nothing here, which is how focus ended
    // up on <body>.
    const { mutators, restoreFocus } = overlayHarness();
    mutators.openOverlay("palette"); // nothing had focus, so openerRef stays null

    mutators.closeOverlay();

    expect(restoreFocus).toHaveBeenCalledTimes(1);
    expect(restoreFocus).toHaveBeenCalledWith(null);
  });
});

// restoreFocusVia is the port AppProvider supplies to createOverlayMutators:
// requestAnimationFrame as `defer`, #main-content as `fallback`. Both are
// injected so the decision is testable with no DOM (vitest runs this project
// under the "node" environment).
describe("restoreFocusVia", () => {
  /** Captures the deferred callback instead of running it, so a test can
   *  assert what has and has not happened *before* the commit. */
  function deferred() {
    const queued: Array<() => void> = [];
    return { defer: (run: () => void) => { queued.push(run); }, flush: () => { for (const run of queued) run(); }, queued };
  }

  it("focuses nothing synchronously -- the restore only happens after the deferred callback runs", () => {
    // This is the one assertion an isConnected guard alone could never make.
    // At the moment closeOverlay runs, the opener is still mounted and still
    // connected, so focusing it "works" and then React unmounts it. Pinning
    // that nothing is focused until the deferred callback fires is what pins
    // the fix itself.
    const { defer, flush, queued } = deferred();
    const opener = focusable();
    const fallback = vi.fn(() => null);

    restoreFocusVia(defer, opener, fallback);

    expect(queued).toHaveLength(1);
    expect(opener.focus).not.toHaveBeenCalled();

    flush();
    expect(opener.focus).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("falls back to the fallback element when the opener has been unmounted by then", () => {
    const { defer, flush } = deferred();
    // A real HTMLElement reports isConnected === false once React has
    // removed it from the document; that is exactly the state the opener is
    // in by the time the deferred callback runs after a view switch.
    const opener = { focus: vi.fn(), isConnected: false };
    const landing = focusable();

    restoreFocusVia(defer, opener, () => landing);
    flush();

    expect(opener.focus).not.toHaveBeenCalled();
    expect(landing.focus).toHaveBeenCalledTimes(1);
  });

  it("falls back when there was no opener at all", () => {
    const { defer, flush } = deferred();
    const landing = focusable();

    restoreFocusVia(defer, null, () => landing);
    flush();

    expect(landing.focus).toHaveBeenCalledTimes(1);
  });

  it("treats an opener that does not report isConnected as connected", () => {
    // Focusable is deliberately narrower than HTMLElement so tests can pass a
    // plain { focus() {} }; undefined must not be read as "unmounted", or
    // every non-DOM caller would silently route to the fallback.
    const { defer, flush } = deferred();
    const opener = focusable();
    const landing = focusable();

    restoreFocusVia(defer, opener, () => landing);
    flush();

    expect(opener.focus).toHaveBeenCalledTimes(1);
    expect(landing.focus).not.toHaveBeenCalled();
  });

  it("survives a fallback that resolves to nothing", () => {
    // document.getElementById("main-content") is null on any view that has
    // not mounted the shell yet; the restore must not throw there.
    const { defer, flush } = deferred();
    restoreFocusVia(defer, { focus: vi.fn(), isConnected: false }, () => null);
    expect(() => flush()).not.toThrow();
  });
});

// createPendingSelectionMutators is setPendingSelection/consumePendingSelection's
// real logic, extracted the same way createOverlayMutators is above (Task 11:
// selecting a global-search result must land on the record itself, not just
// its workspace -- spec §4.3; see store.tsx's pendingSelection doc for the
// full design and why it carries the whole SearchHit). What's tested here is
// the store field's read-and-clear semantics in isolation -- everything a
// pure function under vitest's "node" environment (no DOM) can reach. Each
// Tier-1 view's own consuming *effect* (TARAView.tsx, Architecture.tsx,
// FunctionalSafety.tsx, GoalsPanel.tsx, ClaimsPanel.tsx) is not reachable
// from here at all -- there is no DOM to mount a component against, so
// nothing in this file exercises those effects; the visual capture is what
// stands in for that (see this task's report).
//
// `pendingSelectionHarness()` mirrors `overlayHarness()` above: `setPending`
// mirrors `pendingRef.current` synchronously the way a committed React
// render would, so assertions can read `pendingRef.current` directly
// without simulating React's own render timing.
function pendingSelectionHarness() {
  const pendingRef: { current: SearchHit | null } = { current: null };
  const setPending = vi.fn((next: SearchHit | null) => { pendingRef.current = next; });
  const mutators = createPendingSelectionMutators({ pendingRef, setPending });
  return { mutators, pendingRef, setPending };
}

function hit(overrides: Partial<SearchHit> = {}): SearchHit {
  return { kind: "item", id: "item-1", label: "Steering ECU", context: "No description", view: "tara", ...overrides };
}

describe("createPendingSelectionMutators", () => {
  it("setPendingSelection stores the exact hit and notifies the setter", () => {
    const { mutators, pendingRef, setPending } = pendingSelectionHarness();
    const theHit = hit({ kind: "element", id: "elm-9", view: "architecture" });

    mutators.setPendingSelection(theHit);

    expect(pendingRef.current).toBe(theHit);
    expect(setPending).toHaveBeenCalledWith(theHit);
  });

  it("consumePendingSelection returns the pending hit and clears it", () => {
    const { mutators, pendingRef } = pendingSelectionHarness();
    const theHit = hit({ assetId: "ast-1" });
    mutators.setPendingSelection(theHit);

    const consumed = mutators.consumePendingSelection();

    expect(consumed).toBe(theHit);
    expect(pendingRef.current).toBeNull();
  });

  // The property the whole design rests on: a Tier-1 view's mount effect
  // calls consumePendingSelection unconditionally, with no separate "did I
  // already handle this" flag of its own (see e.g. TARAView.tsx's or
  // Architecture.tsx's consuming effect) -- so a second call, from
  // anywhere, for any reason, must not replay the same selection a second
  // time.
  it("a second consumePendingSelection call returns null, not the same hit again", () => {
    const { mutators } = pendingSelectionHarness();
    mutators.setPendingSelection(hit());

    const first = mutators.consumePendingSelection();
    const second = mutators.consumePendingSelection();

    expect(first).not.toBeNull();
    expect(second).toBeNull();
  });

  it("consumePendingSelection returns null when nothing is pending, and still notifies null", () => {
    const { mutators, setPending } = pendingSelectionHarness();

    expect(mutators.consumePendingSelection()).toBeNull();
    expect(setPending).toHaveBeenCalledWith(null);
  });

  it("setPendingSelection(null) clears a previously pending hit", () => {
    const { mutators, pendingRef } = pendingSelectionHarness();
    mutators.setPendingSelection(hit());

    mutators.setPendingSelection(null);

    expect(pendingRef.current).toBeNull();
    expect(mutators.consumePendingSelection()).toBeNull();
  });
});

// resolveTaraSelectionOnEffect is TARAView.tsx's folded mount/project-switch/
// pending-selection effect's own decision logic, extracted so it's directly
// testable with no DOM (this task: selecting a search hit while already
// sitting on TARAView must reselect, not just a hit that arrives via a fresh
// navigation -- see store.tsx's own doc on this function for the three cases
// it tells apart).
describe("resolveTaraSelectionOnEffect", () => {
  it("an item hit wins regardless of projectChanged, landing on its own itemId with no asset", () => {
    const theHit = hit({ kind: "item", id: "item-2", itemId: "item-2" });

    expect(resolveTaraSelectionOnEffect(theHit, false, "item-1")).toEqual({ itemId: "item-2", assetId: null });
    expect(resolveTaraSelectionOnEffect(theHit, true, "item-1")).toEqual({ itemId: "item-2", assetId: null });
  });

  it("an asset hit carries both its parent itemId and its own assetId through", () => {
    const theHit = hit({ kind: "asset", id: "asset-1", itemId: "item-2", assetId: "asset-1" });

    expect(resolveTaraSelectionOnEffect(theHit, false, "item-1")).toEqual({ itemId: "item-2", assetId: "asset-1" });
  });

  it("a pending hit with no itemId of its own falls back to firstItemId, not null", () => {
    // Exercises the `pending.itemId ?? firstItemId` fallback specifically --
    // no SearchHit kind that routes to the "tara" view is actually missing
    // itemId in practice (collectSearchHits sets it on every one), but the
    // function itself must still degrade sensibly if that ever changes.
    const theHit = hit({ kind: "item", id: "item-2", itemId: undefined });

    expect(resolveTaraSelectionOnEffect(theHit, false, "item-1")).toEqual({ itemId: "item-1", assetId: null });
  });

  it("no pending hit and projectChanged=true resets to the first item, clearing any asset", () => {
    expect(resolveTaraSelectionOnEffect(null, true, "item-9")).toEqual({ itemId: "item-9", assetId: null });
  });

  it("no pending hit and projectChanged=true with no items at all resets to null", () => {
    expect(resolveTaraSelectionOnEffect(null, true, null)).toEqual({ itemId: null, assetId: null });
  });

  // The case this task's fix exists to add: without it, the pending value's
  // own read-and-clear (hit -> null a moment after case 2 already applied
  // it) would immediately clobber that selection back to the first item.
  it("no pending hit and projectChanged=false is a true no-op, not a reset", () => {
    expect(resolveTaraSelectionOnEffect(null, false, "item-9")).toBeNull();
  });
});

// resolveAssetRecordSelection is the sibling decision TARAView.tsx's same
// effect uses to capture the record-level slice of an already-consumed
// pending hit for AssetEditor.tsx (Phase 4 Task 12 -- damage/threat/
// attackPath had no selection concept anywhere in the app before this).
// See store.tsx's own doc on the function for why this can't just be
// AssetEditor calling consumePendingSelection itself.
describe("resolveAssetRecordSelection", () => {
  it("a damage hit carries its own id through with no threatId", () => {
    // Damage scenarios aren't nested under a threat -- collectSearchHits
    // never sets threatId on a "damage" kind hit, and this must not
    // fabricate one.
    const theHit = hit({ kind: "damage", id: "dmg-1", assetId: "asset-1" });
    expect(resolveAssetRecordSelection(theHit)).toEqual({ kind: "damage", id: "dmg-1", threatId: undefined });
  });

  it("a threat hit carries its own id as both id and threatId", () => {
    const theHit = hit({ kind: "threat", id: "thr-1", assetId: "asset-1", threatId: "thr-1" });
    expect(resolveAssetRecordSelection(theHit)).toEqual({ kind: "threat", id: "thr-1", threatId: "thr-1" });
  });

  it("an attackPath hit carries its own id plus its parent threatId", () => {
    const theHit = hit({ kind: "attackPath", id: "atk-1", assetId: "asset-1", threatId: "thr-1" });
    expect(resolveAssetRecordSelection(theHit)).toEqual({ kind: "attackPath", id: "atk-1", threatId: "thr-1" });
  });

  it("no pending hit resolves to null", () => {
    expect(resolveAssetRecordSelection(null)).toBeNull();
  });

  it("an item or asset hit resolves to null -- those are the tree's own selection, not AssetEditor's", () => {
    expect(resolveAssetRecordSelection(hit({ kind: "item", id: "item-1" }))).toBeNull();
    expect(resolveAssetRecordSelection(hit({ kind: "asset", id: "asset-1" }))).toBeNull();
  });

  it("a control hit resolves to null -- controls are a project-wide registry, not a row of any one asset", () => {
    expect(resolveAssetRecordSelection(hit({ kind: "control", id: "ctl-1" }))).toBeNull();
  });

  it("a kind from an unrelated view resolves to null", () => {
    expect(resolveAssetRecordSelection(hit({ kind: "goal", id: "goal-1", view: "assurance" }))).toBeNull();
  });
});

// assuranceTabForPendingSelection is Assurance.tsx's tab-selection decision
// for a pending search hit, shared by its lazy `useState` initializer and its
// mount+update effect -- see store.tsx's own doc on this function.
describe("assuranceTabForPendingSelection", () => {
  it("opens goal coverage for an assurance threat citation and preserves normal threat navigation", () => {
    expect(assuranceTabForPendingSelection(hit({ kind: "threat", id: "t1", view: "assurance" }))).toBe("goals");
    expect(assuranceTabForPendingSelection(hit({ kind: "threat", id: "t1", view: "tara" }))).toBeNull();
  });

  it("a claim hit picks the claims tab", () => {
    expect(assuranceTabForPendingSelection(hit({ kind: "claim", id: "claim-1", view: "assurance" }))).toBe("claims");
  });

  it("a goal hit picks the goals tab", () => {
    expect(assuranceTabForPendingSelection(hit({ kind: "goal", id: "goal-1", view: "assurance" }))).toBe("goals");
  });

  it("no pending hit resolves to null, not a default tab", () => {
    // The `null` result is what lets the effect leave `tab` exactly as the
    // user left it; folding this onto a "goals" default here (instead of at
    // each call site) would force the tab back to goals on every unrelated
    // AppProvider re-render while Assurance is mounted, not just the ones
    // that actually carry a pending hit.
    expect(assuranceTabForPendingSelection(null)).toBeNull();
  });

  it("a kind that isn't goal or claim resolves to null, not a fallback tab", () => {
    // Unreachable in practice from Assurance.tsx (only kind "goal"/"claim"
    // ever carry view: "assurance" -- search.ts's collectSearchHits), but
    // the function's own contract shouldn't silently pick a tab for a kind
    // it wasn't told means anything to it.
    expect(assuranceTabForPendingSelection(hit({ kind: "element", id: "elm-1", view: "architecture" }))).toBeNull();
  });
});

/**
 * The default feasibility method.
 *
 * Pinned at source because the value lives in a `useState` lazy initializer inside
 * AppProvider, which this suite has no DOM to mount. It is worth pinning at all because
 * flipping it back to "max" changes every risk rating in the product and, before this
 * test, left all 957 other tests green -- every one of them passes an explicit method,
 * so none of them can see the default.
 *
 * The assertion is the whole call including `LS_METHOD`, not a bare search for
 * "average": the string "average" appears elsewhere in this file's prose, and a test
 * that matched it anywhere would pass on a file that had lost the default entirely.
 */
describe("store.tsx source — the default feasibility method", () => {
  it("imports real source text, not an empty stub", () => {
    // Vitest stubs *.css imports to empty modules by default; nothing guards `.tsx?raw`
    // the same way, so this is the independent defence against a vacuous pass below.
    expect(storeSource.length).toBeGreaterThan(1000);
  });

  // NOTE: there is deliberately no pin on a `feasibilityMethod` dependency
  // for the mount-time refresh effect. Rows are metered under per-project
  // stored methods, and the one method-less population (never-opened legacy
  // projects) resolves through the FROZEN capture, so a default toggle has
  // nothing to re-derive -- the stale-rows bug class is closed structurally
  // (see the frozen-capture tests below), and re-pinning the old dep would
  // only freeze the removed wiring.

  it("routes LOCAL unstamped reads through the frozen legacy capture, and bare-legacy imports through legacyImportMethod", () => {
    // The migration policy split, pinned at source because AppProvider's
    // callbacks are unreachable without a DOM: unopened/opened/saved LOCAL
    // legacy projects must keep rating under the default they were last rated
    // under (legacyFeasibilityMethodRef — frozen at first run). A bare-legacy
    // IMPORT takes the device's explicit choice or the legacy default
    // (legacyImportMethod), never the new-analysis default. Cross-wiring
    // re-introduces exactly the "changing the default re-rated existing work" gap.
    expect(storeSource).toMatch(/const fallback = legacyFeasibilityMethodRef\.current;/);
    expect(storeSource.match(/withFeasibilityMethod\((?:raw|ensureProtectedProjectState\(stored\)|project), (?:legacyFeasibilityMethodRef|feasibilityMethodRef)\.current\)/g) ?? [])
      .toEqual([
        "withFeasibilityMethod(raw, legacyFeasibilityMethodRef.current)",                       // write
        "withFeasibilityMethod(ensureProtectedProjectState(stored), legacyFeasibilityMethodRef.current)", // load
      ]);
    expect(storeSource).toMatch(/captureFeasibilityMethod: \(project\) => withFeasibilityMethod\(project, legacyImportMethod\(lsLoad<unknown>\(LS_METHOD, null\)\)\)/);
  });

  it("asks Tauri for project data, not for the stored meta blob", () => {
    // The command name is the one part of the desktop fix that deriveProjectMetas cannot
    // cover: swapping it back to the removed `list_projects` compiles and leaves every
    // behavioural test green, while restoring exactly the stale-meta bug -- meta written
    // under one feasibility method, read under another.
    expect(storeSource).toMatch(/invoke<StoredProjectList>\("list_project_data"\)/);
    expect(storeSource).not.toMatch(/"list_projects"/);
  });

  it("uses recovery-aware envelopes for settings and individual projects", () => {
    expect(storeSource).toMatch(/invoke<StoredLoadResult<unknown>>\("load_settings"\)/);
    expect(storeSource).toMatch(/invoke<StoredLoadResult<Project>>\("load_project"/);
    expect(storeSource).toMatch(/notifyStorageWarning\(stored\.warning, stored\.recovered\)/);
  });

  it("defaults new analyses to attackPotential, and only ever writes LS_METHOD on an explicit default choice", () => {
    expect(storeSource).toMatch(/lsLoad<FeasibilityMethod>\(LS_METHOD,\s*DEFAULT_NEW_ANALYSIS_METHOD\)/);
    // The default only reaches installs that never chose, which is what makes flipping it
    // safe for anyone who deliberately selected "max". That property is exactly "nothing
    // writes LS_METHOD except setDefaultFeasibilityMethod" -- so pin the write count at
    // one. The EFFECTIVE-method setter must stay out of this count: writing the device
    // default as a side effect of editing an open project would re-rate every FUTURE
    // project too.
    expect(storeSource.match(/lsSave\(LS_METHOD/g) ?? []).toHaveLength(1);
  });

  it("edits the open project's method through updateProject, never by direct assignment", () => {
    // The effective-method change is an analytical edit: undoable, autosaved,
    // and re-rating the project so any accepted narrative/approval recorded
    // under the old method stops being current (the report fingerprint is a
    // function of the method). Bypassing updateProject (setCurrent-style) or
    // persisting without scheduling a save breaks each half of that. Pinned at
    // source like the effect above: the setter body is unreachable without a
    // DOM. The no-arg literal "Feasibility method" is the undo toast's label.
    expect(storeSource).toMatch(
      /updateProject\(\(p\) => \(feasibilityMethodOf\(p, m\) === m \? p : \{ \.\.\.p, feasibilityMethod: m \}\), "Feasibility method"\);/,
    );
    expect(storeSource).toMatch(/feasibilityMethod: feasibilityMethodOf\(current, feasibilityMethod\),/);
  });
});

// The frozen legacy-method capture. Local projects that predate the
// per-project field must keep rating under the device default they were last
// rated under, even after the future-project default is toggled and across
// sessions -- the acceptance scenario "unopened legacy metadata/open/export
// unchanged by a default toggle" rests entirely on this immutability.
describe("capturedLegacyMethod", () => {
  const storage = (initial: Record<string, unknown> = {}) => {
    const map = new Map(Object.entries(initial));
    return {
      read: (key: string) => map.get(key),
      write: (key: string, value: unknown) => { map.set(key, value); },
      map,
    };
  };

  it("captures the prior device default once, and never rewrites it", () => {
    const { read, write, map } = storage({ "tara-agent.method.v1": "max" });
    expect(capturedLegacyMethod(read, write)).toBe("max");
    expect(map.get("tara-agent.method-capture.v1")).toBe("max");
    // Second call (same session): already captured, no rewrite.
    expect(capturedLegacyMethod(read, write)).toBe("max");
  });

  it("defaults the capture to average when no prior choice was stored", () => {
    const { read, write, map } = storage();
    expect(capturedLegacyMethod(read, write)).toBe("average");
    expect(map.get("tara-agent.method-capture.v1")).toBe("average");
  });

  it("stays frozen across default toggles and new sessions", () => {
    // First run of the new build: default was "average", capture freezes it.
    const session1 = storage({ "tara-agent.method.v1": "average" });
    expect(capturedLegacyMethod(session1.read, session1.write)).toBe("average");
    // The user toggles the future-project default (LS_METHOD changes)...
    session1.map.set("tara-agent.method.v1", "max");
    // ...same session: legacy fallback still the capture.
    expect(capturedLegacyMethod(session1.read, session1.write)).toBe("average");
    // ...and a NEW session reading the same storage: still the capture. This
    // is the line that would fail if the fallback re-read LS_METHOD live.
    const session2 = storage(Object.fromEntries(session1.map));
    expect(capturedLegacyMethod(session2.read, session2.write)).toBe("average");
  });

  it("rewrites a corrupt capture from the prior default exactly once", () => {
    // A capture that failed to parse or was hand-edited to garbage is treated
    // as absent and recaptured from the prior default, same as first run --
    // never silently re-derived from the CURRENT (possibly toggled) default.
    const corrupt = storage({ "tara-agent.method-capture.v1": "median", "tara-agent.method.v1": "max" });
    expect(capturedLegacyMethod(corrupt.read, corrupt.write)).toBe("max");
    expect(corrupt.map.get("tara-agent.method-capture.v1")).toBe("max");
  });
});

/**
 * The desktop project list.
 *
 * `refreshProjects` stopped trusting the meta blob written at save time, because several
 * of its fields are functions of the feasibility method and a blob written under one
 * method and read under another is wrong by construction -- the dashboard would total a
 * mixture across projects. It now derives meta from stored project data instead. That
 * change was entirely unpinned: swapping the command name back left all 971 tests green.
 */
describe("deriveProjectMetas", () => {
  const project = (id: string, updatedAt: string): Project => ({
    id, name: `Project ${id}`, description: "", vehicleType: "passenger",
    version: "1.0.0", standard: "ISO/SAE 21434",
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt, items: [], controls: [],
  });

  it("derives one row per project, newest first", () => {
    const metas = deriveProjectMetas(
      [project("a", "2026-01-01T00:00:00.000Z"), project("c", "2026-03-01T00:00:00.000Z"), project("b", "2026-02-01T00:00:00.000Z")],
      "average",
    );
    expect(metas.map((m) => m.id)).toEqual(["c", "b", "a"]);
  });

  it("applies the method it is given to the risk-derived fields", () => {
    // Lopsided grid: max = 5, mean = 9/5 = 1.8 -> 2. Against impactValue 5 that is risk 5
    // vs risk 3, so criticalRiskCount separates the two methods.
    const withRisk: Project = {
      ...project("r", "2026-01-01T00:00:00.000Z"),
      items: [{
        id: "itm", name: "Item", description: "", components: [],
        assets: [{
          id: "ast", name: "Asset", description: "", securityProperties: ["integrity"],
          damageScenarios: [{ id: "d", title: "d", description: "", impact: { safety: 4, financial: 0, operational: 0, privacy: 0 } }],
          threatScenarios: [{
            id: "t", title: "t", description: "", stride: "tampering", controlLinks: [],
            attackPaths: [{
              id: "p", title: "p", description: "", vector: "remote",
              feasibility: { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 },
            }],
          }],
        }],
      }],
    };
    expect(deriveProjectMetas([withRisk], "max")[0].criticalRiskCount).toBe(1);
    expect(deriveProjectMetas([withRisk], "average")[0].criticalRiskCount).toBe(0);
  });

  // The portfolio acceptance: identical data + method yields identical risks
  // regardless of the device default it is derived under. Same lopsided grid
  // as the test above (max = risk 5/critical, average = risk 3/not).
  const riskProject = (id: string, method?: Project["feasibilityMethod"]): Project => ({
    ...project(id, "2026-01-01T00:00:00.000Z"),
    feasibilityMethod: method,
    items: [{
      id: "itm", name: "Item", description: "", components: [],
      assets: [{
        id: "ast", name: "Asset", description: "", securityProperties: ["integrity"],
        damageScenarios: [{ id: "d", title: "d", description: "", impact: { safety: 4, financial: 0, operational: 0, privacy: 0 } }],
        threatScenarios: [{
          id: "t", title: "t", description: "", stride: "tampering", controlLinks: [],
          attackPaths: [{
            id: "p", title: "p", description: "", vector: "remote",
            feasibility: { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 },
          }],
        }],
      }],
    }],
  });

  it("meters each row under its own stored method, not the fallback", () => {
    // Two stamped projects on a device whose default matches only one of
    // them: the portfolio must total one critical row (the "max" project,
    // lopsided grid -> risk 5) and one non-critical row (the "average"
    // project -> risk 3). Under the old app-global method one of the two
    // rows was wrong on every device whose default differed from its
    // stored choice.
    const metas = deriveProjectMetas([riskProject("maxp", "max"), riskProject("avgp", "average")], "average");
    expect(metas.find((m) => m.id === "maxp")?.criticalRiskCount).toBe(1);
    expect(metas.find((m) => m.id === "avgp")?.criticalRiskCount).toBe(0);
  });

  it("derives identical rows for a stamped project under two different fallbacks", () => {
    // The file-exchange half of the acceptance: the same stored project data
    // read on two devices with different defaults produces the same metas.
    const stamped = riskProject("s", "max");
    const [underAverage] = deriveProjectMetas([stamped], "average");
    const [underMax] = deriveProjectMetas([stamped], "max");
    expect(underAverage).toEqual(underMax);
    expect(underAverage.criticalRiskCount).toBe(1); // not vacuously equal
  });

  it("drops only the project it cannot read, never the whole list", () => {
    // The defect this isolation exists for: with the derivation inside refreshProjects'
    // own try/catch, one bad blob threw past it into the web fallback -- always empty
    // under Tauri -- so the dashboard showed NO projects while every file on disk was
    // intact. `items: null` is the cheapest way to make projectMeta throw.
    const broken = { ...project("bad", "2026-06-01T00:00:00.000Z"), items: null } as unknown as Project;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onFailure = vi.fn();
    try {
      const metas = deriveProjectMetas(
        [broken, project("ok", "2026-01-01T00:00:00.000Z")],
        "average",
        onFailure,
      );
      expect(metas.map((m) => m.id)).toEqual(["ok"]);
      expect(spy).toHaveBeenCalled();
      expect(onFailure).toHaveBeenCalledWith(broken, expect.anything());
    } finally {
      spy.mockRestore();
    }
  });

  // A dashboard-reachable regression: a stored project that predates the controls
  // registry (bare-string per-threat mitigations, no `controls`/`controlLinks` at all --
  // `pre-phase-3-project.json`, the same fixture record-refs.test.ts/controls.test.ts
  // use for exactly this shape) has not necessarily been opened (and therefore re-saved
  // through `ensureProtectedProjectState`) since the registry shipped. Every reader
  // downstream of it (`activeControls`, `controlsOf`, ...) reads only the registry, so
  // metering that raw blob straight through `projectMeta` sees zero controls on every
  // threat and reports inflated treatment gaps and a depressed readiness score for a
  // project that, once migrated, is actually (partly) treated -- the dashboard would show
  // different numbers for the same project than opening it does. `deriveProjectMetas`
  // must run every project through the same boundary first.
  it("derives the same openTreatmentCount and readinessScore for a raw pre-registry project as migrating it first would", () => {
    const raw = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    const expected = projectMeta(ensureProtectedProjectState(raw), "max");
    const [actual] = deriveProjectMetas([raw], "max");
    expect(actual.openTreatmentCount).toBe(expected.openTreatmentCount);
    expect(actual.readinessScore).toBe(expected.readinessScore);
    // Not vacuously equal (e.g. both zero) -- the fixture's legacy mitigations only count
    // once migrated, so treatment gaps that direct-metering sees actually close.
    expect(projectMeta(raw, "max").openTreatmentCount).toBeGreaterThan(expected.openTreatmentCount ?? 0);
  });
});
