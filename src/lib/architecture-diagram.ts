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
import { xmlEscape } from "./xml";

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

const SVG_NODE_PALETTE: Record<string, { fill: string; stroke: string; badge: string }> = {
  ecu: { fill: "#eff6ff", stroke: "#1d4ed8", badge: "#1e40af" },
  process: { fill: "#f0fdf4", stroke: "#15803d", badge: "#166534" },
  datastore: { fill: "#fefce8", stroke: "#a16207", badge: "#854d0e" },
  external: { fill: "#fdf2f8", stroke: "#be185d", badge: "#9d174d" },
};

function clipText(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= maxChars ? clean : `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

/**
 * Serializes a `DiagramModel` (or `Architecture`) into a self-contained, XML-safe
 * standalone SVG string suitable for file export, browser rasterization, and OOXML embedding.
 */
export function renderArchitectureSvg(input: Architecture | DiagramModel | undefined): string {
  const model: DiagramModel = input && "zones" in input && "nodes" in input
    ? input
    : buildArchitectureDiagram(input as Architecture | undefined);
  if (model.width <= 0 || model.height <= 0 || model.nodes.length === 0) return "";

  const zonesXml = [...model.zones]
    .sort((a, b) => a.depth - b.depth)
    .map((zone) => {
      const fill = zone.depth % 2 === 0 ? "#f8fafc" : "#f1f5f9";
      return [
        `<g data-zone="${xmlEscape(zone.id)}">`,
        `<rect x="${zone.x.toFixed(1)}" y="${zone.y.toFixed(1)}" width="${zone.width.toFixed(1)}" height="${zone.height.toFixed(1)}" rx="8" fill="${fill}" stroke="#64748b" stroke-width="1.5" stroke-dasharray="6 4"/>`,
        `<text x="${(zone.x + 10).toFixed(1)}" y="${(zone.y + 18).toFixed(1)}" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="11" font-weight="600" fill="#334155">${xmlEscape(clipText(zone.name, 42))}</text>`,
        `</g>`,
      ].join("");
    })
    .join("");

  const edgesXml = model.edges
    .map((edge) => [
      `<g data-edge="${xmlEscape(edge.id)}">`,
      `<path d="${xmlEscape(edge.path)}" fill="none" stroke="#475569" stroke-width="1.6" marker-end="url(#oxtara-arrow)"/>`,
      `<text x="${edge.labelX.toFixed(1)}" y="${(edge.labelY - 4).toFixed(1)}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="10" fill="#1e293b">${xmlEscape(clipText(edge.label, 34))}</text>`,
      `</g>`,
    ].join(""))
    .join("");

  const nodesXml = model.nodes
    .map((node) => {
      const palette = SVG_NODE_PALETTE[node.kind] ?? { fill: "#f8fafc", stroke: "#334155", badge: "#334155" };
      const cx = node.x + node.width / 2;
      return [
        `<g data-node="${xmlEscape(node.id)}">`,
        `<rect x="${node.x.toFixed(1)}" y="${node.y.toFixed(1)}" width="${node.width.toFixed(1)}" height="${node.height.toFixed(1)}" rx="8" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="1.8"/>`,
        `<text x="${cx.toFixed(1)}" y="${(node.y + 20).toFixed(1)}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="9.5" font-weight="700" fill="${palette.badge}">${xmlEscape(node.kind.toUpperCase())}</text>`,
        `<text x="${cx.toFixed(1)}" y="${(node.y + 39).toFixed(1)}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="12" font-weight="600" fill="#0f172a">${xmlEscape(clipText(node.name, 26))}</text>`,
        `</g>`,
      ].join("");
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${model.width}" height="${model.height}" viewBox="0 0 ${model.width} ${model.height}" role="img" aria-label="Vehicle system architecture diagram">
<defs><marker id="oxtara-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/></marker></defs>
<rect width="${model.width}" height="${model.height}" fill="#ffffff"/>
${zonesXml}
${edgesXml}
${nodesXml}
</svg>`;
}
