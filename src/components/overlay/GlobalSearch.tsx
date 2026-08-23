// GlobalSearch -- the ⌘F body OverlayHost mounts when `overlay === "search"`.
// Deliberately takes `project` and `onSelect` as plain props rather than
// calling `useApp()` itself, for the same reason CommandPalette.tsx takes
// `commands`: it keeps this presentational, so a future test can render it
// with `renderToStaticMarkup` against a plain `Project` fixture, no context
// provider required (see CommandPalette.tsx's header comment and
// store.test.ts's -- there is no DOM under vitest's "node" environment to
// mount a real React tree against).
//
// Same ARIA 1.2 "editable combobox with list autocomplete" pattern as the
// palette, same reasons: focus never leaves the input, `aria-activedescendant`
// tracks the active option instead, every option needs a real stable id
// derived from the record's own id, and the active one needs both
// `aria-selected` and to be scrolled into view by hand.
import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { searchProject, SEARCH_KIND_LABELS, type SearchHit, type SearchKind } from "../../lib/search";
import type { Project } from "../../lib/types";
import { IconSearch } from "../icons";

const LISTBOX_ID = "global-search-listbox";
// Namespaced by kind, not just the record's own id: a mitigation's id is
// itself derived from its parent threat's id (see search.ts), so without
// the kind prefix a threat and one of its own mitigations could collide.
export const optionId = (hit: SearchHit) => `global-search-option-${hit.kind}-${hit.id}`;

export interface Group { kind: SearchKind; label: string; hits: SearchHit[] }

/** Buckets `hits` (already ranked by `searchProject`) by `kind`, preserving
 *  both the ranked best-first order and each hit's position within its
 *  kind. A kind's position in the output is its best-ranked hit's position
 *  -- so an empty query (searchProject/fuzzyRank returns everything,
 *  unchanged, in spec §4.3's traversal order) reproduces that canonical
 *  kind order exactly, and a query that matches only deep in one kind still
 *  surfaces that kind first. Mirrors CommandPalette.tsx's `groupRanked`. */
function groupByKind(hits: SearchHit[]): Group[] {
  const groups: Group[] = [];
  const byKind = new Map<SearchKind, Group>();
  for (const hit of hits) {
    let group = byKind.get(hit.kind);
    if (!group) {
      group = { kind: hit.kind, label: SEARCH_KIND_LABELS[hit.kind], hits: [] };
      byKind.set(hit.kind, group);
      groups.push(group);
    }
    group.hits.push(hit);
  }
  return groups;
}

/** The search panel's full query -> visible-groups pipeline, in one place
 *  so it can be pinned by a direct test: rank `project`'s hits by `query`
 *  via `searchProject`, then bucket the survivors by kind via
 *  `groupByKind`. A query that matches nothing in a kind must make that
 *  kind (and its options) disappear from the result entirely -- see
 *  CommandPalette.tsx's `rankedGroups`, whose own equivalent composition
 *  mutation-testing once found silently ignoring the query. */
export function rankedGroups(query: string, project: Project): Group[] {
  return groupByKind(searchProject(project, query));
}

/** Steps `activeId` by `delta` within `navigable`, wrapping around both
 *  ends. Returns null when `navigable` is empty. Pulled out of the
 *  `moveActive` closure for the same reason as CommandPalette.tsx's
 *  `nextActiveId`: the wraparound arithmetic is directly testable, and
 *  there is no DOM under vitest to dispatch a real ArrowUp/ArrowDown
 *  against. Every search hit is always navigable (search has no "disabled
 *  result" concept the way the palette has disabled commands), so unlike
 *  the palette's version this takes the full ranked hit list directly. */
export function nextActiveId(navigable: SearchHit[], activeId: string | null, delta: 1 | -1): string | null {
  if (navigable.length === 0) return null;
  const currentIndex = navigable.findIndex((hit) => optionId(hit) === activeId);
  const nextIndex = (currentIndex + delta + navigable.length) % navigable.length;
  return optionId(navigable[nextIndex]);
}

/** The hit `activeId` currently points at, or undefined. */
export function activeHit(navigable: SearchHit[], activeId: string | null): SearchHit | undefined {
  return navigable.find((hit) => optionId(hit) === activeId);
}

export function GlobalSearch({ project, onSelect, onClose }: {
  project: Project;
  onSelect: (hit: SearchHit) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [rawActiveId, setRawActiveId] = useState<string | null>(null);

  const groups = useMemo(() => rankedGroups(query, project), [query, project]);
  const navigable = useMemo(() => groups.flatMap((group) => group.hits), [groups]);

  // Same fallback as CommandPalette.tsx's `activeId`: the option
  // `rawActiveId` points at may have scrolled out of the re-ranked list (a
  // keystroke changed `query`), so fall back to the first navigable option
  // rather than pointing `aria-activedescendant` at an id that no longer
  // exists.
  const activeId = navigable.some((hit) => optionId(hit) === rawActiveId)
    ? rawActiveId
    : (navigable[0] ? optionId(navigable[0]) : null);

  useEffect(() => {
    if (!activeId || typeof document === "undefined") return;
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const selectHit = (hit: SearchHit) => {
    onSelect(hit);
    onClose();
  };

  const moveActive = (delta: 1 | -1) => {
    const next = nextActiveId(navigable, activeId, delta);
    if (next) setRawActiveId(next);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // Esc is handled by OverlayHost's single document-level listener --
    // deliberately not touched here, same as CommandPalette.tsx.
    if (event.key === "ArrowDown") {
      event.preventDefault(); // must not also move the text caret
      moveActive(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const active = activeHit(navigable, activeId);
      if (active) selectHit(active);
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
          aria-controls={LISTBOX_ID}
          aria-autocomplete="list"
          aria-activedescendant={activeId ?? undefined}
          placeholder="Search items, assets, threats, mitigations…"
          value={query}
          onChange={(event) => {
            // Reset to the top result on every keystroke -- see
            // CommandPalette.tsx's identical `onChange` comment for why:
            // without this, an option the user arrowed down to before
            // typing more stays "active" even after it re-ranks far from
            // the top (or scrolls out of view), so Enter can navigate to a
            // result well below what's on screen.
            setQuery(event.target.value);
            setRawActiveId(null);
          }}
          onKeyDown={onKeyDown}
          autoFocus
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="cmdpal-list" id={LISTBOX_ID} role="listbox" aria-label="Search results">
        {/* role="status", not a bare div -- same WAI-ARIA 1.2 reasoning as
            CommandPalette.tsx's empty state: listbox only owns option
            (directly, or nested in group). */}
        {groups.length === 0 && <div className="cmdpal-empty" role="status">No matching results</div>}
        {groups.map((group) => (
          // role="group" + aria-label, aria-hidden visual label -- see
          // CommandPalette.tsx's identical pair of comments; a roleless div
          // here breaks listbox's owned-elements requirement the same way.
          <div className="cmdpal-group" role="group" aria-label={group.label} key={group.kind}>
            <div className="cmdpal-group-label" aria-hidden="true">{group.label}</div>
            {group.hits.map((hit) => {
              const id = optionId(hit);
              return (
                <div
                  key={id}
                  id={id}
                  role="option"
                  aria-selected={id === activeId}
                  className={`gsearch-option${id === activeId ? " active" : ""}`}
                  onClick={() => selectHit(hit)}
                  onMouseEnter={() => setRawActiveId(id)}
                >
                  <span className="gsearch-option-label">{hit.label}</span>
                  <span className="gsearch-option-context">{hit.context}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

