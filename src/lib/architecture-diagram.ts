// oxTARA — the architecture diagram as a flat, renderable model.
//
// The report is the deliverable an OEM cybersecurity team signs off, and it
// carried no picture of the system it assessed: a reader got "4 elements and 3
// interactions across 2 trust zones" in prose and nothing to look at. This
// builds the same diagram the canvas draws, laid out in its own coordinate
// space, so the report sheet can render it as inline SVG.
//
// Everything comes from canvas-geometry.ts, canvas-boundaries.ts and
// canvas-labels.ts rather than being recomputed here. That is the whole point:
// a second implementation of node placement or flow curvature would let the
// printed document disagree with the screen it was reviewed on, and nobody
// would notice until an auditor asked why the PDF shows a different diagram.
import type { Architecture } from "./types";
import { flowCurve, NODE_HEIGHT, NODE_WIDTH, positionsFor } from "./canvas-geometry";
import { nestingDepth, resolveRegions } from "./canvas-boundaries";
import { curveMidpoint, curvePath, placeFlowLabels } from "./canvas-labels";
import { contentBounds } from "./canvas-viewport";
import { obstaclesForFlow, routeAround } from "./canvas-routing";

export interface DiagramZone {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

export interface DiagramNode {
  id: string;
  name: string;
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DiagramEdge {
  id: string;
  label: string;
  /** SVG path data for the flow's curve. */
  path: string;
  labelX: number;
  labelY: number;
}

export interface DiagramModel {
  /** Viewport dimensions for the SVG, tight around the content plus padding. */
  width: number;
  height: number;
  zones: DiagramZone[];
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

/** Breathing room around the content, in diagram units. */
const PAD = 28;

/**
 * Build the diagram for a printed page.
 *
 * The content is translated so its top-left sits at PAD rather than wherever it
 * happens to be in the canvas's world. A diagram whose author had dragged
 * everything to x=4000 would otherwise render as a mostly-empty page with the
 * system tucked into one corner -- correct coordinates, useless figure.
 *
 * Returns a zero-size model for an empty architecture so the caller can decide
 * whether to omit the figure entirely rather than print an empty box.
 */
export function buildArchitectureDiagram(architecture: Architecture | undefined): DiagramModel {
  if (!architecture || architecture.elements.length === 0) {
    return { width: 0, height: 0, zones: [], nodes: [], edges: [] };
  }

  const positions = positionsFor(architecture);
  const regions = resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT);
  const depths = nestingDepth(regions);

  const nodeRects = architecture.elements.map((element) => {
    const position = positions.get(element.id)!;
    return { id: element.id, x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT };
  });

  // Zones are included in the bounds: one drawn wider than its members would
  // otherwise be clipped by the viewBox.
  const bounds = contentBounds([...nodeRects, ...regions.map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }))]);
  const offsetX = bounds ? PAD - bounds.x : PAD;
  const offsetY = bounds ? PAD - bounds.y : PAD;

  // Routed exactly as the canvas routes them -- same function, same obstacles
  // -- so a flow that bows around a node on screen bows the same way in print.
  const routed = new Map<string, ReturnType<typeof flowCurve>>();
  for (const flow of architecture.flows) {
    const source = positions.get(flow.sourceId);
    const target = positions.get(flow.targetId);
    // A flow whose endpoint was deleted is skipped, exactly as the canvas
    // skips it, so the figure never draws a line into nothing.
    if (!source || !target) continue;
    const obstacles = obstaclesForFlow(nodeRects, flow.sourceId, flow.targetId);
    routed.set(flow.id, routeAround(flowCurve(source, target), obstacles).curve);
  }

  const anchors = architecture.flows.flatMap((flow) => {
    const curve = routed.get(flow.id);
    return curve ? [{ id: flow.id, point: curveMidpoint(curve) }] : [];
  });
  const zoneLabelRects = regions.map((region) => ({ x: region.x + 4, y: region.y + 2, width: 150, height: 24 }));
  const placements = new Map(
    placeFlowLabels(anchors, [...nodeRects, ...zoneLabelRects]).map((placement) => [placement.id, placement]),
  );

  const edges: DiagramEdge[] = architecture.flows.flatMap((flow) => {
    const placement = placements.get(flow.id);
    const curve = routed.get(flow.id);
    if (!curve || !placement) return [];
    const shifted = {
      p0: { x: curve.p0.x + offsetX, y: curve.p0.y + offsetY },
      p1: { x: curve.p1.x + offsetX, y: curve.p1.y + offsetY },
      p2: { x: curve.p2.x + offsetX, y: curve.p2.y + offsetY },
      p3: { x: curve.p3.x + offsetX, y: curve.p3.y + offsetY },
    };
    return [{
      id: flow.id,
      label: flow.name || flow.protocol || "data",
      path: curvePath(shifted),
      labelX: placement.x + offsetX,
      labelY: placement.y + offsetY,
    }];
  });

  return {
    width: Math.round((bounds?.width ?? 0) + PAD * 2),
    height: Math.round((bounds?.height ?? 0) + PAD * 2),
    zones: regions.map((region) => ({
      id: region.id,
      name: region.name,
      x: region.x + offsetX,
      y: region.y + offsetY,
      width: region.width,
      height: region.height,
      depth: depths.get(region.id) ?? 0,
    })),
    nodes: architecture.elements.map((element, index) => {
      const rect = nodeRects[index];
      return {
        id: element.id,
        name: element.name,
        kind: element.kind,
        x: rect.x + offsetX,
        y: rect.y + offsetY,
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
      };
    }),
    edges,
  };
}
