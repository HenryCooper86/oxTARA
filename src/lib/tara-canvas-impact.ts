import type { CanvasObjectRef } from "./types";

export type CanvasImpactCategory =
  | "architecture"
  | "assets"
  | "threats"
  | "attackPaths"
  | "treatment"
  | "evidence"
  | "savedViews"
  | "protectedHistory";

export type CanvasImpactConsequence =
  | "remove"
  | "unlink"
  | "prune-presentation"
  | "retain-unresolved"
  | "retain-protected";

export interface CanvasImpactItem {
  category: CanvasImpactCategory;
  ref: CanvasObjectRef | { kind: "savedView" | "baseline"; id: string };
  label: string;
  consequence: CanvasImpactConsequence;
  detail: string;
}

export interface CanvasRemovalImpact {
  roots: CanvasObjectRef[];
  items: CanvasImpactItem[];
}
