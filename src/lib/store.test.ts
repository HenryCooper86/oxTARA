import { describe, expect, it, vi } from "vitest";
import { createProjectMutators, mergeAppearance, type ProjectMutationPorts } from "./store";
import { DEFAULT_AI_SETTINGS } from "./providers";
import { createHistory } from "./history";
import type { Project } from "./types";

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

function project(name: string): Project {
  return { id: "p1", name } as Project;
}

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
  const setCurrent: ProjectMutationPorts["setCurrent"] = (next) => {
    currentRef.current = typeof next === "function" ? next(currentRef.current) : next;
  };
  const scheduleSave = vi.fn<(next: Project) => void>();
  const syncHistoryFlags = vi.fn<() => void>();
  const mutators = createProjectMutators({
    currentRef, historyRef, redoBufferRef, setCurrent, scheduleSave, syncHistoryFlags,
  });
  return { mutators, historyRef, redoBufferRef, currentRef, scheduleSave, syncHistoryFlags };
}

describe("createProjectMutators", () => {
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
  it("records only one history entry even if the setCurrent updater runs twice", () => {
    const historyRef = { current: createHistory() };
    const redoBufferRef: { current: Project[] } = { current: [] };
    const currentRef: { current: Project | null } = { current: project("original") };
    let capturedUpdater: ((prev: Project | null) => Project | null) | undefined;
    const setCurrent: ProjectMutationPorts["setCurrent"] = (next) => {
      if (typeof next === "function") capturedUpdater = next;
    };
    const mutators = createProjectMutators({
      currentRef, historyRef, redoBufferRef, setCurrent, scheduleSave: vi.fn(), syncHistoryFlags: vi.fn(),
    });

    // Far enough apart that two pushes at the same label would NOT coalesce
    // into one entry -- otherwise a buggy implementation that pushed twice
    // could still pass this test by accident, via history.ts's own 500ms
    // coalescing window, rather than because it only pushed once. This is
    // what makes the assertion below actually distinguish the two.
    let now = 1_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => { const t = now; now += 10_000; return t; });
    try {
      mutators.updateProject((p) => ({ ...p, name: "renamed" }), "Rename");
      expect(capturedUpdater).toBeDefined();
      // Simulate React StrictMode invoking the captured updater a second time.
      capturedUpdater?.(currentRef.current);
      capturedUpdater?.(currentRef.current);

      expect(historyRef.current.size()).toBe(1);
    } finally {
      nowSpy.mockRestore();
    }
  });
});
