// Flow-label placement. Pure, and tested here rather than through the
// component, for the same reason as the rest of the canvas geometry: vitest's
// "node" environment has no DOM to render a label into.
import { describe, expect, it } from "vitest";
import {
  curveMidpoint,
  curvePath,
  LABEL_HEIGHT,
  LABEL_WIDTH,
  placeFlowLabels,
  type FlowCurve,
} from "./canvas-labels";
import type { Rect } from "./canvas-viewport";

const straight: FlowCurve = {
  p0: { x: 0, y: 100 },
  p1: { x: 100, y: 100 },
  p2: { x: 200, y: 100 },
  p3: { x: 300, y: 100 },
};

describe("curvePath", () => {
  it("emits the cubic its control points describe", () => {
    expect(curvePath(straight)).toBe("M 0 100 C 100 100, 200 100, 300 100");
  });
});

describe("curveMidpoint", () => {
  it("sits on a straight run at its centre", () => {
    expect(curveMidpoint(straight)).toEqual({ x: 150, y: 100 });
  });

  // The bug this replaces: the label used the midpoint of the two node
  // origins, which for a curve with vertical offset is not on the line at all.
  it("follows the curve, not the chord, when the endpoints differ in y", () => {
    const arc: FlowCurve = {
      p0: { x: 0, y: 0 },
      p1: { x: 0, y: 200 },
      p2: { x: 300, y: 200 },
      p3: { x: 300, y: 0 },
    };
    const mid = curveMidpoint(arc);
    expect(mid.x).toBe(150);
    // The chord's midpoint is y=0; the curve bulges to y=150.
    expect(mid.y).toBe(150);
  });

  it("matches the exact cubic formula", () => {
    const curve: FlowCurve = {
      p0: { x: 10, y: 20 },
      p1: { x: 30, y: 60 },
      p2: { x: 70, y: 80 },
      p3: { x: 90, y: 40 },
    };
    expect(curveMidpoint(curve)).toEqual({
      x: (10 + 3 * 30 + 3 * 70 + 90) / 8,
      y: (20 + 3 * 60 + 3 * 80 + 40) / 8,
    });
  });
});

describe("placeFlowLabels", () => {
  const anchor = (id: string, x: number, y: number) => ({ id, point: { x, y } });

  it("leaves a label on its anchor when nothing is in the way", () => {
    const [placement] = placeFlowLabels([anchor("f1", 400, 300)], []);
    expect(placement).toEqual({ id: "f1", x: 400, y: 300, displaced: false });
  });

  it("moves a label off a node it would cover", () => {
    const node: Rect = { x: 400 - LABEL_WIDTH / 2, y: 300 - LABEL_HEIGHT / 2, width: LABEL_WIDTH, height: LABEL_HEIGHT };
    const [placement] = placeFlowLabels([anchor("f1", 400, 300)], [node]);
    expect(placement.displaced).toBe(true);
    expect(placement.y).not.toBe(300);
    expect(placement.x).toBe(400);
  });

  // The old index-based stagger separated labels that never collided and left
  // colliding ones stacked. Two flows anchored at the same point must end up
  // apart, and by exactly as much as it takes.
  it("separates two labels sharing an anchor", () => {
    const [first, second] = placeFlowLabels([anchor("f1", 500, 200), anchor("f2", 500, 200)], []);
    expect(first.y).toBe(200);
    expect(second.y).not.toBe(200);
    expect(Math.abs(second.y - first.y)).toBeGreaterThanOrEqual(LABEL_HEIGHT);
  });

  it("does not move labels that were never going to collide", () => {
    const placements = placeFlowLabels([anchor("f1", 0, 0), anchor("f2", 900, 600)], []);
    expect(placements.every((placement) => !placement.displaced)).toBe(true);
  });

  it("alternates above and below so displaced labels do not all drift one way", () => {
    const placements = placeFlowLabels(
      [anchor("a", 100, 400), anchor("b", 100, 400), anchor("c", 100, 400)],
      [],
    );
    const offsets = placements.map((placement) => placement.y - 400);
    expect(offsets[0]).toBe(0);
    // One goes up, one goes down -- not both down.
    expect(Math.min(...offsets)).toBeLessThan(0);
    expect(Math.max(...offsets)).toBeGreaterThan(0);
  });

  // Boxed in on every candidate: keeping the label on its own line, overlapping,
  // beats flinging it far from the flow it names. It stays a button either way.
  it("falls back to the anchor when every candidate is blocked", () => {
    const wall: Rect = { x: -1000, y: -1000, width: 4000, height: 4000 };
    const [placement] = placeFlowLabels([anchor("f1", 300, 300)], [wall]);
    expect(placement).toEqual({ id: "f1", x: 300, y: 300, displaced: false });
  });

  it("is deterministic for the same input", () => {
    const input = [anchor("a", 100, 100), anchor("b", 100, 110), anchor("c", 105, 100)];
    expect(placeFlowLabels(input, [])).toEqual(placeFlowLabels(input, []));
  });

  it("returns one placement per anchor, in order", () => {
    const placements = placeFlowLabels([anchor("a", 0, 0), anchor("b", 50, 0), anchor("c", 100, 0)], []);
    expect(placements.map((placement) => placement.id)).toEqual(["a", "b", "c"]);
  });

  it("handles no flows", () => {
    expect(placeFlowLabels([], [{ x: 0, y: 0, width: 10, height: 10 }])).toEqual([]);
  });
});
