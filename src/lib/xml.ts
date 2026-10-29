// oxTARA — XML text escaping shared by the OOXML writers (xlsx.ts, docx.ts).
//
// One rule for every piece of user-authored text that reaches an XML part: escape the five
// predefined entities and strip characters XML 1.0 forbids outright (most control
// characters, plus the non-characters). Rationale and threat text are typed by engineers
// into free-form fields; a single \x01 in a description would otherwise make the whole
// exported file unopenable in Excel or Word. Newlines, tabs and carriage returns are valid
// XML and are kept.

/** Characters XML 1.0 does not allow in any position. */
// eslint-disable-next-line no-control-regex -- the C0/C1 range is exactly what XML 1.0 forbids
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/** Escapes XML-special characters and strips XML-1.0-invalid code points. */
export function xmlEscape(text: string): string {
  return text
    .replace(XML_INVALID, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
