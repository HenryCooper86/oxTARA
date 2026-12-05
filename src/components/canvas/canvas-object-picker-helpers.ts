// Pure target filtering, selection, and DOM-id helpers for CanvasObjectPicker
import type { CanvasObjectRef } from "../../lib/types";

export interface CanvasObjectTarget {
  ref: CanvasObjectRef;
  label: string;
  kindLabel: string;
  description?: string;
}

export function filterCanvasObjectTargets(targets: CanvasObjectTarget[], query: string): CanvasObjectTarget[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return targets;
  return targets.filter((target) => (
    `${target.label} ${target.kindLabel} ${target.ref.id}`.toLocaleLowerCase().includes(normalized)
  ));
}

export function selectCanvasObjectTarget(
  target: CanvasObjectTarget,
  onSelect: (ref: CanvasObjectRef) => void,
): void {
  onSelect(target.ref);
}

export function canvasObjectTargetId(target: CanvasObjectTarget): string {
  const path = [...(target.ref.parentIds ?? []), target.ref.id]
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `canvas-target-${target.ref.kind}:${path}`;
}
