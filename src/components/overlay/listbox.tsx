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
// A second review round found three more event-handler bodies that were
// still bare closures rather than named, exported, directly-testable
// functions -- `queryChanged`, `listboxKeyEffect` and `hoverActivate`
// below. Each is a callback invoked with plain values and injectable
// callback arguments (never a DOM/event object with no return value to
// assert, which is the genuinely-unpinnable class `preventDefault`/
// `scrollIntoView` fall into -- there is nothing about "call this callback
// with this value" that requires a DOM to observe), which is exactly the
// same shape `selectItem`, `nextActiveId` and `resolveActiveId` already
// used below. Each closure that wraps one of these three now does nothing
// but call it -- the residual risk (that the JSX handler really references
// the extracted function, not a call-site wiring bug) is the same residual
// already accepted for `selectItem`/`resolveActiveId`, not a new kind of
// gap.
//
// Every piece here is generic in `T` (the option's own item type) via two
// caller-supplied functions: `idOf` (derives a stable, unique DOM id from
// the item -- CommandPalette derives it from `command.id`, GlobalSearch
// from `hit.kind`+`hit.id`) and `groupOf` (derives the category a given
// item belongs to, as a `{ key, label }` pair -- CommandPalette's `group`
// field doubles as both; GlobalSearch's `kind` is the key, and
// `SEARCH_KIND_LABELS[kind]` the label). Nothing in this file knows what a
// `Command` or a `SearchHit` actually is.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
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

/** The shared "never disabled" default for `isDisabled`, hoisted to a module
 *  constant rather than written inline as `= () => false` at each default.
 *  An inline default is a FRESH FUNCTION IDENTITY on every render, and
 *  `OverlayListbox` uses `isDisabled` as a `useMemo` dependency -- so for
 *  GlobalSearch (which never passes one) the memo was invalidated on every
 *  keystroke render and `navigable` recomputed every time. One stable
 *  identity fixes that for both defaults at once. */
export const NEVER_DISABLED = (): boolean => false;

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
  isDisabled: (item: T) => boolean = NEVER_DISABLED,
): void {
  if (isDisabled(item)) return;
  onSelect(item);
  onClose();
}

/** The input's `onChange` body: forward the new value, and reset
 *  `rawActiveId` to null so `resolveActiveId` falls back to the top result
 *  -- the way every mainstream palette/search box behaves, and without
 *  which an option the user arrowed down to before typing more stays
 *  "active" even after it re-ranks far from the top (or scrolls out of
 *  view), so Enter could select something well below what's on screen.
 *  Extracted so the reset itself is directly testable: mutation testing
 *  found that dropping the `setRawActiveId(null)` call passed the whole
 *  suite unnoticed when it lived only as an inline `onChange` body, since
 *  nothing called it with a real DOM change event to observe the effect
 *  of. */
export function queryChanged(
  value: string,
  onQueryChange: (query: string) => void,
  setRawActiveId: (id: string | null) => void,
): void {
  onQueryChange(value);
  setRawActiveId(null);
}

/** What a keydown on the input should do, as plain data rather than a
 *  side effect -- `onKeyDown` below does nothing but pattern-match this
 *  result and act on it. Enter always resolves to a `"select"` effect
 *  (never `"none"`), with `item` null when nothing is active, so the
 *  caller still knows to call `event.preventDefault()` even when there's
 *  nothing to select -- matching the original inline handler, which
 *  called `preventDefault()` unconditionally on Enter regardless of
 *  whether an item was active. Extracted so "Enter selects the active
 *  item" is a fact about this function's return value, not about whether
 *  a JSX closure happens to call `select`: mutation testing found that
 *  replacing the inline `if (active) select(active)` with a no-op passed
 *  the whole suite unnoticed, since nothing exercised the decision itself
 *  independently of the closure that acted on it. */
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

/** An option's `onMouseEnter` body: activate it, unless it's disabled --
 *  hovering a disabled option must never move `aria-activedescendant`
 *  (and therefore what Enter would select) onto it. Extracted for the same
 *  reason as `queryChanged`: mutation testing found that deleting this
 *  guard passed the whole suite unnoticed when it lived only inside the
 *  `onMouseEnter` closure, and it's now a single, shared hole affecting
 *  both overlays rather than one caller's own copy. */
export function hoverActivate(id: string, disabled: boolean, setRawActiveId: (id: string | null) => void): void {
  if (disabled) return;
  setRawActiveId(id);
}

/** The text of the always-mounted live region below.
 *
 *  Counts `items.length` -- every result on screen -- rather than only the
 *  navigable ones, because this number has to agree with whether the visible
 *  empty box is showing. `groupItems` returns no groups exactly when `items`
 *  is empty, so "0 results" and "the empty message is on screen" are the same
 *  condition; counting navigable items instead would announce "no results"
 *  over a list of visibly-rendered (but all-disabled) options. */
export function listboxStatus(resultCount: number, emptyMessage: string): string {
  if (resultCount === 0) return emptyMessage;
  return `${resultCount} result${resultCount === 1 ? "" : "s"}`;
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
 * The result-count live region is a SIBLING of `role="listbox"`, never a
 * child -- WAI-ARIA 1.2 permits only `option` (directly, or nested in
 * `group`) as a listbox's owned elements, so a `role="status"` row (or any
 * other element) nested inside it would violate that regardless of which
 * role it carries itself. With no groups, the listbox renders with zero
 * owned elements, which is itself a valid, strictly conforming empty
 * listbox -- see listbox.test.tsx's direct assertion on this.
 */
export function OverlayListbox<T>({
  items, query, onQueryChange, placeholder, listboxId, listboxLabel, emptyMessage,
  idOf, groupOf, isDisabled = NEVER_DISABLED, onSelect, onClose, renderOption, optionClassName,
}: OverlayListboxProps<T>) {
  const [rawActiveId, setRawActiveId] = useState<string | null>(null);
  const [pageRequest, setPageRequest] = useState<{ items: T[]; page: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pageSize = 200;

  const groups = useMemo(() => groupItems(items, groupOf), [items, groupOf]);
  const ordered = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const navigable = useMemo(
    () => ordered.filter((item) => !isDisabled(item)),
    [ordered, isDisabled],
  );

  const resolvedId = resolveActiveId(navigable, rawActiveId, idOf);
  const selectedIndex = Math.max(0, ordered.findIndex((item) => idOf(item) === resolvedId));
  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  const page = pageRequest?.items === items ? Math.min(pageRequest.page, pageCount - 1) : Math.floor(selectedIndex / pageSize);
  const pageStart = page * pageSize;
  const pageItems = ordered.slice(pageStart, pageStart + pageSize);
  const visibleGroups = groupItems(pageItems, groupOf);
  const activeId = resolveActiveId(pageItems.filter((item) => !isDisabled(item)), resolvedId, idOf);
  const rangeLabel = `${pageStart + 1}–${Math.min(pageStart + pageSize, ordered.length)} of ${ordered.length}`;

  useEffect(() => {
    if (!activeId || typeof document === "undefined") return;
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const select = (item: T) => selectItem(item, onSelect, onClose, isDisabled);

  const moveActive = (delta: 1 | -1) => {
    let next = nextActiveId(navigable, activeId, delta, idOf);
    if (!activeId && navigable.length) {
      // A manually selected page may contain only disabled options. Continue
      // beyond that page, rather than treating a missing selection as index 0.
      const candidate = delta === 1
        ? ordered.slice(pageStart + pageSize).find((item) => !isDisabled(item)) ?? navigable[0]
        : ordered.slice(0, pageStart).reverse().find((item) => !isDisabled(item)) ?? navigable[navigable.length - 1];
      next = idOf(candidate);
    }
    setPageRequest(null);
    if (next) setRawActiveId(next);
  };

  const showPage = (next: number) => {
    const selectedPage = Math.max(0, Math.min(next, pageCount - 1));
    const first = ordered.slice(selectedPage * pageSize, (selectedPage + 1) * pageSize).find((item) => !isDisabled(item));
    setPageRequest({ items, page: selectedPage });
    setRawActiveId(first ? idOf(first) : null);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // Esc is handled by OverlayHost's single document-level listener --
    // deliberately not touched here, and this handler never stops it from
    // bubbling there.
    const effect = listboxKeyEffect(event.key, navigable, activeId, idOf);
    if (effect.type === "none") return;
    event.preventDefault(); // ArrowDown/ArrowUp must not move the text caret; Enter must not submit anything
    if (effect.type === "move") moveActive(effect.delta);
    else if (effect.item) select(effect.item);
  };

  return (
    <div className="cmdpal">
      <div className="cmdpal-input-row">
        <IconSearch size={16} className="cmdpal-input-icon" />
        <input
          ref={inputRef}
          className="cmdpal-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeId ?? undefined}
          placeholder={placeholder}
          value={query}
          onChange={(event) => queryChanged(event.target.value, onQueryChange, setRawActiveId)}
          onKeyDown={onKeyDown}
          autoFocus
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="cmdpal-list" id={listboxId} role="listbox" aria-label={pageCount > 1 ? `${listboxLabel}, page ${page + 1} of ${pageCount}` : listboxLabel}>
        {visibleGroups.map((group) => (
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
                  onMouseEnter={() => hoverActivate(id, disabled, setRawActiveId)}
                >
                  {renderOption(item)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {pageCount > 1 && <div className="cmdpal-pagination" role="group" aria-label="Result pages">
        <button type="button" className="btn btn-subtle btn-sm" disabled={page === 0} onClick={() => showPage(page - 1)}>Previous results</button>
        <span>{rangeLabel}</span>
        <button type="button" className="btn btn-subtle btn-sm" disabled={page === pageCount - 1} onClick={() => showPage(page + 1)}>Next results</button>
      </div>}
      {/* role="status" (== aria-live="polite"): announces the result count
          changing without the message needing focus -- and, being a sibling
          of the listbox rather than a child, it doesn't smuggle a third role
          into listbox's owned-element set (see this component's docstring).

          MOUNTED UNCONDITIONALLY, with only its TEXT driven by the results.
          A live region announces changes to content that was already in the
          DOM; a region that enters the DOM in the same commit as its text is
          the case that commonly announces NOTHING at all. This used to render
          only when there were no results -- so the one message it existed to
          announce was exactly the one it could not -- while its own comment
          claimed it announced "the result count changing", which was
          impossible when it only existed at a count of zero. toast-host.tsx
          and Shell.tsx's SaveIndicator both already hold this invariant, with
          tests; this is the same rule, not a new one.

          The visible box below stays conditional so layout is unchanged, and
          carries aria-hidden so its text isn't announced a second time. */}
      <div className="sr-only" role="status" aria-atomic="true">{listboxStatus(items.length, emptyMessage)}{pageCount > 1 ? `, showing ${rangeLabel}` : ""}</div>
      {groups.length === 0 && <div className="cmdpal-empty" aria-hidden="true">{emptyMessage}</div>}
    </div>
  );
}
