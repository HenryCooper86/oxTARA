import { NODE_HEIGHT, NODE_WIDTH, positionsFor } from "./canvas-geometry";
import { clampRectToWorld, fitViewport, type Rect, type Viewport } from "./canvas-viewport";
import type { ModelMessage } from "./dfd";
import { fuzzyRank } from "./fuzzy";
import { type CanvasObjectRef } from "./tara-canvas";
import { projectSystemLens, systemElementKindLabel } from "./tara-canvas-projection";
import type { ResolvedCanvasGroups } from "./tara-canvas-groups";
import { systemCanvasArchitecture } from "./tara-canvas-workspace";
import type { CanvasLayerVisibility, ElementSecurityProfile, FlowSecurityProfile, Project } from "./types";

export type CanvasSearchKind = "architectureElement" | "dataFlow" | "trustBoundary";

export interface CanvasSearchHit {
  ref: CanvasObjectRef;
  lens: "system";
  kind: CanvasSearchKind;
  label: string;
  context: string;
  searchText: string;
  validation: "none" | "info" | "warning" | "error";
  rect: Rect;
}

const SEARCH_KIND_TERMS: Record<CanvasSearchKind, string> = {
  architectureElement: "Architecture element",
  dataFlow: "Data flow",
  trustBoundary: "Trust boundary",
};

function semanticSearchCandidates(hits: CanvasSearchHit[], query: string): CanvasSearchHit[] {
  const normalized = query.trim().toLocaleLowerCase();
  const kind = (Object.entries(SEARCH_KIND_TERMS) as Array<[CanvasSearchKind, string]>)
    .find(([, term]) => term.toLocaleLowerCase() === normalized)?.[0];
  if (kind) return hits.filter((hit) => hit.kind === kind);
  if (normalized === "info" || normalized === "warning" || normalized === "error") {
    return hits.filter((hit) => hit.validation === normalized);
  }
  if (normalized === "none") return [];
  return hits;
}

export const DEFAULT_CANVAS_LAYERS: CanvasLayerVisibility = {
  elements: true,
  flows: true,
  trustBoundaries: true,
  analystGroups: true,
  labels: true,
  warnings: true,
};

export interface CanvasRevealContext {
  layers: CanvasLayerVisibility;
  containingGroupId?: string;
  resolvedGroups?: ResolvedCanvasGroups;
}

export interface CanvasReveal {
  layer: "elements" | "flows" | "trustBoundaries";
  expandGroupIds: string[];
}

const ELEMENT_SECURITY_KEYS = [
  "outOfScope", "outOfScopeReason", "safetyCritical", "authenticated",
  "authorization", "secureBoot", "encryptedAtRest", "auditLogging",
] as const satisfies readonly (keyof ElementSecurityProfile)[];
const FLOW_SECURITY_KEYS = [
  "sourceAuthenticated", "destinationAuthenticated", "confidentialityProtected",
  "integrityProtected", "replayProtected", "rateLimited", "auditLogged",
] as const satisfies readonly (keyof FlowSecurityProfile)[];

function securityText<T extends object>(profile: T | undefined, keys: readonly (keyof T)[]): string {
  if (!profile) return "";
  return keys.flatMap((key) => profile[key] === undefined ? [] : [`${String(key)}: ${String(profile[key])}`]).join(" ");
}

function severityFor(
  messages: readonly ModelMessage[],
  kind: "element" | "flow",
  id: string,
): CanvasSearchHit["validation"] {
  const severity = messages.reduce<CanvasSearchHit["validation"]>((highest, message) => {
    if (message.entity?.kind !== kind || message.entity.id !== id) return highest;
    const weight = { none: 0, info: 1, warning: 2, error: 3 } as const;
    return weight[message.severity] > weight[highest] ? message.severity : highest;
  }, "none");
  return severity;
}

function flowRect(source: Rect | undefined, target: Rect | undefined): Rect {
  const rects = [source, target].filter((rect): rect is Rect => Boolean(rect));
  if (rects.length === 0) return { x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT };
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Collect every System-domain canvas object without considering transient layer
 * visibility or collapsed groups. Projection supplies stable references and
 * preferred workspace geometry; no non-System project trees are traversed.
 */
export function collectSystemCanvasHits(project: Project, messages: readonly ModelMessage[]): CanvasSearchHit[] {
  const architecture = systemCanvasArchitecture(project);
  const projection = projectSystemLens(project);
  const positions = positionsFor(architecture);
  const nodeRects = new Map(architecture.elements.map((element) => {
    const position = positions.get(element.id)!;
    return [element.id, { x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT } satisfies Rect];
  }));
  const nodeRefs = new Map(projection.nodes.map((node) => [node.ref.id, node.ref]));
  const edgeRefs = new Map(projection.edges.map((edge) => [edge.ref.id, edge.ref]));
  const groupRefs = new Map(projection.groups.map((group) => [group.ref.id, group]));
  const elementNames = new Map(architecture.elements.map((element) => [element.id, element.name || element.id]));

  const elements: CanvasSearchHit[] = architecture.elements.map((element) => ({
    ref: nodeRefs.get(element.id) ?? { kind: "architectureElement", id: element.id },
    lens: "system",
    kind: "architectureElement",
    label: element.name || element.id,
    context: systemElementKindLabel(element.kind),
    searchText: [
      element.id,
      element.kind,
      systemElementKindLabel(element.kind),
      element.description,
      element.assetId,
      ...element.boundaries,
      securityText(element.security, ELEMENT_SECURITY_KEYS),
    ].filter(Boolean).join(" "),
    validation: severityFor(messages, "element", element.id),
    rect: nodeRects.get(element.id)!,
  }));

  const flows: CanvasSearchHit[] = architecture.flows.map((flow) => ({
    ref: edgeRefs.get(flow.id) ?? { kind: "dataFlow", id: flow.id },
    lens: "system",
    kind: "dataFlow",
    label: flow.name || "Data flow",
    context: `${elementNames.get(flow.sourceId) ?? flow.sourceId} → ${elementNames.get(flow.targetId) ?? flow.targetId} · ${flow.protocol}`,
    searchText: [
      flow.id,
      flow.sourceId,
      elementNames.get(flow.sourceId),
      flow.targetId,
      elementNames.get(flow.targetId),
      flow.protocol,
      flow.description,
      `crossesBoundary: ${flow.crossesBoundary}`,
      `authenticated: ${flow.authenticated}`,
      securityText(flow.security, FLOW_SECURITY_KEYS),
    ].filter(Boolean).join(" "),
    validation: severityFor(messages, "flow", flow.id),
    rect: flowRect(nodeRects.get(flow.sourceId), nodeRects.get(flow.targetId)),
  }));

  const boundaries: CanvasSearchHit[] = (architecture.boundaries ?? []).map((boundary) => {
    const projected = groupRefs.get(boundary.id);
    return {
      ref: projected?.ref ?? { kind: "trustBoundary", id: boundary.id },
      lens: "system",
      kind: "trustBoundary",
      label: boundary.name || boundary.id,
      context: "Trust boundary",
      searchText: [boundary.id, boundary.name].filter(Boolean).join(" "),
      validation: "none",
      rect: projected?.rect ?? { x: boundary.x, y: boundary.y, width: boundary.width, height: boundary.height },
    };
  });

  return [...elements, ...flows, ...boundaries];
}

/** Rank labels before broader System context and model search text. */
export function rankSystemCanvasHits(hits: CanvasSearchHit[], query: string): CanvasSearchHit[] {
  const byLabel = fuzzyRank(query, hits, (hit) => hit.label);
  const seen = new Set(byLabel);
  return [
    ...byLabel,
    ...fuzzyRank(query, semanticSearchCandidates(hits, query), (hit) => [
      hit.label,
      SEARCH_KIND_TERMS[hit.kind],
      hit.context,
      hit.searchText,
      hit.validation === "none" ? "" : hit.validation,
    ].filter(Boolean).join(" ")).filter((hit) => !seen.has(hit)),
  ];
}

export function revealForCanvasHit(hit: CanvasSearchHit, context: CanvasRevealContext): CanvasReveal {
  const layer = hit.kind === "architectureElement" ? "elements" : hit.kind === "dataFlow" ? "flows" : "trustBoundaries";
  const resolvedGroup = hit.kind === "architectureElement"
    ? context.resolvedGroups?.groupByElementId.get(hit.ref.id)
    : undefined;
  const containingGroupId = context.containingGroupId ?? (resolvedGroup?.collapsed ? resolvedGroup.id : undefined);
  return { layer, expandGroupIds: containingGroupId ? [containingGroupId] : [] };
}

/** Frame one search target with the navigation contract's 48px screen padding. */
export const frameCanvasRect = (rect: Rect, frame: { width: number; height: number }): Viewport =>
  fitViewport(clampRectToWorld(rect), frame.width, frame.height, 48);
