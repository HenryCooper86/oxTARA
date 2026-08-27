import type { OverlayLens, OverlayMode } from "./canvas-overlays";
import type { Viewport } from "./canvas-viewport";
import type { CanvasCommandSelection } from "./tara-canvas-commands";
import type { CanvasLayerVisibility, TaraCanvasLens } from "./types";

export interface CanvasPresentationState {
  lens: TaraCanvasLens;
  viewport: Viewport;
  layers: CanvasLayerVisibility;
  overlay: OverlayMode;
  overlayLens: OverlayLens;
  collapsedGroupIds: string[];
  selection: CanvasCommandSelection;
}

export interface CanvasNavigationHistory {
  push(state: CanvasPresentationState): void;
  back(current: CanvasPresentationState): CanvasPresentationState | undefined;
  forward(current: CanvasPresentationState): CanvasPresentationState | undefined;
  canBack(): boolean;
  canForward(): boolean;
  clear(): void;
  size(): number;
}

export type CanvasPresentationNavigationSource = "search" | "fit" | "saved-view" | "back" | "forward";

export interface CanvasPresentationNavigationController {
  recordStart(snapshot?: CanvasPresentationState): void;
  navigate(
    next: CanvasPresentationState,
    source: Exclude<CanvasPresentationNavigationSource, "back" | "forward">,
    previous?: CanvasPresentationState,
  ): void;
  back(): boolean;
  forward(): boolean;
  canBack(): boolean;
  canForward(): boolean;
  syncProject(projectId: string | null): boolean;
}

export interface CanvasPresentationNavigationPorts {
  current(): CanvasPresentationState;
  apply(next: CanvasPresentationState, source: CanvasPresentationNavigationSource): void;
  changed?(): void;
}

const DEFAULT_LIMIT = 50;

function clonePresentation(state: CanvasPresentationState): CanvasPresentationState {
  const clone = structuredClone(state);
  clone.collapsedGroupIds = [...clone.collapsedGroupIds].sort();
  return clone;
}

function canonicalPresentation(state: CanvasPresentationState): string {
  return JSON.stringify(clonePresentation(state));
}

function boundedPush(stack: CanvasPresentationState[], state: CanvasPresentationState, limit: number): void {
  stack.push(state);
  if (stack.length > limit) stack.splice(0, stack.length - limit);
}

export function createCanvasNavigationHistory(limit = DEFAULT_LIMIT): CanvasNavigationHistory {
  const boundedLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : DEFAULT_LIMIT;
  const backStack: CanvasPresentationState[] = [];
  const forwardStack: CanvasPresentationState[] = [];

  return {
    push(state) {
      const snapshot = clonePresentation(state);
      forwardStack.length = 0;
      const previous = backStack[backStack.length - 1];
      if (previous && canonicalPresentation(previous) === canonicalPresentation(snapshot)) return;
      boundedPush(backStack, snapshot, boundedLimit);
    },
    back(current) {
      const previous = backStack.pop();
      if (!previous) return undefined;
      boundedPush(forwardStack, clonePresentation(current), boundedLimit);
      return clonePresentation(previous);
    },
    forward(current) {
      const next = forwardStack.pop();
      if (!next) return undefined;
      boundedPush(backStack, clonePresentation(current), boundedLimit);
      return clonePresentation(next);
    },
    canBack: () => backStack.length > 0,
    canForward: () => forwardStack.length > 0,
    clear() {
      backStack.length = 0;
      forwardStack.length = 0;
    },
    size: () => backStack.length + forwardStack.length,
  };
}

/**
 * Stateful route controller shared by the rendered Architecture route and its
 * behavioral harness. Presentation state stays parent-owned; only navigation
 * stacks and project ownership live here.
 */
export function createCanvasPresentationNavigationController(
  history: CanvasNavigationHistory,
  ports: CanvasPresentationNavigationPorts,
  initialProjectId: string | null = null,
): CanvasPresentationNavigationController {
  let projectId = initialProjectId;
  const changed = () => ports.changed?.();
  return {
    recordStart(snapshot = ports.current()) {
      history.push(snapshot);
      changed();
    },
    navigate(next, source, previous = ports.current()) {
      history.push(previous);
      ports.apply(structuredClone(next), source);
      changed();
    },
    back() {
      const previous = history.back(ports.current());
      if (!previous) return false;
      ports.apply(previous, "back");
      changed();
      return true;
    },
    forward() {
      const next = history.forward(ports.current());
      if (!next) return false;
      ports.apply(next, "forward");
      changed();
      return true;
    },
    canBack: () => history.canBack(),
    canForward: () => history.canForward(),
    syncProject(nextProjectId) {
      if (projectId === nextProjectId) return false;
      projectId = nextProjectId;
      history.clear();
      changed();
      return true;
    },
  };
}
