/** Render a literal value within a Markdown report cell or list entry. */
export function markdownReportText(text: string): string {
  return text.replace(/[\r\n]+/g, " ")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\\`*_[\]~|]/g, "\\$&");
}
