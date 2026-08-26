import { clampScale, IDENTITY, type Viewport } from "./canvas-viewport";
import type { CanvasObjectKind, CanvasObjectRef, CanvasVisualGroup, TaraCanvasLens } from "./types";

export type { CanvasObjectKind, CanvasObjectRef, TaraCanvasLens } from "./types";

export type CanvasRailTab = "add" | "outline" | "layers" | "savedViews";

export interface CanvasProjectionNode {
  key: string;
  ref: CanvasObjectRef;
  label: string;
  secondaryLabel: string;
  position?: { x: number; y: number };
}

export interface CanvasProjectionEdge {
  key: string;
  ref: CanvasObjectRef;
  label: string;
  secondaryLabel: string;
  sourceKey: string;
  targetKey: string;
}

export interface CanvasProjectionGroup {
  key: string;
  ref: CanvasObjectRef;
  label: string;
  rect: { x: number; y: number; width: number; height: number };
}

export interface CanvasProjectionIssue {
  key: string;
  summary: string;
  refs: CanvasObjectRef[];
}

export interface CanvasProjection {
  lens: TaraCanvasLens;
  nodes: CanvasProjectionNode[];
  edges: CanvasProjectionEdge[];
  groups: CanvasProjectionGroup[];
  issues: CanvasProjectionIssue[];
}

export interface CanvasWorkspacePreferences {
  lens: TaraCanvasLens;
  railTab: CanvasRailTab;
  railOpen: boolean;
  inspectorOpen: boolean;
  viewport: Viewport;
}

export const TARA_CANVAS_LENSES = [
  { id: "system", label: "System" },
  { id: "assetsHarm", label: "Assets & Harm" },
  { id: "threats", label: "Threats" },
  { id: "attackPaths", label: "Attack Paths" },
  { id: "riskTreatment", label: "Risk Treatment" },
] as const satisfies readonly { id: TaraCanvasLens; label: string }[];

export const DEFAULT_CANVAS_PREFERENCES: CanvasWorkspacePreferences = {
  lens: "system",
  railTab: "add",
  railOpen: true,
  inspectorOpen: true,
  viewport: IDENTITY,
};

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const LENSES = new Set<TaraCanvasLens>(TARA_CANVAS_LENSES.map(({ id }) => id));
const RAIL_TABS = new Set<CanvasRailTab>(["add", "outline", "layers", "savedViews"]);

function defaultPreferences(): CanvasWorkspacePreferences {
  return { ...DEFAULT_CANVAS_PREFERENCES, viewport: { ...DEFAULT_CANVAS_PREFERENCES.viewport } };
}

export function canvasObjectKey(ref: CanvasObjectRef): string {
  return `${ref.kind}:${ref.id}`;
}

/** Expand presentation-group selections before constructing a core position-lock command. */
export function expandCanvasLockKeys(keys: readonly string[], groups: readonly CanvasVisualGroup[]): string[] {
  const groupsById = new Map(groups.filter((group) => group.lens === "system").map((group) => [group.id, group]));
  const expanded = keys.flatMap((key) => key.startsWith("group:")
    ? (groupsById.get(key.slice("group:".length))?.memberKeys ?? [])
    : [key]);
  return [...new Set(expanded.filter((key) => key.startsWith("architectureElement:") || key.startsWith("trustBoundary:")))].sort();
}

export function canvasPreferenceKey(projectId: string): string {
  return `oxtara.tara-canvas.${projectId}`;
}

export function parseCanvasPreferences(raw: string | null): CanvasWorkspacePreferences {
  if (!raw) return defaultPreferences();
  try {
    const value = JSON.parse(raw) as Partial<CanvasWorkspacePreferences>;
    const viewport = value.viewport;
    if (
      !LENSES.has(value.lens as TaraCanvasLens)
      || !RAIL_TABS.has(value.railTab as CanvasRailTab)
      || typeof value.railOpen !== "boolean"
      || typeof value.inspectorOpen !== "boolean"
      || !viewport
      || !Number.isFinite(viewport.x)
      || !Number.isFinite(viewport.y)
      || !Number.isFinite(viewport.k)
      || clampScale(viewport.k) !== viewport.k
    ) return defaultPreferences();
    return {
      lens: value.lens as TaraCanvasLens,
      railTab: value.railTab as CanvasRailTab,
      railOpen: value.railOpen,
      inspectorOpen: value.inspectorOpen,
      viewport: { x: viewport.x, y: viewport.y, k: viewport.k },
    };
  } catch {
    return defaultPreferences();
  }
}

export function loadCanvasPreferences(storage: StorageLike, projectId: string): CanvasWorkspacePreferences {
  try {
    return parseCanvasPreferences(storage.getItem(canvasPreferenceKey(projectId)));
  } catch {
    return defaultPreferences();
  }
}

export function saveCanvasPreferences(
  storage: StorageLike,
  projectId: string,
  value: CanvasWorkspacePreferences,
): void {
  try {
    storage.setItem(canvasPreferenceKey(projectId), JSON.stringify({
      lens: value.lens,
      railTab: value.railTab,
      railOpen: value.railOpen,
      inspectorOpen: value.inspectorOpen,
      viewport: {
        x: value.viewport.x,
        y: value.viewport.y,
        k: value.viewport.k,
      },
    }));
  } catch {
    // Hardened WebViews can block storage. In-memory workspace state remains usable.
  }
}

export function canvasFocusKeyEffect(
  key: string,
  metaKey: boolean,
  ctrlKey: boolean,
  altKey: boolean,
): "exit" | "none" {
  return key === "Escape" && !metaKey && !ctrlKey && !altKey ? "exit" : "none";
}
