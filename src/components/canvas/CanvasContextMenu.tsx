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
  danger?: boolean;
  shortcut?: string;
  onSelect: () => void;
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
  | { type: "move"; index: number }
  | { type: "select"; index: number }
  | { type: "close" };

export interface CanvasMenuOpenState {
  open: boolean;
  activeIndex: number;
}

function enabledIndexes(items: CanvasContextMenuItem[]): number[] {
  return items.flatMap((item, index) => item.disabled ? [] : [index]);
}

export function transitionCanvasMenuOpenState(
  items: CanvasContextMenuItem[],
  previous: CanvasMenuOpenState,
  open: boolean,
): CanvasMenuOpenState {
  const firstEnabled = enabledIndexes(items)[0] ?? -1;
  if (open !== previous.open) {
    return { open, activeIndex: open ? firstEnabled : previous.activeIndex };
  }
  const activeItem = items[previous.activeIndex];
  if (open && (!activeItem || activeItem.disabled) && previous.activeIndex !== firstEnabled) {
    return { open, activeIndex: firstEnabled };
  }
  return previous;
}

export function nextCanvasMenuIndex(
  items: CanvasContextMenuItem[],
  current: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
): number {
  const enabled = enabledIndexes(items);
  if (enabled.length === 0) return -1;
  if (key === "Home") return enabled[0];
  if (key === "End") return enabled[enabled.length - 1];
  const currentPosition = enabled.indexOf(current);
  if (currentPosition === -1) return key === "ArrowUp" ? enabled[enabled.length - 1] : enabled[0];
  const delta = key === "ArrowDown" ? 1 : -1;
  return enabled[(currentPosition + delta + enabled.length) % enabled.length];
}

export function canvasMenuKeyEffect(
  items: CanvasContextMenuItem[],
  current: number,
  key: string,
): CanvasMenuKeyEffect {
  if (key === "Escape") return { type: "close" };
  if (key === "Enter" || key === " ") {
    return current >= 0 && !!items[current] && !items[current].disabled
      ? { type: "select", index: current }
      : { type: "none" };
  }
  if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
    return { type: "move", index: nextCanvasMenuIndex(items, current, key) };
  }
  return { type: "none" };
}

export function selectCanvasMenuItem(item: CanvasContextMenuItem, onClose: () => void): void {
  if (item.disabled) return;
  item.onSelect();
  onClose();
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
  const firstEnabled = enabledIndexes(items)[0] ?? -1;
  const [menuState, setMenuState] = useState<CanvasMenuOpenState>({ open: false, activeIndex: firstEnabled });
  const nextMenuState = transitionCanvasMenuOpenState(items, menuState, open);
  if (nextMenuState !== menuState) setMenuState(nextMenuState);
  const activeIndex = nextMenuState.activeIndex;
  const [position, setPosition] = useState(point);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const capturedFocusRef = useRef<HTMLElement | null>(null);

  const opening = nextMenuState.open && !menuState.open;
  if (opening && typeof document !== "undefined") {
    capturedFocusRef.current = restoreFocusRef?.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }

  useEffect(() => {
    if (!open) return;
    if (activeIndex < 0) menuRef.current?.focus();
    else itemRefs.current[activeIndex]?.focus();
  }, [activeIndex, open]);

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
  }, [open, point.x, point.y]);

  useEffect(() => {
    if (!open) return;
    return () => {
      const target = restoreFocusRef?.current ?? capturedFocusRef.current;
      capturedFocusRef.current = null;
      target?.focus();
    };
  }, [open, restoreFocusRef]);

  if (!open) return null;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const effect = canvasMenuKeyEffect(items, activeIndex, event.key);
    if (effect.type === "none") return;
    event.preventDefault();
    event.stopPropagation();
    if (effect.type === "move") setMenuState((state) => ({ ...state, activeIndex: effect.index }));
    else if (effect.type === "select") selectCanvasMenuItem(items[effect.index], onClose);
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
      {items.map((item, index) => (
        <button
          ref={(element) => { itemRefs.current[index] = element; }}
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          aria-disabled={item.disabled || undefined}
          tabIndex={index === activeIndex && !item.disabled ? 0 : -1}
          className={item.danger ? "is-danger" : undefined}
          onMouseEnter={() => { if (!item.disabled) setMenuState((state) => ({ ...state, activeIndex: index })); }}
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
