import type { ElementKind, Project } from "./types";
import {
  canvasObjectKey,
  type CanvasObjectRef,
  type CanvasProjection,
  type CanvasProjectionEdge,
  type CanvasProjectionIssue,
} from "./tara-canvas";
import { systemCanvasArchitecture } from "./tara-canvas-workspace";

const ELEMENT_KIND_LABELS: Record<ElementKind, string> = {
  process: "Process / ECU",
  dataStore: "Data store",
  externalInteractor: "External interactor",
  trustBoundary: "Trust boundary",
};

/** The System canvas's one canonical label for an architecture element kind. */
export function systemElementKindLabel(kind: ElementKind): string {
  return ELEMENT_KIND_LABELS[kind];
}

export function projectSystemLens(project: Project): CanvasProjection {
  const architecture = systemCanvasArchitecture(project);
  const elementIds = new Set(architecture.elements.map(({ id }) => id));
  const issues: CanvasProjectionIssue[] = [];

  const nodes = architecture.elements.map((element) => {
    const ref = { kind: "architectureElement", id: element.id } satisfies CanvasObjectRef;
    return {
      key: canvasObjectKey(ref),
      ref,
      label: element.name,
      secondaryLabel: systemElementKindLabel(element.kind),
      ...(element.position ? { position: { ...element.position } } : {}),
    };
  });

  const edges: CanvasProjectionEdge[] = [];
  for (const flow of architecture.flows) {
    const ref = { kind: "dataFlow", id: flow.id } satisfies CanvasObjectRef;
    if (!elementIds.has(flow.sourceId) || !elementIds.has(flow.targetId)) {
      issues.push({
        key: `projection:dataFlow:${flow.id}:missing-endpoint`,
        summary: `${flow.name || "Data flow"} has a missing endpoint.`,
        refs: [ref],
      });
      continue;
    }
    edges.push({
      key: canvasObjectKey(ref),
      ref,
      label: flow.name || "Data flow",
      secondaryLabel: flow.protocol,
      sourceKey: canvasObjectKey({ kind: "architectureElement", id: flow.sourceId }),
      targetKey: canvasObjectKey({ kind: "architectureElement", id: flow.targetId }),
    });
  }

  const groups = (architecture.boundaries ?? []).map((boundary) => {
    const ref = { kind: "trustBoundary", id: boundary.id } satisfies CanvasObjectRef;
    return {
      key: canvasObjectKey(ref),
      ref,
      label: boundary.name,
      rect: { x: boundary.x, y: boundary.y, width: boundary.width, height: boundary.height },
    };
  });

  return { lens: "system", nodes, edges, groups, issues };
}
