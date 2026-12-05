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
import {
  groupItems,
  hoverActivate,
  listboxKeyEffect,
  listboxStatus,
  NEVER_DISABLED,
  nextActiveId,
  queryChanged,
  resolveActiveId,
  selectItem,
} from "./listbox-helpers";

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
