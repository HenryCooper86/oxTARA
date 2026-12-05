import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import taraCanvasCss from "../../styles/tara-canvas.css?raw";
import { CanvasContextMenu } from "./CanvasContextMenu";
import {
  canvasMenuActiveIndex,
  canvasMenuKeyEffect,
  containCanvasMenuPoint,
  isCanvasContextMenuTrigger,
  nextCanvasMenuIndex,
  selectCanvasMenuItem,
  transitionCanvasMenuOpenState,
  type CanvasContextMenuItem,
} from "./canvas-context-menu-helpers";

function items(): CanvasContextMenuItem[] {
  return [
    { id: "edit", label: "Edit", onSelect: () => {} },
    { id: "connect", label: "Connect to…", disabled: true, onSelect: () => {} },
    { id: "remove", label: "Remove", danger: true, onSelect: () => {} },
  ];
}

describe("CanvasContextMenu", () => {
  it("uses menu semantics and makes only the first enabled item initially tabbable", () => {
    const markup = renderToStaticMarkup(
      <CanvasContextMenu open point={{ x: 30, y: 40 }} label="Gateway actions" items={items()} onClose={() => {}} />,
    );
    expect(markup).toContain('role="menu"');
    expect(markup).toContain('aria-label="Gateway actions"');
    expect(markup).toMatch(/role="menuitem"[^>]*tabindex="0"[^>]*>.*Edit/);
    expect(markup).toMatch(/role="menuitem"[^>]*aria-disabled="true"[^>]*tabindex="-1"/);
    expect(markup).not.toMatch(/role="menuitem"[^>]*disabled=""/);
  });

  it("lets arrow navigation reach disabled items and wraps at both ends", () => {
    const menuItems = items();
    expect(nextCanvasMenuIndex(menuItems, 0, "ArrowDown")).toBe(1);
    expect(nextCanvasMenuIndex(menuItems, 1, "ArrowDown")).toBe(2);
    expect(nextCanvasMenuIndex(menuItems, 2, "ArrowDown")).toBe(0);
    expect(nextCanvasMenuIndex(menuItems, 0, "ArrowUp")).toBe(2);
  });

  it("jumps Home and End to the first and last enabled items", () => {
    const menuItems = items();
    expect(nextCanvasMenuIndex(menuItems, 2, "Home")).toBe(0);
    expect(nextCanvasMenuIndex(menuItems, 0, "End")).toBe(2);
  });

  it("returns no active index when every menu item is disabled", () => {
    const disabled = [
      { id: "a", label: "A", disabled: true, onSelect: () => {} },
      { id: "b", label: "B", disabled: true, onSelect: () => {} },
    ];
    expect(transitionCanvasMenuOpenState(disabled, { open: false, activeId: null }, true)).toEqual({ open: true, activeId: null });
    expect(nextCanvasMenuIndex(disabled, -1, "ArrowDown")).toBe(0);
  });

  it("makes the menu surface focusable when every action is disabled so Escape still reaches it", () => {
    const markup = renderToStaticMarkup(
      <CanvasContextMenu
        open
        point={{ x: 30, y: 40 }}
        items={[{ id: "blocked", label: "Blocked", disabled: true, onSelect: () => {} }]}
        onClose={() => {}}
      />,
    );
    expect(markup).toMatch(/role="menu"[^>]*tabindex="0"/);
  });

  it("gives the all-disabled menu surface a visible token-based keyboard focus indicator", () => {
    const focusRule = taraCanvasCss.match(/\.tara-canvas-context-menu:focus-visible\s*\{([^}]*)\}/)?.[1];
    expect(focusRule).toBeDefined();
    expect(focusRule).toContain("outline: 2px solid var(--border-focus)");
    expect(focusRule).toContain("box-shadow: var(--elev-1)");
  });

  it("resets a reopened menu to its first enabled item in one open-state transition", () => {
    const reopened = transitionCanvasMenuOpenState(items(), { open: false, activeId: "remove" }, true);
    expect(reopened).toEqual({ open: true, activeId: "edit" });
  });

  it("keeps active identity and derives its new focus index when enabled actions reorder", () => {
    const reordered = [items()[2], items()[0], items()[1]];
    const next = transitionCanvasMenuOpenState(reordered, { open: true, activeId: "remove" }, true);
    const activeIndex = canvasMenuActiveIndex(reordered, next.activeId);
    expect(next).toEqual({ open: true, activeId: "remove" });
    expect(activeIndex).toBe(0);
  });

  it("falls back to the first enabled ID when the active action is removed", () => {
    const withoutRemove = items().slice(0, 2);
    const next = transitionCanvasMenuOpenState(withoutRemove, { open: true, activeId: "remove" }, true);
    expect(next).toEqual({ open: true, activeId: "edit" });
  });

  it("keeps stable active identity when that menuitem becomes disabled", () => {
    const disabledRemove = items().map((item) => item.id === "remove" ? { ...item, disabled: true } : item);
    const next = transitionCanvasMenuOpenState(disabledRemove, { open: true, activeId: "remove" }, true);
    expect(next).toEqual({ open: true, activeId: "remove" });
  });

  it("starts an all-disabled menu on its surface but preserves a disabled identity reached by keyboard", () => {
    const disabled = items().map((item) => ({ ...item, disabled: true }));
    const next = transitionCanvasMenuOpenState(disabled, { open: true, activeId: "remove" }, true);
    expect(next).toEqual({ open: true, activeId: "remove" });
    expect(canvasMenuActiveIndex(disabled, next.activeId)).toBe(2);
  });

  it("keeps an aria-hidden icon column in iconless rows so the label uses the normal label track", () => {
    const markup = renderToStaticMarkup(
      <CanvasContextMenu open point={{ x: 30, y: 40 }} items={[{ id: "edit", label: "Edit", onSelect: () => {} }]} onClose={() => {}} />,
    );
    expect(markup).toMatch(/role="menuitem"[^>]*><span class="tara-canvas-context-icon" aria-hidden="true"><\/span><span>Edit<\/span>/);
  });

  it("maps Enter and Space to selection and Escape to close", () => {
    const menuItems = items();
    expect(canvasMenuKeyEffect(menuItems, "edit", "Enter")).toEqual({ type: "select", id: "edit" });
    expect(canvasMenuKeyEffect(menuItems, "remove", " ")).toEqual({ type: "select", id: "remove" });
    expect(canvasMenuKeyEffect(menuItems, "edit", "Escape")).toEqual({ type: "close" });
    expect(canvasMenuKeyEffect(menuItems, "connect", "Enter")).toEqual({ type: "none" });
  });

  it("resolves Enter and Space by stable active ID after actions reorder", () => {
    const reordered = [items()[2], items()[0], items()[1]];
    expect(canvasMenuKeyEffect(reordered, "remove", "Enter")).toEqual({ type: "select", id: "remove" });
    expect(canvasMenuKeyEffect(reordered, "edit", " ")).toEqual({ type: "select", id: "edit" });
  });

  it("does not select or close for a disabled menu item", () => {
    let selected = false;
    let closed = false;
    selectCanvasMenuItem({ id: "blocked", label: "Blocked", disabled: true, onSelect: () => { selected = true; } }, () => { closed = true; });
    expect(selected).toBe(false);
    expect(closed).toBe(false);
  });

  it("names the reason a context action is disabled", () => {
    const markup = renderToStaticMarkup(
      <CanvasContextMenu
        open
        point={{ x: 30, y: 40 }}
        items={[{ id: "lock", label: "Lock position", disabled: true, disabledReason: "Data flows cannot be position locked.", onSelect: () => {} }]}
        onClose={() => {}}
      />,
    );
    expect(markup).toContain('aria-label="Lock position. Data flows cannot be position locked."');
    expect(markup).toContain('title="Data flows cannot be position locked."');
  });

  it("selects an enabled action once and then closes", () => {
    const calls: string[] = [];
    selectCanvasMenuItem({ id: "copy", label: "Copy", onSelect: () => { calls.push("select"); } }, () => { calls.push("close"); });
    expect(calls).toEqual(["select", "close"]);
  });

  it("keeps the menu open when an action reports a rejected outcome", () => {
    const calls: string[] = [];
    selectCanvasMenuItem({ id: "lock", label: "Lock", onSelect: () => { calls.push("select"); return false; } }, () => { calls.push("close"); });
    expect(calls).toEqual(["select"]);
  });

  it("recognizes Shift+F10 as the keyboard peer of a context request", () => {
    expect(isCanvasContextMenuTrigger({ key: "F10", shiftKey: true })).toBe(true);
    expect(isCanvasContextMenuTrigger({ key: "F10", shiftKey: false })).toBe(false);
    expect(isCanvasContextMenuTrigger({ key: "F9", shiftKey: true })).toBe(false);
  });

  it("moves an edge request inward so the measured menu remains inside the viewport", () => {
    expect(containCanvasMenuPoint(
      { x: 790, y: 590 },
      { width: 220, height: 180 },
      { width: 800, height: 600 },
    )).toEqual({ x: 572, y: 412 });
    expect(containCanvasMenuPoint(
      { x: -20, y: -10 },
      { width: 220, height: 180 },
      { width: 800, height: 600 },
    )).toEqual({ x: 8, y: 8 });
  });
});
