import React, { useMemo, useState } from "react";

const label = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, letter => letter.toUpperCase());
/** Lazy, paged evidence reader. Untrusted record content is always text. */
export function RecordReader({ value, name }: { value: unknown; name: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const complex = value !== null && typeof value === "object";
  const entries = useMemo(() => complex ? Object.entries(value) : [], [value, complex]);
  if (!complex) return <div className="record-value"><b>{label(name)}</b><span>{value === null || value === undefined || value === "" ? "Not recorded" : typeof value === "boolean" ? value ? "Yes" : "No" : String(value)}</span></div>;
  const title = !Array.isArray(value) && "title" in value && typeof value.title === "string" ? value.title : !Array.isArray(value) && "name" in value && typeof value.name === "string" ? value.name : "";
  return <details className="record-reader" onToggle={event => setOpen(event.currentTarget.open)}><summary>{label(name)}{title ? `: ${title}` : ""} ({entries.length})</summary>{open && <>
    {entries.length ? entries.slice(page * 20, page * 20 + 20).map(([key, entry]) => <RecordReader key={key} value={entry} name={Array.isArray(value) ? `Record ${Number(key) + 1}` : key} />) : <p>No records.</p>}
    {entries.length > 20 && <div className="pager"><button disabled={page === 0} onClick={() => setPage(page - 1)} aria-label={`Previous records: ${name}`}>Previous records</button><span>{page * 20 + 1}–{Math.min(page * 20 + 20, entries.length)} of {entries.length}</span><button disabled={(page + 1) * 20 >= entries.length} onClick={() => setPage(page + 1)} aria-label={`Next records: ${name}`}>Next records</button></div>}
  </>}</details>;
}
