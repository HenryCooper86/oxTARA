// listbox.tsx — the shared ARIA "editable combobox with list autocomplete"
// shell CommandPalette.tsx (⌘K) and GlobalSearch.tsx (⌘F) both render.
//
// This was two structural copies (CommandPalette.tsx and GlobalSearch.tsx)
// through GlobalSearch's first review round: groupByKind ≡ groupRanked,
// nextActiveId ≡ nextActiveId, activeHit ≡ activeCommand, plus the activeId
// fallback, the scrollIntoView effect, the whole onKeyDown, and the
// input-row/listbox JSX. The copy wasn't just duplication for its own sake
// -- it actively cost correctness: GlobalSearch's copy of the listbox JSX
// reintroduced a `role="status"` empty-state message *inside* `role="listbox"`
// that CommandPalette had already fixed (commit a35ceec, landed after
// GlobalSearch's first version), and GlobalSearch's copy of the ARIA
// structure and its `selectHit` guard had zero test coverage of their own,
// unlike the palette's (which mutation-testing had already forced open).
// Extracting the shared shell here closes all three permanently -- neither
// caller can drift from strictly-conforming listbox markup independently,
// and both share one, single-source-tested selection guard -- rather than
// fixing each caller's copy separately and leaving them free to diverge
// again the next time one of them changes.
//
// Every piece here is generic in `T` (the option's own item type) via two
// caller-supplied functions: `idOf` (derives a stable, unique DOM id from
// the item -- CommandPalette derives it from `command.id`, GlobalSearch
// from `hit.kind`+`hit.id`) and `groupOf` (derives the category a given
// item belongs to, as a `{ key, label }` pair -- CommandPalette's `group`
// field doubles as both; GlobalSearch's `kind` is the key, and
// `SEARCH_KIND_LABELS[kind]` the label). Nothing in this file knows what a
// `Command` or a `SearchHit` actually is.
import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { IconSearch } from "../icons";

export interface ListboxGroup<T> { key: string; label: string; items: T[] }

/**
 * Buckets `items` (already ranked by the caller) into groups, preserving
 * both the ranked best-first order and each item's position within its
 * group -- a group's position in the output is its best-ranked item's
 * position, so an empty query (whose ranker returns everything unchanged,
 * in traversal order) reproduces the caller's own construction/traversal
 * order exactly, and a query that matches only deep in one group still
 * surfaces that group first.
 *
 * Reuses the SAME group object for every item sharing a key -- not a new
 * group per item -- via the `byKey` map below. This is the one property
 * that was entirely untested through both callers' first versions:
 * forcing this function to never reuse a group (so three items sharing a
 * key rendered as three separate, single-item groups instead of one)
 * passed the whole suite unnoticed on both sides, since neither caller's
 * tests ever put two items of the same group/kind through it at once.
 */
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

/** Steps `activeId` by `delta` within `navigable`, wrapping around both
 *  ends. Returns null when `navigable` is empty. A direct generalization
 *  of CommandPalette.tsx's original `nextActiveId` (the wraparound
 *  arithmetic itself, `(currentIndex + delta + navigable.length) %
 *  navigable.length`, is unchanged) -- mutation testing there found that
 *  dropping the `+ navigable.length` term, which keeps the left operand
 *  non-negative before `%`, passed the whole suite unnoticed, since
 *  nothing exercised this function directly (there's no DOM under vitest
 *  to dispatch a real ArrowUp/ArrowDown against). */
export function nextActiveId<T>(navigable: T[], activeId: string | null, delta: 1 | -1, idOf: (item: T) => string): string | null {
  if (navigable.length === 0) return null;
  const currentIndex = navigable.findIndex((item) => idOf(item) === activeId);
  const nextIndex = (currentIndex + delta + navigable.length) % navigable.length;
  return idOf(navigable[nextIndex]);
}

/** The item `activeId` currently points at, or undefined. Deliberately
 *  searches only `navigable` (never a broader, unfiltered list) -- a
 *  disabled item can never be "found" here even if something upstream
 *  handed this function a stale id that happens to match one, which is
 *  what keeps Enter from ever selecting a disabled item no matter how
 *  it's reached. */
export function activeItem<T>(navigable: T[], activeId: string | null, idOf: (item: T) => string): T | undefined {
  return navigable.find((item) => idOf(item) === activeId);
}

/** The `activeId` `OverlayListbox` actually points `aria-activedescendant`
 *  at: `rawActiveId` (the last id a keystroke/arrow key/hover set) when it
 *  still names a navigable item, or the first navigable item's id as a
 *  fallback -- `rawActiveId` can go stale the moment a keystroke re-ranks
 *  or a mutation elsewhere disables the item it named, and pointing
 *  `aria-activedescendant` at an id nothing renders is worse than falling
 *  back. Extracted as its own function (previously an inline expression in
 *  both callers) so the fallback itself -- as opposed to whether a
 *  keystroke actually resets `rawActiveId` to null, which is a call-site
 *  wiring concern `onChange` below still owns and this function can't see
 *  -- is directly testable. */
export function resolveActiveId<T>(navigable: T[], rawActiveId: string | null, idOf: (item: T) => string): string | null {
  if (navigable.some((item) => idOf(item) === rawActiveId)) return rawActiveId;
  return navigable[0] ? idOf(navigable[0]) : null;
}

/** Selects `item` and closes the overlay, unless `item` is disabled -- the
 *  one guard standing between "the user pressed Enter or clicked" and
 *  actually acting on it. A direct generalization of CommandPalette.tsx's
 *  original `runIfEnabled`: mutation testing there found that deleting the
 *  disabled guard specifically (as opposed to `isDisabled` itself, which
 *  rendering tests already cover) passed the whole suite; the same mutation
 *  against GlobalSearch's own inline `selectHit` -- which had no exported,
 *  independently-testable guard at all -- was never even attempted, since
 *  there was nothing to mutate-test it against. `isDisabled` defaults to
 *  "never disabled", which is GlobalSearch's actual case: a search result
 *  has no disabled state the way a palette command does. */
export function selectItem<T>(
  item: T,
  onSelect: (item: T) => void,
  onClose: () => void,
  isDisabled: (item: T) => boolean = () => false,
): void {
  if (isDisabled(item)) return;
  onSelect(item);
  onClose();
}

export interface OverlayListboxProps<T> {
  /** Already ranked (and, for GlobalSearch, tiered) by the caller -- this
   *  component only groups and navigates, it never ranks. */
  items: T[];
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  listboxId: string;
  listboxLabel: string;
  emptyMessage: string;
  idOf: (item: T) => string;
  groupOf: (item: T) => { key: string; label: string };
  isDisabled?: (item: T) => boolean;
  onSelect: (item: T) => void;
  onClose: () => void;
  /** The option's own visible content -- CommandPalette renders one label
   *  span, GlobalSearch renders a label span plus a second context span.
   *  Everything accessibility-relevant on the option itself (role, id,
   *  aria-selected, aria-disabled, the click/hover handlers) is owned by
   *  this component, not by `renderOption`. */
  renderOption: (item: T) => ReactNode;
  optionClassName: (item: T) => string;
}

/**
 * The ARIA 1.2 "editable combobox with list autocomplete" pattern both
 * overlays use. Focus never leaves the input -- keyboard selection moves
 * `aria-activedescendant` to point at the active option's id instead of
 * moving DOM focus, which is what lets the user keep typing while
 * navigating results. That means every option needs a real, stable,
 * unique id for the input to point at (the caller's `idOf`) and the active
 * one needs both `aria-selected` and to be scrolled into view by hand --
 * nothing does that for free when focus itself never moves there.
 *
 * The empty-results message is a SIBLING of `role="listbox"`, never a
 * child -- WAI-ARIA 1.2 permits only `option` (directly, or nested in
 * `group`) as a listbox's owned elements, so a `role="status"` row (or any
 * other element) nested inside it would violate that regardless of which
 * role it carries itself. With no groups, the listbox renders with zero
 * owned elements, which is itself a valid, strictly conforming empty
 * listbox -- see listbox.test.tsx's direct assertion on this.
 */
export function OverlayListbox<T>({
  items, query, onQueryChange, placeholder, listboxId, listboxLabel, emptyMessage,
  idOf, groupOf, isDisabled = () => false, onSelect, onClose, renderOption, optionClassName,
}: OverlayListboxProps<T>) {
  const [rawActiveId, setRawActiveId] = useState<string | null>(null);

  const groups = useMemo(() => groupItems(items, groupOf), [items, groupOf]);
  const navigable = useMemo(
    () => groups.flatMap((group) => group.items).filter((item) => !isDisabled(item)),
    [groups, isDisabled],
  );

  const activeId = resolveActiveId(navigable, rawActiveId, idOf);

  useEffect(() => {
    if (!activeId || typeof document === "undefined") return;
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const select = (item: T) => selectItem(item, onSelect, onClose, isDisabled);

  const moveActive = (delta: 1 | -1) => {
    const next = nextActiveId(navigable, activeId, delta, idOf);
    if (next) setRawActiveId(next);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // Esc is handled by OverlayHost's single document-level listener --
    // deliberately not touched here, and this handler never stops it from
    // bubbling there.
    if (event.key === "ArrowDown") {
      event.preventDefault(); // must not also move the text caret
      moveActive(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const active = activeItem(navigable, activeId, idOf);
      if (active) select(active);
    }
  };

  return (
    <div className="cmdpal">
      <div className="cmdpal-input-row">
        <IconSearch size={16} className="cmdpal-input-icon" />
        <input
          className="cmdpal-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeId ?? undefined}
          placeholder={placeholder}
          value={query}
          onChange={(event) => {
            // Reset to the top result on every keystroke, the way every
            // mainstream palette/search box does -- without this, an
            // option the user arrowed down to before typing more stays
            // "active" even after it re-ranks far from the top (or scrolls
            // out of view), so Enter can select something well below
            // what's on screen.
            onQueryChange(event.target.value);
            setRawActiveId(null);
          }}
          onKeyDown={onKeyDown}
          autoFocus
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="cmdpal-list" id={listboxId} role="listbox" aria-label={listboxLabel}>
        {groups.map((group) => (
          // role="group" + aria-label: WAI-ARIA 1.2 requires listbox's
          // owned elements to be option, or group-containing-option -- a
          // roleless div here breaks that, and means the category name is
          // announced as loose text rather than as these options' group
          // name.
          <div className="cmdpal-group" role="group" aria-label={group.label} key={group.key}>
            {/* aria-hidden: the group's accessible name now comes from
                aria-label above; this stays as the sighted-user visual
                label only, so it isn't announced a second time as loose
                text. */}
            <div className="cmdpal-group-label" aria-hidden="true">{group.label}</div>
            {group.items.map((item) => {
              const disabled = isDisabled(item);
              const id = idOf(item);
              const active = id === activeId;
              return (
                <div
                  key={id}
                  id={id}
                  role="option"
                  aria-selected={active}
                  aria-disabled={disabled}
                  className={`${optionClassName(item)}${active ? " active" : ""}${disabled ? " disabled" : ""}`}
                  onClick={() => select(item)}
                  onMouseEnter={() => { if (!disabled) setRawActiveId(id); }}
                >
                  {renderOption(item)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {/* role="status": a live region, so assistive tech announces the
          result count changing without the message needing focus -- and,
          being a sibling of the listbox rather than a child, it doesn't
          need to smuggle a third role into listbox's owned-element set
          (see this component's own docstring). */}
      {groups.length === 0 && <div className="cmdpal-empty" role="status">{emptyMessage}</div>}
    </div>
  );
}
