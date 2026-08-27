export type DeferredCanvasFrameAction<SearchHit> =
  | { kind: "search"; hit: SearchHit }
  | { kind: "fit" };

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
