// oxTARA — the architecture diagram's shared geometry.
//
// Node metrics, default placement and flow curves live here rather than inside
// ArchitectureCanvas.tsx because the canvas is no longer the only thing that
// draws this diagram: the report sheet renders it too. Two copies of "where
// does an unpositioned element go" or "what curve does a flow take" would let
// the printed deliverable disagree with the screen it was reviewed on.
import type { Architecture, CanvasPosition } from "./types";
import type { FlowCurve } from "./canvas-labels";

// Exported so membership-by-containment in Architecture.tsx measures nodes
// with the same box the canvas draws them in -- two copies of these numbers
// would put an element in a trust zone on screen and out of it in the model.
export const NODE_WIDTH = 172;
export const NODE_HEIGHT = 76;

export function defaultPosition(index: number, total: number): CanvasPosition {
  const columns = Math.min(Math.max(total, 1), 5);
  const column = index % columns;
  const row = Math.floor(index / columns);
  const horizontalSpace = columns === 1 ? 0 : 760 / (columns - 1);
  return {
    x: Math.round(columns === 1 ? 414 : 34 + column * horizontalSpace),
    y: Math.round(total <= 5 ? 205 : 105 + row * 190),
  };
}

// The curve a flow draws, as control points. Returned rather than rendered
// straight to a path string so the label can hang off the *same* curve -- see
// canvas-labels.ts on the two-copies-of-the-geometry bug that caused.
export function flowCurve(source: CanvasPosition, target: CanvasPosition): FlowCurve {
  const startX = source.x + NODE_WIDTH;
  const startY = source.y + NODE_HEIGHT / 2;
  const endX = target.x;
  const endY = target.y + NODE_HEIGHT / 2;
  const distance = endX - startX;
  if (distance >= 40) {
    const bend = Math.max(48, distance * 0.42);
    return {
      p0: { x: startX, y: startY },
      p1: { x: startX + bend, y: startY },
      p2: { x: endX - bend, y: endY },
      p3: { x: endX, y: endY },
    };
  }
  // Target is level with or behind the source: route under both instead of
  // drawing a line that doubles back through them.
  const startCenterX = source.x + NODE_WIDTH / 2;
  const endCenterX = target.x + NODE_WIDTH / 2;
  const offset = Math.max(88, Math.abs(startCenterX - endCenterX) * 0.3);
  return {
    p0: { x: startCenterX, y: source.y + NODE_HEIGHT },
    p1: { x: startCenterX, y: source.y + NODE_HEIGHT + offset },
    p2: { x: endCenterX, y: target.y - offset },
    p3: { x: endCenterX, y: target.y },
  };
}

// Element positions, resolved the same way in every consumer: stored position
// first, `defaultPosition` for an element that has never been placed.
export function positionsFor(architecture: Architecture): Map<string, CanvasPosition> {
  const positions = new Map<string, CanvasPosition>();
  architecture.elements.forEach((element, index) => {
    positions.set(element.id, element.position ?? defaultPosition(index, architecture.elements.length));
  });
  return positions;
}
