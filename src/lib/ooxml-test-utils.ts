// oxTARA — test-only helper shared by the OOXML writer test files: reads a stored-method
// ZIP back into name → text parts so tests can assert on real part content without any
// dependency. Never imported from production code.
import { crc32 } from "./zip";

const decoder = new TextDecoder();

export function readZipParts(archive: Uint8Array): Map<string, string> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const parts = new Map<string, string>();
  let offset = 0;
  while (offset + 4 <= archive.length && view.getUint32(offset, true) === 0x04034b50) {
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const size = view.getUint32(offset + 18, true);
    const storedCrc = view.getUint32(offset + 14, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const data = archive.subarray(dataStart, dataStart + size);
    if (crc32(data) !== storedCrc) throw new Error(`crc mismatch in part at offset ${offset}`);
    parts.set(decoder.decode(archive.subarray(nameStart, nameStart + nameLength)), decoder.decode(data));
    offset = dataStart + size;
  }
  if (parts.size === 0) throw new Error("no local file headers found");
  return parts;
}

/** Reads one `<c>` cell out of a worksheet XML: text, number or style index. */
export function sheetCell(sheetXml: string, ref: string): { text?: string; number?: number; style?: number } {
  const cell = new RegExp(`<c r="${ref}"(?: s="(\\d+)")?(?: t="([a-zA-Z]+)")?[^>]*>(.*?)</c>`, "s").exec(sheetXml);
  if (!cell) throw new Error(`cell ${ref} not found`);
  const [, style, type, inner] = cell;
  if (type === "inlineStr") {
    const text = /<t[^>]*>([\s\S]*?)<\/t>/.exec(inner)?.[1] ?? "";
    return { text: text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&"), style: style ? Number(style) : undefined };
  }
  const value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
  return { number: value === undefined ? undefined : Number(value), style: style ? Number(style) : undefined };
}

/** Extracts a worksheet's header row (row 1) as unescaped strings. */
export function sheetHeaders(sheetXml: string): string[] {
  const row = /<row r="1">([\s\S]*?)<\/row>/.exec(sheetXml)?.[1] ?? "";
  return [...row.matchAll(/<c r="[A-Z]+1"[^>]*><is><t[^>]*>([\s\S]*?)<\/t><\/is><\/c>/g)].map((match) => match[1]);
}
