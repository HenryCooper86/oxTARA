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
      const previous = backStack[backStack.length - 1];
      if (previous && canonicalPresentation(previous) === canonicalPresentation(snapshot)) return;
      boundedPush(backStack, snapshot, boundedLimit);
      forwardStack.length = 0;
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
