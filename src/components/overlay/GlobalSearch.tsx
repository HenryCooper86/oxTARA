// GlobalSearch -- the ⌘F body OverlayHost mounts when `overlay === "search"`.
// Deliberately takes `project` and `onSelect` as plain props rather than
// calling `useApp()` itself, for the same reason CommandPalette.tsx takes
// `commands`: it keeps this presentational, so search.test.ts can render it
// with `renderToStaticMarkup` against a plain `Project` fixture, no context
// provider required.
//
// Renders via `OverlayListbox` (listbox.tsx) -- the ARIA combobox/listbox
// shell, keyboard navigation and selection guard are shared with
// CommandPalette.tsx there now. This file keeps only what's genuinely
// search-specific: `optionId`'s kind-namespaced format, and the
// query -> ranked-hits pipeline (`collectSearchHits` + `rankSearchHits`,
// see search.ts).
import { useMemo, useState } from "react";
import { collectSearchHits, rankSearchHits, SEARCH_KIND_LABELS, type SearchHit } from "../../lib/search";
import type { Project } from "../../lib/types";
import { OverlayListbox } from "./listbox";

// Namespaced by kind, not just the record's own id: ids are not guaranteed
// unique across different kinds, so without the kind prefix two hits of
// different kinds could in principle collide.
export const optionId = (hit: SearchHit) => `global-search-option-${hit.kind}-${hit.id}`;

export function GlobalSearch({ project, onSelect, onClose }: {
  project: Project;
  onSelect: (hit: SearchHit) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  // Memoized on `project` alone: a keystroke re-ranks (`rankSearchHits`,
  // cheap -- two passes over an already-flat array) without re-walking the
  // whole project tree (`collectSearchHits`), which only needs to run
  // again when the project itself changes.
  const hits = useMemo(() => collectSearchHits(project), [project]);
  const ranked = useMemo(() => rankSearchHits(hits, query), [hits, query]);

  return (
    <OverlayListbox
      items={ranked}
      query={query}
      onQueryChange={setQuery}
      placeholder="Search by name, context, reference, or record ID…"
      listboxId="global-search-listbox"
      listboxLabel="Search results"
      emptyMessage="No matching results"
      idOf={optionId}
      groupOf={(hit) => ({ key: hit.kind, label: SEARCH_KIND_LABELS[hit.kind] })}
      onSelect={onSelect}
      onClose={onClose}
      optionClassName={() => "gsearch-option"}
      renderOption={(hit) => (
        <>
          <span className="gsearch-option-label">{hit.ref && <code className="record-ref">{hit.ref}</code>}{hit.ref ? " " : ""}{hit.label}</span>
          <span className="gsearch-option-context">
            {(hit.kind === "goal" || hit.kind === "claim" || hit.kind === "safetyGoal" || hit.id === query.trim()) && <><code>{hit.id}</code> · </>}
            {hit.context}
          </span>
        </>
      )}
    />
  );
}
