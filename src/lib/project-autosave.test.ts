import { describe, expect, it } from "vitest";
import { makeProject } from "./__fixtures__/project";
import { createProjectSaveCoordinator, installProjectSaveLifecycle } from "./project-autosave";
import { importProjectVia } from "./store-helpers";
import { withFeasibilityMethod } from "./feasibility-method";
import { validateImportedProject } from "./project-validate";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("project saves at shutdown", () => {
  it.each(["persist", "refresh"])("keeps an imported replacement when the old analysis is edited during %s", async (phase) => {
    const firstWriteStarted = deferred<void>();
    const firstWrite = deferred<void>();
    const refreshStarted = deferred<void>();
    const refreshing = deferred<void>();
    let stored = "";
    let initialWrite = true;
    const saves = createProjectSaveCoordinator({
      write: async (project) => {
        if (initialWrite) {
          initialWrite = false;
          firstWriteStarted.resolve();
          if (phase === "persist") await firstWrite.promise;
        }
        stored = project.name;
        return true;
      },
      isDeleted: () => false,
    });
    const currentRef = { current: makeProject({ id: "analysis", name: "Old analysis" }) };
    const saveTimer: { current: number | null } = { current: null };
    const importing = importProjectVia({
      currentRef, saveTimer, deletedIds: { current: new Set() }, clearTimer: () => {},
      captureFeasibilityMethod: (project) => withFeasibilityMethod(project, "average"),
      validatePrepared: validateImportedProject,
      persistProject: saves.save,
      refreshProjects: async () => { refreshStarted.resolve(); if (phase === "refresh") await refreshing.promise; },
      clearHistory: () => {}, applyCurrent: (project) => { currentRef.current = project; }, setView: () => {},
      shouldOpen: () => true,
      finishReplacement: (project) => { void saves.save(project); },
    }, makeProject({ id: "analysis", name: "Imported replacement" }));
    await (phase === "persist" ? firstWriteStarted.promise : refreshStarted.promise);
    saves.markDirty(makeProject({ id: "analysis", name: "Old analysis edited during import" }));
    saveTimer.current = 42;
    firstWrite.resolve();
    refreshing.resolve();
    await importing;
    expect(await saves.flush()).toBe(true);
    expect(stored).toBe("Imported replacement");
    expect(currentRef.current.name).toBe("Imported replacement");
    expect(saveTimer.current).toBeNull();
  });

  it.each([false, true])("keeps aggregate failure status when another dirty analysis succeeds (sync %s)", async (sync) => {
    let state = "idle";
    const saves = createProjectSaveCoordinator({
      write: (project) => project.id !== "failed",
      isDeleted: () => false,
      onSaveState: (next) => { state = next; },
    });
    saves.markDirty(makeProject({ id: "failed" }));
    saves.markDirty(makeProject({ id: "succeeded" }));
    const saved = sync ? saves.flushSync((project) => project.id !== "failed") : await saves.flush();
    expect(saved).toBe(false);
    expect(state).toBe("error");
  });

  it("flushes an edit before its debounce expires, including an analysis that is no longer open", async () => {
    const stored = new Map<string, string>();
    const saves = createProjectSaveCoordinator({
      write: (project) => { stored.set(project.id, project.name); return true; },
      isDeleted: () => false,
    });
    saves.markDirty(makeProject({ id: "first", name: "Latest edit" }));
    saves.markDirty(makeProject({ id: "second", name: "Other analysis" }));
    expect(stored.size).toBe(0);
    expect(await saves.flush()).toBe(true);
    expect([...stored]).toEqual([["first", "Latest edit"], ["second", "Other analysis"]]);
  });

  it("waits for an older write before saving the latest revision", async () => {
    const older = deferred<boolean>();
    const stored: string[] = [];
    const saves = createProjectSaveCoordinator({
      write: async (project) => {
        if (project.name === "Old") await older.promise;
        stored.push(project.name);
        return true;
      },
      isDeleted: () => false,
    });
    const first = saves.save(makeProject({ id: "analysis", name: "Old" }));
    saves.markDirty(makeProject({ id: "analysis", name: "Latest" }));
    let closed = false;
    const close = saves.flush().then((saved) => { closed = saved; });
    await Promise.resolve();
    expect(closed).toBe(false);
    older.resolve(true);
    await Promise.all([first, close]);
    expect(stored).toEqual(["Old", "Latest"]);
    expect(closed).toBe(true);
  });

  it("serializes overlapping native writes so an older revision cannot finish last", async () => {
    const older = deferred<boolean>();
    const started: string[] = [];
    let stored = "";
    const saves = createProjectSaveCoordinator({
      write: async (project) => {
        started.push(project.name);
        if (project.name === "Old") await older.promise;
        stored = project.name;
        return true;
      },
      isDeleted: () => false,
    });
    const first = saves.save(makeProject({ id: "analysis", name: "Old" }));
    const second = saves.save(makeProject({ id: "analysis", name: "New" }));
    await Promise.resolve();
    expect(started).toEqual(["Old"]);
    older.resolve(true);
    await Promise.all([first, second]);
    expect(stored).toBe("New");
  });

  it("keeps failed edits available for a subsequent close attempt", async () => {
    let writable = false;
    let stored = "";
    const saves = createProjectSaveCoordinator({
      write: (project) => { if (!writable) return false; stored = project.name; return true; },
      isDeleted: () => false,
    });
    saves.markDirty(makeProject({ name: "Unsaved edit" }));
    expect(await saves.flush()).toBe(false);
    expect(stored).toBe("");
    writable = true;
    expect(await saves.flush()).toBe(true);
    expect(stored).toBe("Unsaved edit");
  });

  it("also flushes edits made while the close-time write is in progress", async () => {
    const older = deferred<boolean>();
    const stored: string[] = [];
    const saves = createProjectSaveCoordinator({
      write: async (project) => {
        if (project.name === "First edit") await older.promise;
        stored.push(project.name);
        return true;
      },
      isDeleted: () => false,
    });
    saves.markDirty(makeProject({ id: "analysis", name: "First edit" }));
    const flush = saves.flush();
    await Promise.resolve();
    await Promise.resolve();
    saves.markDirty(makeProject({ id: "analysis", name: "Final edit" }));
    older.resolve(true);
    expect(await flush).toBe(true);
    expect(stored).toEqual(["First edit", "Final edit"]);
  });

  it("does not resurrect deleted analyses during a close-time flush", async () => {
    const stored: string[] = [];
    const saves = createProjectSaveCoordinator({
      write: (project) => { stored.push(project.id); return true; },
      isDeleted: (id) => id === "removed",
    });
    saves.markDirty(makeProject({ id: "removed" }));
    saves.markDirty(makeProject({ id: "kept" }));
    expect(await saves.flush()).toBe(true);
    expect(stored).toEqual(["kept"]);
  });

  it("writes browser edits synchronously before unload returns", () => {
    let stored = "";
    const saves = createProjectSaveCoordinator({ write: () => true, isDeleted: () => false });
    saves.markDirty(makeProject({ name: "Browser edit" }));
    expect(saves.flushSync((project) => { stored = project.name; return true; })).toBe(true);
    expect(stored).toBe("Browser edit");
    let repeated = false;
    saves.flushSync(() => { repeated = true; return true; });
    expect(repeated).toBe(false);
  });
});

describe("project save lifecycle", () => {
  it("waits for saves before allowing a native close and rejects concurrent closes", async () => {
    const saving = deferred<boolean>();
    let handler!: (event: { preventDefault: () => void }) => Promise<void>;
    const dispose = installProjectSaveLifecycle({
      target: new EventTarget(),
      flush: () => saving.promise,
      flushSync: () => true,
      onError: (error) => { throw error; },
      nativeWindow: { onCloseRequested: async (callback) => { handler = callback; return () => {}; } },
    });
    let prevented = false;
    let completed = false;
    const first = handler({ preventDefault: () => { prevented = true; } }).then(() => { completed = true; });
    await handler({ preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
    expect(completed).toBe(false);
    prevented = false;
    saving.resolve(true);
    await first;
    expect(completed).toBe(true);
    expect(prevented).toBe(false);
    dispose();
  });

  it("prevents native close when a save fails or throws", async () => {
    for (const fail of [() => Promise.resolve(false), () => Promise.reject(new Error("disk full"))]) {
      let handler!: (event: { preventDefault: () => void }) => Promise<void>;
      const errors: unknown[] = [];
      const dispose = installProjectSaveLifecycle({
        target: new EventTarget(), flush: fail, flushSync: () => true,
        onError: (error) => { errors.push(error); },
        nativeWindow: { onCloseRequested: async (callback) => { handler = callback; return () => {}; } },
      });
      let prevented = false;
      await handler({ preventDefault: () => { prevented = true; } });
      expect(prevented).toBe(true);
      dispose();
    }
  });

  it("flushes browser pagehide and beforeunload events and removes both listeners", () => {
    const target = new EventTarget();
    let writes = 0;
    const dispose = installProjectSaveLifecycle({
      target, flush: async () => true, flushSync: () => { writes += 1; return true; }, onError: () => {},
    });
    target.dispatchEvent(new Event("beforeunload"));
    target.dispatchEvent(new Event("pagehide"));
    expect(writes).toBe(2);
    dispose();
    target.dispatchEvent(new Event("beforeunload"));
    target.dispatchEvent(new Event("pagehide"));
    expect(writes).toBe(2);
  });

  it("prevents browser unload after a storage failure", () => {
    const target = new EventTarget();
    const dispose = installProjectSaveLifecycle({
      target, flush: async () => false, flushSync: () => false, onError: () => {},
    });
    const event = new Event("beforeunload", { cancelable: true });
    // Node 20's generic Event has a read-only returnValue. Model the writable
    // string property supplied by the browser's actual BeforeUnloadEvent.
    Object.defineProperty(event, "returnValue", { value: "unset", writable: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect((event as BeforeUnloadEvent).returnValue).toBe("");
    dispose();
  });

  it("unregisters a native listener that finishes registering after unmount", async () => {
    const registering = deferred<() => void>();
    let listening = true;
    const dispose = installProjectSaveLifecycle({
      target: new EventTarget(), flush: async () => true, flushSync: () => true, onError: () => {},
      nativeWindow: { onCloseRequested: () => registering.promise },
    });
    dispose();
    registering.resolve(() => { listening = false; });
    await Promise.resolve();
    expect(listening).toBe(false);
  });
});
