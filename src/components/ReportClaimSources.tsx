import { useState } from "react";
import { markdownReportText } from "../lib/markdown-report-text";
import { parseRecordRefQuery, recordRef, recordRefMatches } from "../lib/record-refs";
import type { Project, ReportSourceRef } from "../lib/types";

const previewLimit = 12;

export interface SourceListPosition {
  query: string;
  expanded: boolean;
}

export function ReportClaimSources({ project, sources, initialPosition, onOpen, searchLabel = "Find a cited record" }: {
  project: Project;
  sources: ReportSourceRef[];
  initialPosition?: SourceListPosition;
  searchLabel?: string;
  onOpen: (source: ReportSourceRef, position: SourceListPosition) => void;
}) {
  const [query, setQuery] = useState(initialPosition?.query ?? "");
  const [expanded, setExpanded] = useState(initialPosition?.expanded ?? false);
  const needle = (sources.length > previewLimit ? query : "").trim().toLocaleLowerCase();
  const refQuery = parseRecordRefQuery(needle);
  const matching = needle ? sources.filter(source => {
    const ref = recordRef(project, source.id);
    return (ref && refQuery && recordRefMatches(ref, refQuery))
      || [source.label, source.id, ref, markdownReportText(source.id)].some(value => value?.toLocaleLowerCase().includes(needle));
  }) : sources;

  const remaining = matching.length - previewLimit;

  function sourceButton(source: ReportSourceRef) {
    const ref = recordRef(project, source.id) ?? source.id;
    const prefix = [ref + " · ", `[${ref}] `].find(value => source.label.startsWith(value));
    const label = prefix ? source.label.slice(prefix.length) : source.label;
    return <button key={`${source.kind}:${source.id}`} type="button" data-source-id={source.id} data-source-kind={source.kind} onClick={() => onOpen(source, { query, expanded })}>
      <code>{ref}</code><span>{label}</span>
    </button>;
  }

  return <div className="report-source-list">
    <span>Evidence references</span>
    {sources.length > previewLimit && <input type="search" className="input" aria-label={searchLabel}
      placeholder="Find by reference or name" value={query} onChange={event => { setQuery(event.target.value); setExpanded(false); }} />}
    {matching.slice(0, previewLimit).map(sourceButton)}
    {remaining > 0 && <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>{expanded ? "Hide" : "Show"} {remaining} more reference{remaining === 1 ? "" : "s"}</summary>
      {expanded && matching.slice(previewLimit).map(sourceButton)}
    </details>}
    {!matching.length && <small>{sources.length ? "No cited records match this search." : "No entity reference is available for this claim."}</small>}
  </div>;
}
