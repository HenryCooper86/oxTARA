// Flow routing. The failure this prevents is a line that vanishes behind a
// node and reappears the other side, which on a data-flow diagram reads as a
// connection to the box it crosses -- a false statement about the system.
import { describe, expect, it } from "vitest";
import {
  curveHitsObstacle,
  curvePointAt,
  obstaclesForFlow,
  routeAround,
} from "./canvas-routing";
import type { FlowCurve } from "./canvas-labels";
import type { Rect } from "./canvas-viewport";

/** A straight run left to right at y=100. */
const straight: FlowCurve = {
  p0: { x: 0, y: 100 },
  p1: { x: 150, y: 100 },
  p2: { x: 350, y: 100 },
  p3: { x: 500, y: 100 },
};

describe("curvePointAt", () => {
  it("returns the endpoints at t=0 and t=1", () => {
    expect(curvePointAt(straight, 0)).toEqual(straight.p0);
    expect(curvePointAt(straight, 1)).toEqual(straight.p3);
  });

  it("returns the midpoint at t=0.5", () => {
    const mid = curvePointAt(straight, 0.5);
    expect(mid.x).toBeCloseTo(250, 8);
    expect(mid.y).toBeCloseTo(100, 8);
  });
});

describe("curveHitsObstacle", () => {
  const blocker: Rect = { x: 200, y: 60, width: 100, height: 80 };

  it("detects an obstacle sitting on the line", () => {
    expect(curveHitsObstacle(straight, [blocker])).toBe(true);
  });

  it("ignores obstacles well clear of the line", () => {
    expect(curveHitsObstacle(straight, [{ x: 200, y: 400, width: 100, height: 80 }])).toBe(false);
  });

  it("is false with nothing in the way", () => {
    expect(curveHitsObstacle(straight, [])).toBe(false);
  });

  // A flow's endpoints sit ON its own nodes' edges. Sampling t=0 would report
  // every flow in the diagram as blocked by the node it comes from, and bow
  // every line for no reason.
  it("does not count a rect touching only the endpoints", () => {
    const atStart: Rect = { x: -40, y: 60, width: 40, height: 80 };
    const atEnd: Rect = { x: 500, y: 60, width: 40, height: 80 };
    expect(curveHitsObstacle(straight, [atStart, atEnd])).toBe(false);
  });
});

describe("routeAround", () => {
  const blocker: Rect = { x: 200, y: 60, width: 100, height: 80 };

  it("leaves a clear curve exactly as it was", () => {
    const result = routeAround(straight, []);
    expect(result.deflected).toBe(false);
    expect(result.curve).toBe(straight);
  });

  it("bows a blocked curve until it clears", () => {
    const result = routeAround(straight, [blocker]);
    expect(result.deflected).toBe(true);
    expect(curveHitsObstacle(result.curve, [blocker])).toBe(false);
  });

  // The arrowhead's angle is a statement about the connection; a deflection
  // must not change where the flow attaches or which way it points.
  it("keeps both endpoints fixed", () => {
    const result = routeAround(straight, [blocker]);
    expect(result.curve.p0).toEqual(straight.p0);
    expect(result.curve.p3).toEqual(straight.p3);
  });

  it("moves only the inner control points", () => {
    const result = routeAround(straight, [blocker]);
    expect(result.curve.p1).not.toEqual(straight.p1);
    expect(result.curve.p2).not.toEqual(straight.p2);
  });

  it("prefers the nearer side, bowing the short way around", () => {
    // Obstacle sits just below the line, so clearing it upward is shorter.
    const low: Rect = { x: 200, y: 100, width: 100, height: 200 };
    const result = routeAround(straight, [low]);
    expect(result.deflected).toBe(true);
    // Bowed upward: smaller y than the original control points.
    expect(result.curve.p1.y).toBeLessThan(straight.p1.y);
  });

  // A flow crossing a node is bad; a flow bowed hundreds of px through
  // unrelated parts of the diagram to avoid one is worse.
  it("gives up rather than bowing arbitrarily far", () => {
    const wall: Rect = { x: -1000, y: -1000, width: 4000, height: 4000 };
    const result = routeAround(straight, [wall]);
    expect(result.deflected).toBe(false);
    expect(result.curve).toBe(straight);
  });

  it("handles a zero-length chord without dividing by zero", () => {
    const degenerate: FlowCurve = {
      p0: { x: 10, y: 10 }, p1: { x: 20, y: 20 }, p2: { x: 30, y: 30 }, p3: { x: 10, y: 10 },
    };
    const result = routeAround(degenerate, [{ x: 0, y: 0, width: 100, height: 100 }]);
    expect(result.deflected).toBe(false);
    expect(Number.isFinite(result.curve.p1.x)).toBe(true);
  });

  it("is deterministic", () => {
    expect(routeAround(straight, [blocker]).curve).toEqual(routeAround(straight, [blocker]).curve);
  });
});

describe("obstaclesForFlow", () => {
  const rects = [
    { id: "a", x: 0, y: 0, width: 10, height: 10 },
    { id: "b", x: 20, y: 0, width: 10, height: 10 },
    { id: "c", x: 40, y: 0, width: 10, height: 10 },
  ];

  it("excludes the flow's own endpoints", () => {
    expect(obstaclesForFlow(rects, "a", "c").map((r) => r.id)).toEqual(["b"]);
  });

  it("keeps every other node", () => {
    expect(obstaclesForFlow(rects, "a", "b")).toHaveLength(1);
  });
});
