// Shared focus-trap mechanics for Modal and OverlayHost
import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_BASES = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
];
export const FOCUSABLE_EXCLUSIONS = ':not([hidden]):not([aria-disabled="true"])';
export const FOCUSABLE_SELECTOR = FOCUSABLE_BASES.map((base) => base + FOCUSABLE_EXCLUSIONS).join(", ");

/** Whether an element actually occupies space on screen. The `getClientRects`
 *  fallback matters for `position: fixed` and inline elements, whose
 *  offsetWidth/offsetHeight can both read 0 while they are perfectly
 *  visible. */
export function isVisible(element: HTMLElement): boolean {
  return element.offsetWidth > 0 || element.offsetHeight > 0 || element.getClientRects().length > 0;
}

export function firstFocusable(container: HTMLElement): HTMLElement | null {
  return focusableElements(container)[0] ?? null;
}

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

export type FocusTrapToken = object;
const activeTraps: FocusTrapToken[] = [];

export function pushFocusTrap(token: FocusTrapToken): void {
  activeTraps.push(token);
}

export function popFocusTrap(token: FocusTrapToken): void {
  const index = activeTraps.lastIndexOf(token);
  if (index !== -1) activeTraps.splice(index, 1);
}

export function isTopFocusTrap(token: FocusTrapToken): boolean {
  return activeTraps.length > 0 && activeTraps[activeTraps.length - 1] === token;
}

export function resetFocusTraps(): void {
  activeTraps.length = 0;
}

export function useFocusTrap(containerRef: RefObject<HTMLElement | null>, active: boolean): void {
  const initialFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!active) {
      initialFocus.current = null;
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    const current = document.activeElement;
    if (current instanceof HTMLElement && container.contains(current)) {
      initialFocus.current = current;
      return;
    }
    const previous = initialFocus.current;
    const target = previous && container.contains(previous) && isVisible(previous)
      ? previous : firstFocusable(container) ?? container;
    target.focus();
  }, [active, containerRef]);

  useEffect(() => {
    if (!active) return;
    pushFocusTrap(containerRef);
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      if (!isTopFocusTrap(containerRef)) return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = focusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeElement = document.activeElement;
      const inside = container.contains(activeElement) && activeElement !== container;
      if (event.shiftKey) {
        if (!inside || activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      popFocusTrap(containerRef);
    };
  }, [active, containerRef]);
}
