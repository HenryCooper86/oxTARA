// Browser-download glue: the fallback path every export/print command falls
// back to when Tauri's native save dialog isn't available (i.e. running in a
// plain browser tab, not the desktop shell). Lives in src/lib rather than as
// a views-local closure because it has three callers across two layers --
// src/lib/commands.ts (the command palette) and src/views/Reports.tsx and
// src/components/EvidenceLedger.tsx -- and src/lib must not import from
// src/views, so the only way for commands.ts to reuse it is for it to live
// here.
//
// downloadInBrowser is the only DOM-touching function in this module.

/** Turns a project/report name into a filesystem-safe filename stem. */
export function slugify(name: string): string {
  return name.replace(/[^a-z0-9]+/gi, "-");
}

export type DownloadKind = "markdown" | "json" | "csv";

const MIME_TYPES: Record<DownloadKind, string> = {
  markdown: "text/markdown",
  json: "application/json",
  csv: "text/csv;charset=utf-8",
};

/**
 * Triggers a browser file download via a throwaway object URL and a
 * synthetic anchor click, then revokes the URL on the next tick. `kind`
 * picks the MIME type; callers that only ever download JSON (e.g. the AI
 * evidence ledger) just pass "json".
 */
export function downloadInBrowser(filename: string, content: string, kind: DownloadKind): void {
  const url = URL.createObjectURL(new Blob([content], { type: MIME_TYPES[kind] }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
