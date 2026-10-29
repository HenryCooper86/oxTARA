import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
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

export interface CanvasContextMenuProps {
  open: boolean;
  point: CanvasPosition;
  items: CanvasContextMenuItem[];
  onClose: () => void;
  label?: string;
  restoreFocusRef?: RefObject<HTMLElement | null>;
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

export function CanvasContextMenu({
  open,
  point,
  items,
  onClose,
  label = "Canvas actions",
  restoreFocusRef,
}: CanvasContextMenuProps) {
  const [menuState, setMenuState] = useState<CanvasMenuOpenState>({ open: false, activeId: null });
  const nextMenuState = transitionCanvasMenuOpenState(items, menuState, open);
  if (nextMenuState !== menuState) setMenuState(nextMenuState);
  const activeId = nextMenuState.activeId;
  const activeIndex = canvasMenuActiveIndex(items, activeId);
  const [position, setPosition] = useState(point);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef(new Map<string, HTMLButtonElement>());
  const capturedFocusRef = useRef<HTMLElement | null>(null);

  const opening = nextMenuState.open && !menuState.open;
  if (opening && typeof document !== "undefined") {
    capturedFocusRef.current = restoreFocusRef?.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }

  useEffect(() => {
    if (!open) return;
    if (activeId === null) menuRef.current?.focus();
    else itemRefs.current.get(activeId)?.focus();
  }, [activeId, activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const menu = menuRef.current;
      if (!menu) return;
      setPosition(containCanvasMenuPoint(
        point,
        { width: menu.offsetWidth, height: menu.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ));
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
    // `point` is a plain {x, y} and containCanvasMenuPoint reads only those
    // two fields; keying on the coordinates avoids re-running the measurement
    // whenever the caller recreates the point object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, point.x, point.y]);

  useEffect(() => {
    if (!open) return;
    return () => {
      // Reading the ref at cleanup time is the point: focus returns to
      // whatever element is current when the menu closes, not when it opened.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const target = restoreFocusRef?.current ?? capturedFocusRef.current;
      capturedFocusRef.current = null;
      target?.focus();
    };
  }, [open, restoreFocusRef]);

  if (!open) return null;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const effect = canvasMenuKeyEffect(items, activeId, event.key);
    if (effect.type === "none") return;
    event.preventDefault();
    event.stopPropagation();
    if (effect.type === "move") setMenuState((state) => ({ ...state, activeId: effect.id }));
    else if (effect.type === "select") {
      const item = items.find((candidate) => candidate.id === effect.id);
      if (item) selectCanvasMenuItem(item, onClose);
    }
    else onClose();
  };
  const style: CSSProperties = { left: position.x, top: position.y };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      tabIndex={activeIndex < 0 ? 0 : -1}
      className="tara-canvas-context-menu"
      style={style}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <button
          ref={(element) => {
            if (element) itemRefs.current.set(item.id, element);
            else itemRefs.current.delete(item.id);
          }}
          key={item.id}
          type="button"
          role="menuitem"
          aria-disabled={item.disabled || undefined}
          aria-label={item.disabled && item.disabledReason ? `${item.label}. ${item.disabledReason}` : undefined}
          title={item.disabled ? item.disabledReason : undefined}
          tabIndex={item.id === activeId ? 0 : -1}
          className={item.danger ? "is-danger" : undefined}
          onMouseEnter={() => setMenuState((state) => ({ ...state, activeId: item.id }))}
          onClick={() => selectCanvasMenuItem(item, onClose)}
        >
          <span className="tara-canvas-context-icon" aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span>
          {item.shortcut && <kbd>{item.shortcut}</kbd>}
        </button>
      ))}
    </div>
  );
}
