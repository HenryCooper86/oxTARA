import { describe, expect, it } from "vitest";
import { createDeferredCanvasFrameNavigation } from "./tara-canvas-deferred-navigation";

describe("deferred canvas frame navigation", () => {
  it("replaces older search/Fit work and consumes only the current project intent once", () => {
    const deferred = createDeferredCanvasFrameNavigation<string>();
    deferred.schedule("project-a", { kind: "search", hit: "first" });
    deferred.schedule("project-a", { kind: "fit" });

    expect(deferred.take("project-a")).toEqual({ kind: "fit", projectId: "project-a", generation: 2 });
    expect(deferred.take("project-a")).toBeUndefined();
  });

  it("synchronously rejects an old-project intent before a new-project measurement can consume it", () => {
    const deferred = createDeferredCanvasFrameNavigation<string>();
    deferred.schedule("project-a", { kind: "search", hit: "a-hit" });

    expect(deferred.take("project-b")).toBeUndefined();
    expect(deferred.peek()).toBeUndefined();
  });

  it("cancels pending work for any competing presentation operation", () => {
    const deferred = createDeferredCanvasFrameNavigation<string>();
    for (const operation of ["saved-view", "back", "forward", "minimap", "viewport", "layers"] as const) {
      deferred.schedule("project-a", { kind: "search", hit: operation });
      deferred.cancel();
      expect(deferred.take("project-a"), operation).toBeUndefined();
    }
  });
});
