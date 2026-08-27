export type DeferredCanvasFrameAction<SearchHit> =
  | { kind: "search"; hit: SearchHit }
  | { kind: "fit" };

export type DeferredCanvasFrameIntent<SearchHit> = DeferredCanvasFrameAction<SearchHit> & {
  projectId: string;
  generation: number;
};

export interface DeferredCanvasFrameNavigation<SearchHit> {
  schedule(projectId: string, action: DeferredCanvasFrameAction<SearchHit>): DeferredCanvasFrameIntent<SearchHit>;
  cancel(): void;
  take(projectId: string): DeferredCanvasFrameIntent<SearchHit> | undefined;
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
      return structuredClone(pending);
    },
    cancel() {
      generation += 1;
      pending = undefined;
    },
    take(projectId) {
      if (!pending) return undefined;
      if (pending.projectId !== projectId) {
        generation += 1;
        pending = undefined;
        return undefined;
      }
      const result = structuredClone(pending);
      pending = undefined;
      return result;
    },
    peek() {
      return pending ? structuredClone(pending) : undefined;
    },
  };
}
