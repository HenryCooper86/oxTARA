import { describe, expect, it, vi } from "vitest";
import {
  createCanvasNavigationHistory,
  createCanvasPresentationNavigationController,
  type CanvasPresentationState,
} from "./tara-canvas-navigation";

function presentation(id: string): CanvasPresentationState {
  return {
    lens: "system",
    viewport: { x: id.charCodeAt(0), y: 40, k: 1.2 },
    layers: {
      elements: true,
      flows: true,
      trustBoundaries: true,
      analystGroups: true,
      labels: true,
      warnings: true,
    },
    overlay: "none",
    overlayLens: { stride: "all", focus: "all" },
    collapsedGroupIds: ["group-b", "group-a"],
    selection: { kind: "element", id },
  };
}

describe("canvas navigation history", () => {
  it("moves backward and forward without altering analytical state", () => {
    const history = createCanvasNavigationHistory(3);
    history.push(presentation("a"));
    history.push(presentation("b"));

    expect(history.back(presentation("c"))?.selection).toEqual({ kind: "element", id: "b" });
    expect(history.forward(presentation("b"))?.selection).toEqual({ kind: "element", id: "c" });
  });

  it("deduplicates identical consecutive presentation states despite collapsed-id order", () => {
    const history = createCanvasNavigationHistory();
    history.push(presentation("a"));
    history.push({ ...structuredClone(presentation("a")), collapsedGroupIds: ["group-a", "group-b"] });

    expect(history.size()).toBe(1);
  });

  it("returns clone-safe snapshots, bounds each direction, and clears abandoned forward locations", () => {
    const history = createCanvasNavigationHistory(2);
    const a = presentation("a");
    history.push(a);
    a.viewport.x = 999;
    history.push(presentation("b"));
    history.push(presentation("c"));

    expect(history.back(presentation("d"))?.selection).toEqual({ kind: "element", id: "c" });
    const returned = history.back(presentation("c"));
    expect(returned?.selection).toEqual({ kind: "element", id: "b" });
    if (returned?.selection && returned.selection.kind !== "elements") returned.selection.id = "mutated";
    expect(history.forward(presentation("b"))?.selection).toEqual({ kind: "element", id: "c" });

    history.push(presentation("e"));
    expect(history.canForward()).toBe(false);
    expect(history.size()).toBeLessThanOrEqual(2);
  });

  it("clears an abandoned Forward branch even when the replacement push deduplicates", () => {
    const history = createCanvasNavigationHistory();
    history.push(presentation("a"));
    history.push(presentation("b"));

    expect(history.back(presentation("c"))?.selection).toEqual({ kind: "element", id: "b" });
    expect(history.canForward()).toBe(true);

    history.push(presentation("a"));

    expect(history.canForward()).toBe(false);
    expect(history.forward(presentation("a"))).toBeUndefined();
  });

  it("drives a stateful search, fit, saved-view, Back, Forward, branch, and project-transition session", () => {
    const history = createCanvasNavigationHistory();
    const clear = vi.spyOn(history, "clear");
    const sources: string[] = [];
    let current = presentation("a");
    const controller = createCanvasPresentationNavigationController(history, {
      current: () => current,
      apply: (next, source) => {
        current = next;
        sources.push(source);
      },
    }, "project-a");

    expect(controller.canBack()).toBe(false);
    expect(controller.canForward()).toBe(false);
    controller.navigate(presentation("b"), "search");
    controller.navigate(presentation("c"), "fit");
    controller.navigate(presentation("d"), "saved-view");
    expect(controller.canBack()).toBe(true);
    expect(controller.back()).toBe(true);
    expect(controller.back()).toBe(true);
    expect(controller.forward()).toBe(true);
    expect(current.selection).toEqual({ kind: "element", id: "c" });
    expect(sources).toEqual(["search", "fit", "saved-view", "back", "back", "forward"]);

    controller.navigate(presentation("c"), "fit");
    expect(controller.canForward()).toBe(false);
    expect(controller.forward()).toBe(false);

    expect(controller.syncProject("project-b")).toBe(true);
    expect(controller.canBack()).toBe(false);
    expect(controller.syncProject("project-a")).toBe(true);
    expect(clear).toHaveBeenCalledTimes(2);
  });
});
