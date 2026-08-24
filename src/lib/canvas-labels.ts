// oxTARA — flow-label placement for the architecture canvas.
//
// A flow's label used to sit at the midpoint of its two endpoints' *origins*,
// offset by `(index % 3 - 1) * 18`. Two things were wrong with that. The
// midpoint of two origins is not a point on the curve the flow actually draws,
// so labels floated off their own line; and the offset was keyed to array
// index rather than to whether anything was in the way, so it separated labels
// that never collided and left labels that did collide stacked on top of each
// other -- and on top of nodes. Auto-layout made it obvious by packing nodes
// into tight columns.
//
// This places each label on its curve and then moves it only if it overlaps
// something. Pure, so it is testable in the DOM-less "node" environment.
import type { Point, Rect } from "./canvas-viewport";
import { rectsIntersect } from "./canvas-viewport";

/**
 * A cubic bezier's four control points, shared by the path the canvas draws
 * and the anchor its label hangs from. Keeping one source for both is the
 * point: two independent copies of the curve is exactly how the label came to
 * sit somewhere the line did not go.
 */
export interface FlowCurve {
  p0: Point;
  p1: Point;
  p2: Point;
  p3: Point;
}

/** The SVG path command for a curve. */
export function curvePath(curve: FlowCurve): string {
  const { p0, p1, p2, p3 } = curve;
  return `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`;
}

/**
 * The point halfway along the curve.
 *
 * B(0.5) for a cubic reduces to (P0 + 3·P1 + 3·P2 + P3) / 8 -- exact, and
 * cheaper than sampling. This is the difference between a label that sits on
 * its line and one that floats near it.
 */
export function curveMidpoint(curve: FlowCurve): Point {
  const { p0, p1, p2, p3 } = curve;
  return {
    x: (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8,
    y: (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8,
  };
}

/** Assumed label box, matching `.architecture-flow-label`'s max-width and line box. */
export const LABEL_WIDTH = 132;
export const LABEL_HEIGHT = 32;

/** How far each successive attempt moves a label off its anchor. */
const STEP = 20;
/** Attempts per label before giving up and leaving it on its anchor. */
const MAX_ATTEMPTS = 7;

export interface LabelPlacement {
  id: string;
  /** Centre of the label, in world coordinates. */
  x: number;
  y: number;
  /** True when the label had to move off its anchor to avoid an overlap. */
  displaced: boolean;
}

function boxAt(centre: Point): Rect {
  return {
    x: centre.x - LABEL_WIDTH / 2,
    y: centre.y - LABEL_HEIGHT / 2,
    width: LABEL_WIDTH,
    height: LABEL_HEIGHT,
  };
}

/**
 * Place each label at its anchor, moving it only when it would overlap a node
 * or a label already placed.
 *
 * Candidates alternate above and below the anchor at growing distance, so a
 * displaced label stays as near its own line as the obstacles allow and the
 * diagram does not develop a systematic downward drift. Perpendicular offset
 * would hug the curve more closely still, but vertical is what keeps a label's
 * text baseline aligned with its neighbours', which matters more for reading a
 * row of protocol names than a few px of proximity does.
 *
 * Deterministic: the same input order always yields the same output, so a
 * re-render never reshuffles labels. Order matters (earlier flows get their
 * first choice), which is why the caller passes flows in their stable array
 * order rather than in a sorted-by-position order that a node move could
 * change.
 */
export function placeFlowLabels(
  anchors: Array<{ id: string; point: Point }>,
  obstacles: Rect[],
): LabelPlacement[] {
  const placements: LabelPlacement[] = [];
  const taken: Rect[] = [];

  for (const anchor of anchors) {
    let chosen: Point = anchor.point;
    let displaced = false;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      // 0, -20, +20, -40, +40, ...
      const magnitude = Math.ceil(attempt / 2) * STEP;
      const direction = attempt % 2 === 1 ? -1 : 1;
      const candidate = { x: anchor.point.x, y: anchor.point.y + magnitude * direction };
      const box = boxAt(candidate);
      const clash =
        obstacles.some((obstacle) => rectsIntersect(box, obstacle)) ||
        taken.some((other) => rectsIntersect(box, other));
      if (!clash) {
        chosen = candidate;
        displaced = attempt > 0;
        break;
      }
      // Last attempt and still clashing: keep the anchor. A label on its own
      // line, overlapping, is more useful than one flung far from the flow it
      // names -- and it is still selectable, since it stays a button.
      if (attempt === MAX_ATTEMPTS - 1) {
        chosen = anchor.point;
        displaced = false;
      }
    }

    taken.push(boxAt(chosen));
    placements.push({ id: anchor.id, x: chosen.x, y: chosen.y, displaced });
  }

  return placements;
}
