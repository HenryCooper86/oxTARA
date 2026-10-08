import type { Project } from "./types";

interface SavePorts {
  write: (project: Project) => boolean | Promise<boolean>;
  isDeleted: (id: string) => boolean;
  serialize?: boolean;
  onSaveState?: (state: "saving" | "saved" | "error") => void;
}

/** Retain dirty revisions until storage acknowledges them; serialize desktop IPC writes. */
export function createProjectSaveCoordinator(ports: SavePorts) {
  const dirty = new Map<string, Project>();
  const active = new Set<Promise<boolean>>();
  const failed = new Set<string>();
  let tail = Promise.resolve();
  const markDirty = (project: Project) => { dirty.set(project.id, project); };
  const acknowledge = (project: Project) => {
    if (dirty.get(project.id) === project) dirty.delete(project.id);
  };
  const publishState = () => ports.onSaveState?.(failed.size > 0 ? "error" : dirty.size > 0 ? "saving" : "saved");
  const settle = (project: Project, saved: boolean) => {
    if (saved) { failed.delete(project.id); acknowledge(project); }
    else failed.add(project.id);
    publishState();
    return saved;
  };
  const save = (project: Project): Promise<boolean> => {
    markDirty(project);
    const write = async () => {
      if (ports.isDeleted(project.id)) return settle(project, true);
      try {
        const saved = await ports.write(project);
        return settle(project, saved);
      } catch {
        return settle(project, false);
      }
    };
    const result = ports.serialize === false ? write() : tail.then(write);
    tail = result.then(() => {});
    active.add(result);
    void result.then(() => active.delete(result));
    return result;
  };
  return {
    markDirty,
    save,
    async flush(): Promise<boolean> {
      for (;;) {
        // An older write must settle before we retry its latest dirty revision.
        await Promise.all([...active]);
        const pending = [...dirty.values()];
        if (pending.length === 0) return true;
        const saved = await Promise.all(pending.map(save));
        if (saved.some((success) => !success)) return false;
        // Edits during the await remain dirty and must also reach disk before closing.
      }
    },
    flushSync(write: (project: Project) => boolean): boolean {
      let saved = true;
      for (const project of dirty.values()) {
        if (ports.isDeleted(project.id)) { settle(project, true); continue; }
        try {
          if (!settle(project, write(project))) saved = false;
        } catch {
          settle(project, false);
          saved = false;
        }
      }
      return saved;
    },
  };
}

interface CloseEvent { preventDefault: () => void }
interface LifecyclePorts {
  target: EventTarget;
  flush: () => Promise<boolean>;
  flushSync: () => boolean;
  onError: (error: unknown) => void;
  nativeWindow?: {
    onCloseRequested: (handler: (event: CloseEvent) => Promise<void>) => Promise<() => void>;
  };
}

export function installProjectSaveLifecycle(ports: LifecyclePorts): () => void {
  if (ports.nativeWindow) {
    let disposed = false;
    let closing = false;
    let unlisten: (() => void) | undefined;
    void ports.nativeWindow.onCloseRequested(async (event) => {
      if (disposed || closing) { event.preventDefault(); return; }
      closing = true;
      try {
        if (!await ports.flush()) event.preventDefault();
      } catch (error) {
        event.preventDefault();
        ports.onError(error);
      } finally {
        closing = false;
      }
    }).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    }, (error) => { if (!disposed) ports.onError(error); });
    return () => { disposed = true; unlisten?.(); };
  }

  const flush = (event: Event) => {
    let saved = false;
    try { saved = ports.flushSync(); }
    catch (error) { ports.onError(error); }
    if (!saved && event.type === "beforeunload") {
      event.preventDefault();
      (event as BeforeUnloadEvent).returnValue = "";
    }
  };
  ports.target.addEventListener("beforeunload", flush);
  ports.target.addEventListener("pagehide", flush);
  return () => {
    ports.target.removeEventListener("beforeunload", flush);
    ports.target.removeEventListener("pagehide", flush);
  };
}
