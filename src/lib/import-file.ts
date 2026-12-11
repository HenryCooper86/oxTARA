// Reads a BOM or advisory document from a local file into the import textarea.
// Only JSON is offered: the importers (CycloneDX JSON, SPDX JSON, OSV, generic advisory) parse JSON
// and nothing else, so offering .xml would only produce a parse error after the user picked it.
import { pickTextFile } from "./file-exchange";

export const IMPORT_FILE_EXTENSIONS = ["json"];
/** Mirrors the importers' own 5 MB document limit so an oversized file is refused before it fills the textarea. */
export const IMPORT_FILE_MAX_BYTES = 5 * 1024 * 1024;

type Picker = typeof pickTextFile;

/** The document text and file name, or null when the user cancelled. Rejects with a readable message on failure. */
export async function loadImportDocument(pick: Picker = pickTextFile): Promise<{ name: string; text: string } | null> {
  // Pass the failure on as its own message (e.g. "File exceeds 5120 KiB") rather than a generic one.
  const picked = await pick("JSON document", IMPORT_FILE_EXTENSIONS, IMPORT_FILE_MAX_BYTES);
  if (!picked) return null;
  if (!/\.json$/i.test(picked.name)) throw new Error(`${picked.name} is not a .json file. Choose a CycloneDX, SPDX, OSV or generic advisory JSON export.`);
  if (!picked.text.trim()) throw new Error(`${picked.name} is empty.`);
  return picked;
}
