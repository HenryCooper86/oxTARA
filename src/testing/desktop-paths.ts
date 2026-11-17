import { join } from "@tauri-apps/api/path";

export async function desktopExportPaths(dataDir: string) {
  // Rust canonical paths use verbatim syntax on Windows. Joining on the
  // native side preserves the separators required by that filesystem API.
  const [json, docx] = await Promise.all([
    join(dataDir, "export.json"),
    join(dataDir, "report.docx"),
  ]);
  return { json, docx };
}
