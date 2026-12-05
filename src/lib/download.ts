// Browser-download glue: the fallback path every export/print command falls
// back to when Tauri's native save dialog isn't available (i.e. running in a
// plain browser tab, not the desktop shell). Lives in src/lib rather than as a
// views-local closure because src/lib/file-exchange.ts is its only caller
// now -- src/lib must not import from src/views, so the only way for
// file-exchange.ts's saveTextFile to reuse it is for it to live here. (slugify
// below is imported more widely -- commands.ts, Reports.tsx,
// EvidenceLedger.tsx, project-file.ts -- but that's a separate, DOM-free
// helper; downloadInBrowser itself is only ever reached through
// file-exchange.ts.)
//
// downloadInBrowser and downloadBytesInBrowser are the only DOM-touching
// functions in this module.

/** Turns a project/report name into a filesystem-safe filename stem. */
export function slugify(name: string): string {
  return name.replace(/[^a-z0-9]+/gi, "-");
}

export type DownloadKind = "markdown" | "json" | "csv" | "docx" | "xlsx" | "svg" | "png" | "reqif";

const MIME_TYPES: Record<DownloadKind, string> = {
  markdown: "text/markdown",
  json: "application/json",
  csv: "text/csv;charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  svg: "image/svg+xml;charset=utf-8",
  png: "image/png",
  reqif: "application/xml;charset=utf-8",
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

/** The binary counterpart of `downloadInBrowser` for the OOXML exports (.docx, .xlsx). */
export function downloadBytesInBrowser(filename: string, bytes: Uint8Array, kind: DownloadKind): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: MIME_TYPES[kind] }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
