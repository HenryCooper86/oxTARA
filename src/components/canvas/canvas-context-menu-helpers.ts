// Pure keyboard, selection, and viewport-containment helpers for CanvasContextMenu
import type { ReactNode } from "react";
import type { CanvasPosition } from "../../lib/types";

export interface CanvasContextMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  disabledReason?: string;
  danger?: boolean;
  shortcut?: string;
  onSelect: () => void | boolean;
}

export type CanvasMenuKeyEffect =
  | { type: "none" }
  | { type: "move"; id: string | null }
  | { type: "select"; id: string }
  | { type: "close" };

export interface CanvasMenuOpenState {
  open: boolean;
  activeId: string | null;
}

export function transitionCanvasMenuOpenState(
  items: CanvasContextMenuItem[],
  previous: CanvasMenuOpenState,
  open: boolean,
): CanvasMenuOpenState {
  const firstEnabledId = items.find((item) => !item.disabled)?.id ?? null;
  if (open !== previous.open) {
    return { open, activeId: open ? firstEnabledId : previous.activeId };
  }
  const activeExists = previous.activeId !== null && items.some((item) => item.id === previous.activeId);
  if (open && !activeExists && previous.activeId !== firstEnabledId) {
    return { open, activeId: firstEnabledId };
  }
  return previous;
}

export function canvasMenuActiveIndex(items: CanvasContextMenuItem[], activeId: string | null): number {
  if (activeId === null) return -1;
  return items.findIndex((item) => item.id === activeId);
}

export function nextCanvasMenuIndex(
  items: CanvasContextMenuItem[],
  current: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
): number {
  if (items.length === 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return items.length - 1;
  const currentPosition = current >= 0 && current < items.length ? current : -1;
  if (currentPosition === -1) return key === "ArrowUp" ? items.length - 1 : 0;
  const delta = key === "ArrowDown" ? 1 : -1;
  return (currentPosition + delta + items.length) % items.length;
}

export function canvasMenuKeyEffect(
  items: CanvasContextMenuItem[],
  activeId: string | null,
  key: string,
): CanvasMenuKeyEffect {
  if (key === "Escape") return { type: "close" };
  if (key === "Enter" || key === " ") {
    const current = canvasMenuActiveIndex(items, activeId);
    return current >= 0 && !items[current].disabled
      ? { type: "select", id: items[current].id }
      : { type: "none" };
  }
  if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
    const next = nextCanvasMenuIndex(items, canvasMenuActiveIndex(items, activeId), key);
    return { type: "move", id: next >= 0 ? items[next].id : null };
  }
  return { type: "none" };
}

export function selectCanvasMenuItem(item: CanvasContextMenuItem, onClose: () => void): void {
  if (item.disabled) return;
  if (item.onSelect() !== false) onClose();
}

export function isCanvasContextMenuTrigger(event: Pick<KeyboardEvent, "key" | "shiftKey">): boolean {
  return event.key === "F10" && event.shiftKey;
}

export function containCanvasMenuPoint(
  point: CanvasPosition,
  menu: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8,
): CanvasPosition {
  return {
    x: Math.max(margin, Math.min(point.x, viewport.width - menu.width - margin)),
    y: Math.max(margin, Math.min(point.y, viewport.height - menu.height - margin)),
  };
}
