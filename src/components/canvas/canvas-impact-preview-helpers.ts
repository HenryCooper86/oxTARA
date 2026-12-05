// Pure grouping and confirmation helpers for CanvasImpactPreview
import type { CanvasCommandPlan } from "../../lib/tara-canvas-commands";
import type { CanvasImpactCategory, CanvasImpactItem } from "../../lib/tara-canvas-impact";

export type ConfirmationPlan = Extract<CanvasCommandPlan, { status: "confirmation" }>;

export interface CanvasImpactGroup {
  category: CanvasImpactCategory;
  items: CanvasImpactItem[];
}

export function groupCanvasImpactItems(items: CanvasImpactItem[]): CanvasImpactGroup[] {
  const groups: CanvasImpactGroup[] = [];
  const byCategory = new Map<CanvasImpactCategory, CanvasImpactGroup>();
  for (const item of items) {
    let group = byCategory.get(item.category);
    if (!group) {
      group = { category: item.category, items: [] };
      byCategory.set(item.category, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export function confirmCanvasImpact(
  plan: ConfirmationPlan,
  onConfirm: (impactKey: string) => void,
): void {
  onConfirm(plan.impactKey);
}
