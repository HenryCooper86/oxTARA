import { useLayoutEffect, useRef, useState, type KeyboardEvent, type FocusEvent } from "react";

export const tabButtonId = (panelId: string, tabId: string) => `${panelId}-tab-${tabId}`;
export const tabPanelProps = (panelId: string, active: string) => ({
  id: panelId, role: "tabpanel" as const, "aria-labelledby": tabButtonId(panelId, active), tabIndex: 0,
});

/** Manual activation keeps arrow navigation responsive even for expensive panels.
 * Native button Enter/Space activation supplies the click; arrows only move focus. */
export function useTabNavigation(active: string, available: readonly string[], orientation: "horizontal" | "vertical" = "horizontal") {
  const ref = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLButtonElement | null>(null);
  const [focused, setFocused] = useState(active);
  const previousActive = useRef(active);
  const availableKey = JSON.stringify(available);
  const selected = available.includes(active) ? active : available[0];
  const current = available.includes(focused) ? focused : selected;
  useLayoutEffect(() => {
    const ids: string[] = JSON.parse(availableKey);
    const selectionChanged = previousActive.current !== active;
    previousActive.current = active;
    const selected = ids.includes(active) ? active : ids[0];
    const focusedId = lastFocused.current?.dataset.tabKey;
    const next = !selectionChanged && focusedId && ids.includes(focusedId) ? focusedId : selected;
    setFocused(current => !selectionChanged && ids.includes(current) ? current : selected ?? "");
    const list = ref.current;
    // A programmatic view change may update selection. Repair focus only if this
    // group's tabs already own it; never steal focus from an editor or dialog.
    const lostDisabledFocus = lastFocused.current && (lastFocused.current.disabled || !list?.contains(lastFocused.current)) && document.activeElement === document.body;
    if (list && ((document.activeElement?.getAttribute("role") === "tab" && document.activeElement.closest('[role="tablist"]') === list) || lostDisabledFocus)) {
      const target = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(button => button.dataset.tabKey === next && !button.disabled && button.closest('[role="tablist"]') === list);
      target?.focus();
    }
  }, [active, availableKey]);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const list = event.currentTarget;
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]')).filter(button => !button.disabled && button.getAttribute("aria-disabled") !== "true" && button.closest('[role="tablist"]') === list);
    const index = buttons.findIndex(button => button === event.target);
    if (index < 0) return;
    const previous = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";
    const next = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
    let target: HTMLButtonElement | undefined;
    if (event.key === previous) target = buttons[(index + buttons.length - 1) % buttons.length];
    if (event.key === next) target = buttons[(index + 1) % buttons.length];
    if (event.key === "Home") target = buttons[0];
    if (event.key === "End") target = buttons[buttons.length - 1];
    if (!target) return;
    event.preventDefault(); event.stopPropagation();
    setFocused(target.dataset.tabKey ?? ""); target.focus();
  }
  function onBlur(event: FocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (!(next instanceof HTMLElement) || next.getAttribute("role") !== "tab" || next.closest('[role="tablist"]') !== event.currentTarget) {
      // Chrome blurs a button immediately when React disables it. Retain ownership
      // only for that transition so the next layout effect can restore a live tab.
      if (!(next === null && event.target instanceof HTMLButtonElement && event.target.disabled)) lastFocused.current = null;
      setFocused(selected ?? "");
    }
  }
  return {
    listProps: { ref, onKeyDown, onBlur, "aria-orientation": orientation },
    buttonProps: (id: string) => ({ "data-tab-key": id, tabIndex: current === id ? 0 : -1, onFocus: (event: FocusEvent<HTMLButtonElement>) => { lastFocused.current = event.currentTarget; setFocused(id); } }),
  };
}
