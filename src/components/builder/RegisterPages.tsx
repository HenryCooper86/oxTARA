import { useRef, useState } from "react";
import { Button } from "../ui";

const PAGE_SIZE = 100;

export function useRegisterPage(total: number, initialIndex: () => number) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const [requested, setPage] = useState(() => Math.floor(Math.max(0, initialIndex()) / PAGE_SIZE) + 1);
  const page = Math.min(requested, pageCount);
  const start = (page - 1) * PAGE_SIZE;
  const selector = useRef<HTMLSelectElement>(null);
  return { page, pageCount, start, end: Math.min(total, start + PAGE_SIZE), total, setPage, selector };
}

export function RegisterPages({ pages, label, footer }: {
  pages: ReturnType<typeof useRegisterPage>; label: "Assessment page" | "Finding page" | "Change page"; footer?: boolean;
}) {
  if (pages.pageCount <= 1) return null;
  const { page, pageCount, start, end, total, selector, setPage } = pages;
  function step(next: number) {
    setPage(next);
    selector.current?.focus();
  }
  if (footer) return <div className="register-pages" role="group" aria-label={label + " navigation"}>
    <Button variant="subtle" size="sm" disabled={page === 1} onClick={() => step(page - 1)}>Previous page</Button>
    <Button variant="subtle" size="sm" disabled={page === pageCount} onClick={() => step(page + 1)}>Next page</Button>
  </div>;
  return <div className="register-pages">
    <label>{label} <select ref={selector} className="input select" aria-label={label}
      value={page} onChange={event => setPage(Number(event.target.value))}>
      {Array.from({ length: pageCount }, (_, i) => <option key={i} value={i + 1}>{i + 1} of {pageCount}</option>)}
    </select></label>
    <span role="status">{{ "Assessment page": "Rows", "Finding page": "Findings", "Change page": "Changes" }[label]} {start + 1}–{end} of {total}</span>
  </div>;
}
