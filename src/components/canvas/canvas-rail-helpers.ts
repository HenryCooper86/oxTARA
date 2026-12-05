// Layer-row definitions for CanvasRail
import type { CanvasLayerVisibility } from "../../lib/types";

export const CANVAS_LAYER_ROWS: readonly { key: keyof CanvasLayerVisibility; label: string }[] = [
  { key: "elements", label: "Elements" },
  { key: "flows", label: "Data flows" },
  { key: "trustBoundaries", label: "Trust boundaries" },
  { key: "analystGroups", label: "Analyst groups" },
  { key: "labels", label: "Labels" },
  { key: "warnings", label: "Warnings" },
];
