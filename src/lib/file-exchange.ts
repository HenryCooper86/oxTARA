// oxTARA — file dialogs. The one module that knows whether a text file is written
// through Tauri's native save dialog or a browser download, and read through the native
// open dialog or a hidden <input type="file">. Everything else passes filename + content.
import { downloadBytesInBrowser, downloadInBrowser, type DownloadKind } from "./download";
import { isTauri } from "./store";

/** Writes `content`; false only when the user cancelled the native dialog. */
export async function saveTextFile(filename: string, content: string, kind: DownloadKind, filterName: string): Promise<boolean> {
  if (isTauri()) {
    const [{ save }, { invoke }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/api/core")]);
    const extension = filename.split(".").pop() ?? kind;
    const path = await save({ defaultPath: filename, filters: [{ name: filterName, extensions: [extension] }] });
    if (!path) return false;
    await invoke("write_text_file", { path, content });
    return true;
  }
  downloadInBrowser(filename, content, kind);
  return true;
}

/** The binary counterpart of `saveTextFile` for the OOXML exports (.docx, .xlsx). */
export async function saveBinaryFile(filename: string, bytes: Uint8Array, kind: DownloadKind, filterName: string): Promise<boolean> {
  if (isTauri()) {
    const [{ save }, { invoke }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/api/core")]);
    const extension = filename.split(".").pop() ?? kind;
    const path = await save({ defaultPath: filename, filters: [{ name: filterName, extensions: [extension] }] });
    if (!path) return false;
    await invoke("write_binary_file", { path, data: Array.from(bytes) });
    return true;
  }
  downloadBytesInBrowser(filename, bytes, kind);
  return true;
}

/** Lets the user pick one binary file (.xlsx imports); null when cancelled. */
export async function pickBinaryFile(filterName: string, extensions: string[]): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (isTauri()) {
    const [{ open }, { invoke }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/api/core")]);
    const selected = await open({ multiple: false, directory: false, filters: [{ name: filterName, extensions }] });
    const path = Array.isArray(selected) ? selected[0] : selected;
    if (!path) return null;
    const data = await invoke<number[]>("read_binary_file", { path });
    return { name: path.split(/[\\/]/).pop() ?? path, bytes: Uint8Array.from(data) };
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = extensions.map((extension) => `.${extension}`).join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Lets the user pick one text file; null when cancelled. */
export async function pickTextFile(filterName: string, extensions: string[], maxBytes?: number): Promise<{ name: string; text: string } | null> {
  if (isTauri()) {
    const [{ open }, { invoke }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/api/core")]);
    const selected = await open({ multiple: false, directory: false, filters: [{ name: filterName, extensions }] });
    const path = Array.isArray(selected) ? selected[0] : selected;
    if (!path) return null;
    const text = await invoke<string>("read_text_file", { path, ...(maxBytes === undefined ? {} : { maxBytes }) });
    return { name: path.split(/[\\/]/).pop() ?? path, text };
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = extensions.map((extension) => `.${extension}`).join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      try {
        if (file && maxBytes !== undefined && file.size > maxBytes) throw new Error(`File exceeds ${maxBytes / 1024} KiB`);
        resolve(file ? { name: file.name, text: await file.text() } : null);
      } catch (error) { reject(error); }
    };
    // Modern browsers fire `cancel` on a file input when the picker is dismissed with
    // nothing chosen, so the promise now settles either way instead of hanging forever.
    input.oncancel = () => resolve(null);
    input.click();
  });
}
