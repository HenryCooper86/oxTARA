// Pure naming and duplicate-name helpers for CanvasSavedViewsPanel
import type { CanvasSavedView } from "../../lib/types";

export function normalizeSavedViewName(name: string): string {
  return name.trim();
}

export function commitSavedViewName(name: string, onConfirm: (normalizedName: string) => void): boolean {
  const normalizedName = normalizeSavedViewName(name);
  if (!normalizedName) return false;
  onConfirm(normalizedName);
  return true;
}

export function copyName(name: string, existing: readonly string[]): string {
  const used = new Set(existing.map((entry) => entry.toLocaleLowerCase()));
  let candidate = `${name} copy`;
  for (let index = 2; used.has(candidate.toLocaleLowerCase()); index += 1) {
    candidate = `${name} copy ${index}`;
  }
  return candidate;
}

export function duplicateSavedViewName(view: CanvasSavedView, existing: readonly CanvasSavedView[]): string {
  return copyName(view.name, existing.map(({ name }) => name));
}
