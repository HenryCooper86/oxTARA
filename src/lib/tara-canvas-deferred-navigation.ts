export type DeferredCanvasFrameAction<SearchHit> =
  | { kind: "search"; hit: SearchHit }
  | { kind: "fit" };

export type CanvasFrameCallbackOwner = {
  projectId: string | null;
  generation: number;
};

export interface CanvasFrameCallbackOwnership {
  next(projectId: string | null): CanvasFrameCallbackOwner;
  commit(owner: CanvasFrameCallbackOwner): void;
  release(owner: CanvasFrameCallbackOwner): void;
  owns(owner: CanvasFrameCallbackOwner): boolean;
}

function sameFrameCallbackOwner(
  left: CanvasFrameCallbackOwner | undefined,
  right: CanvasFrameCallbackOwner,
): boolean {
  return left?.projectId === right.projectId && left.generation === right.generation;
}

/** Authority for exactly one committed canvas/project callback generation. */
export function createCanvasFrameCallbackOwnership(): CanvasFrameCallbackOwnership {
  let generation = 0;
  let committed: CanvasFrameCallbackOwner | undefined;
  return {
    next(projectId) {
      generation += 1;
      committed = undefined;
      return { projectId, generation };
    },
    commit(owner) {
      if (owner.generation !== generation) return;
      committed = { ...owner };
    },
    release(owner) {
      if (sameFrameCallbackOwner(committed, owner)) committed = undefined;
    },
    owns(owner) {
      return sameFrameCallbackOwner(committed, owner);
    },
  };
}

export type DeferredCanvasFrameToken = {
  projectId: string;
  generation: number;
};

export type DeferredCanvasFrameIntent<SearchHit> = DeferredCanvasFrameAction<SearchHit> & DeferredCanvasFrameToken;

export interface DeferredCanvasFrameNavigation<SearchHit> {
  schedule(projectId: string, action: DeferredCanvasFrameAction<SearchHit>): DeferredCanvasFrameToken;
  cancel(): void;
  take(token: DeferredCanvasFrameToken): DeferredCanvasFrameIntent<SearchHit> | undefined;
  peek(): DeferredCanvasFrameIntent<SearchHit> | undefined;
}

/** Project-owned, replaceable work waiting for a positive canvas measurement. */
export function createDeferredCanvasFrameNavigation<SearchHit>(): DeferredCanvasFrameNavigation<SearchHit> {
  let generation = 0;
  let pending: DeferredCanvasFrameIntent<SearchHit> | undefined;
  return {
    schedule(projectId, action) {
      generation += 1;
      pending = { ...action, projectId, generation };
      return { projectId, generation };
    },
    cancel() {
      generation += 1;
      pending = undefined;
    },
    take(token) {
      if (!pending) return undefined;
      if (pending.projectId !== token.projectId || pending.generation !== token.generation) return undefined;
      const result = structuredClone(pending);
      pending = undefined;
      return result;
    },
    peek() {
      return pending ? structuredClone(pending) : undefined;
    },
  };
}
