// oxTARA — keeping data flows out of the boxes they pass.
//
// A flow is drawn as a single cubic from the source's right edge to the
// target's left edge. With nodes scattered that was fine; once auto-layout
// packs them into columns, a flow from column 0 to column 3 runs straight
// through whatever sits in columns 1 and 2. A line that disappears behind a
// node and reappears the other side reads as two different flows, or as a
// connection to the box it crosses -- which on a data-flow diagram is a
// statement about the system, and a false one.
//
// This is a deflection, not a router. A full obstacle-avoiding router (A* over
// a grid, orthogonal segments, corner smoothing) is a large piece of
// machinery, and the problem here is narrow: curves are already smooth and
// already go roughly the right way, they just need to bow around what is in
// the way. Bowing the existing curve keeps every flow a single stroke with the
// same visual language, and costs one pure function.
import type { FlowCurve } from "./canvas-labels";
import type { Point, Rect } from "./canvas-viewport";

/** Point on a cubic at parameter `t`. */
export function curvePointAt(curve: FlowCurve, t: number): Point {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return {
    x: a * curve.p0.x + b * curve.p1.x + c * curve.p2.x + d * curve.p3.x,
    y: a * curve.p0.y + b * curve.p1.y + c * curve.p2.y + d * curve.p3.y,
  };
}

function inside(rect: Rect, point: Point): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}

/**
 * Does the curve pass through any obstacle?
 *
 * Sampled rather than solved: an exact cubic-vs-rectangle intersection is four
 * cubic root-findings per edge of every rect, and the answer only has to be
 * good enough to decide whether to bow the curve. Sampling starts and ends
 * inside the parameter range because a flow's endpoints sit ON its own
 * endpoints' node edges -- testing t=0 would report every flow as blocked by
 * the node it comes from.
 */
export function curveHitsObstacle(curve: FlowCurve, obstacles: Rect[], samples = 18): boolean {
  if (obstacles.length === 0) return false;
  for (let step = 1; step < samples; step += 1) {
    const t = step / samples;
    const point = curvePointAt(curve, t);
    for (const obstacle of obstacles) {
      if (inside(obstacle, point)) return true;
    }
  }
  return false;
}

/** How far each successive attempt bows the curve, in world px. */
const DEFLECTION_STEP = 46;
const MAX_ATTEMPTS = 4;

export interface RoutedCurve {
  curve: FlowCurve;
  /** True when the curve had to bow to clear something. */
  deflected: boolean;
}

/**
 * Bow the curve until it clears every obstacle, or give up and return the
 * original.
 *
 * Only the two inner control points move, and only along the normal of the
 * chord, so the flow still leaves its source and arrives at its target at the
 * same points and in the same direction -- an arrowhead that changed angle
 * would suggest the connection itself had changed.
 *
 * Both signs are tried at each magnitude, nearer side first, so a flow bows
 * the short way around an obstacle rather than always the same way. Giving up
 * returns the undeflected curve: a flow that crosses a node is bad, but a
 * flow bowed 200px into unrelated parts of the diagram to avoid one is worse,
 * and the caller can still see it is crossing.
 */
export function routeAround(curve: FlowCurve, obstacles: Rect[]): RoutedCurve {
  if (!curveHitsObstacle(curve, obstacles)) return { curve, deflected: false };

  const dx = curve.p3.x - curve.p0.x;
  const dy = curve.p3.y - curve.p0.y;
  const length = Math.hypot(dx, dy);
  // A zero-length chord has no normal to deflect along; nothing sensible to do.
  if (length === 0) return { curve, deflected: false };
  const normal = { x: -dy / length, y: dx / length };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const magnitude = attempt * DEFLECTION_STEP;
    for (const sign of [1, -1]) {
      const shift = { x: normal.x * magnitude * sign, y: normal.y * magnitude * sign };
      const candidate: FlowCurve = {
        p0: curve.p0,
        p1: { x: curve.p1.x + shift.x, y: curve.p1.y + shift.y },
        p2: { x: curve.p2.x + shift.x, y: curve.p2.y + shift.y },
        p3: curve.p3,
      };
      if (!curveHitsObstacle(candidate, obstacles)) return { curve: candidate, deflected: true };
    }
  }

  return { curve, deflected: false };
}

/**
 * The obstacles a given flow must avoid: every node except the two it
 * connects.
 *
 * Excluding its own endpoints is not an optimisation -- a flow starts and ends
 * on their edges, so counting them would make every flow permanently blocked
 * and bow every line in the diagram for no reason.
 */
export function obstaclesForFlow<T extends Rect & { id: string }>(
  nodeRects: T[],
  sourceId: string,
  targetId: string,
): T[] {
  return nodeRects.filter((rect) => rect.id !== sourceId && rect.id !== targetId);
}
