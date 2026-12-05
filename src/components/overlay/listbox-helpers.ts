// Pure grouping, keyboard navigation, and selection helpers for OverlayListbox

export interface ListboxGroup<T> { key: string; label: string; items: T[] }

export function groupItems<T>(items: T[], groupOf: (item: T) => { key: string; label: string }): ListboxGroup<T>[] {
  const groups: ListboxGroup<T>[] = [];
  const byKey = new Map<string, ListboxGroup<T>>();
  for (const item of items) {
    const { key, label } = groupOf(item);
    let group = byKey.get(key);
    if (!group) {
      group = { key, label, items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export function nextActiveId<T>(navigable: T[], activeId: string | null, delta: 1 | -1, idOf: (item: T) => string): string | null {
  if (navigable.length === 0) return null;
  const currentIndex = navigable.findIndex((item) => idOf(item) === activeId);
  const nextIndex = (currentIndex + delta + navigable.length) % navigable.length;
  return idOf(navigable[nextIndex]);
}

export function activeItem<T>(navigable: T[], activeId: string | null, idOf: (item: T) => string): T | undefined {
  return navigable.find((item) => idOf(item) === activeId);
}

export function resolveActiveId<T>(navigable: T[], rawActiveId: string | null, idOf: (item: T) => string): string | null {
  if (navigable.some((item) => idOf(item) === rawActiveId)) return rawActiveId;
  return navigable[0] ? idOf(navigable[0]) : null;
}

export const NEVER_DISABLED = (): boolean => false;

export function selectItem<T>(
  item: T,
  onSelect: (item: T) => void,
  onClose: () => void,
  isDisabled: (item: T) => boolean = NEVER_DISABLED,
): void {
  if (isDisabled(item)) return;
  onSelect(item);
  onClose();
}

export function queryChanged(
  value: string,
  onQueryChange: (query: string) => void,
  setRawActiveId: (id: string | null) => void,
): void {
  onQueryChange(value);
  setRawActiveId(null);
}

export type ListboxKeyEffect<T> =
  | { type: "move"; delta: 1 | -1 }
  | { type: "select"; item: T | null }
  | { type: "none" };

export function listboxKeyEffect<T>(
  key: string,
  navigable: T[],
  activeId: string | null,
  idOf: (item: T) => string,
): ListboxKeyEffect<T> {
  if (key === "ArrowDown") return { type: "move", delta: 1 };
  if (key === "ArrowUp") return { type: "move", delta: -1 };
  if (key === "Enter") return { type: "select", item: activeItem(navigable, activeId, idOf) ?? null };
  return { type: "none" };
}

export function hoverActivate(id: string, disabled: boolean, setRawActiveId: (id: string | null) => void): void {
  if (disabled) return;
  setRawActiveId(id);
}

export function listboxStatus(resultCount: number, emptyMessage: string): string {
  if (resultCount === 0) return emptyMessage;
  return `${resultCount} result${resultCount === 1 ? "" : "s"}`;
}
