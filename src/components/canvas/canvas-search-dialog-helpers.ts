// Labels and option helpers for CanvasSearchDialog
import { canvasObjectKey } from "../../lib/tara-canvas";
import type { CanvasSearchHit, CanvasSearchKind } from "../../lib/tara-canvas-search";

export const SEARCH_KIND_LABELS: Record<CanvasSearchKind, string> = {
  architectureElement: "Architecture elements",
  dataFlow: "Data flows",
  trustBoundary: "Trust boundaries",
};

export function canvasSearchOptionId(hit: CanvasSearchHit): string {
  return `canvas-search-${canvasObjectKey(hit.ref)}`;
}

export function selectCanvasSearchHit(hit: CanvasSearchHit, onSelect: (hit: CanvasSearchHit) => void): void {
  onSelect(hit);
}
