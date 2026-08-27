import { describe, expect, it } from "vitest";
import {
  createCanvasFrameCallbackOwnership,
  createDeferredCanvasFrameNavigation,
} from "./tara-canvas-deferred-navigation";

describe("committed canvas frame callback ownership", () => {
  it("authorizes only a committed owner and invalidates it synchronously", () => {
    const ownership = createCanvasFrameCallbackOwnership();
    const owner = ownership.next("project-a");

    expect(ownership.owns(owner)).toBe(false);
    ownership.commit(owner);
    expect(ownership.owns(owner)).toBe(true);

    const replacement = ownership.next("project-a");
    expect(ownership.owns(owner)).toBe(false);
    expect(ownership.owns(replacement)).toBe(false);
    ownership.commit(replacement);
    expect(ownership.owns(replacement)).toBe(true);
  });

  it("does not let stale cleanup release a newer committed owner", () => {
    const ownership = createCanvasFrameCallbackOwnership();
    const first = ownership.next("project-a");
    const replacement = ownership.next("project-a");

    ownership.commit(first);
    ownership.commit(replacement);
    ownership.release(first);

    expect(ownership.owns(first)).toBe(false);
    expect(ownership.owns(replacement)).toBe(true);
    ownership.release(replacement);
    expect(ownership.owns(replacement)).toBe(false);
  });
});

describe("deferred canvas frame navigation", () => {
  it("requires the exact scheduled token and leaves a replacement pending after an older same-project callback", () => {
    const deferred = createDeferredCanvasFrameNavigation<string>();
    const first = deferred.schedule("project-a", { kind: "search", hit: "first" });
    const replacement = deferred.schedule("project-a", { kind: "fit" });

    expect(deferred.take(first)).toBeUndefined();
    expect(deferred.peek()).toEqual({ kind: "fit", projectId: "project-a", generation: 2 });
    expect(deferred.take(replacement)).toEqual({ kind: "fit", projectId: "project-a", generation: 2 });
    expect(deferred.take(replacement)).toBeUndefined();
  });

  it("does not let an old-project callback discard newer work owned by another project", () => {
    const deferred = createDeferredCanvasFrameNavigation<string>();
    const oldProject = deferred.schedule("project-a", { kind: "search", hit: "a-hit" });
    const currentProject = deferred.schedule("project-b", { kind: "search", hit: "b-hit" });

    expect(deferred.take(oldProject)).toBeUndefined();
    expect(deferred.peek()).toEqual({ kind: "search", hit: "b-hit", projectId: "project-b", generation: 2 });
    expect(deferred.take(currentProject)).toEqual({ kind: "search", hit: "b-hit", projectId: "project-b", generation: 2 });
  });

  it("cancels pending work for any competing presentation operation", () => {
    const deferred = createDeferredCanvasFrameNavigation<string>();
    for (const operation of ["saved-view", "back", "forward", "minimap", "viewport", "layers"] as const) {
      const token = deferred.schedule("project-a", { kind: "search", hit: operation });
      deferred.cancel();
      expect(deferred.take(token), operation).toBeUndefined();
    }
  });
});
