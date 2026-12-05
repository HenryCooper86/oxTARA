// oxTARA — file dialogs. The one module that knows whether a text or binary file is written
// through Tauri's dialog-paired native Rust commands or a browser download, and read through
// the native open dialog or a hidden <input type="file">. Everything else passes filename + content.
//
// In desktop builds, dialog selection and bounded file I/O run together inside Rust
// (`dialog_save_*` / `dialog_pick_*`) so production builds never expose arbitrary-path
// read/write commands to the WebView.
import { downloadBytesInBrowser, downloadInBrowser, type DownloadKind } from "./download";
import { isTauri } from "./store-context";

/** Writes `content`; false only when the user cancelled the native dialog. */
export async function saveTextFile(filename: string, content: string, kind: DownloadKind, filterName: string): Promise<boolean> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const extension = filename.split(".").pop() ?? kind;
    return invoke<boolean>("dialog_save_text_file", {
      defaultName: filename,
      filterName,
      extensions: [extension],
      content,
    });
  }
  downloadInBrowser(filename, content, kind);
  return true;
}

/** The binary counterpart of `saveTextFile` for OOXML / image exports (.docx, .xlsx, .png). */
export async function saveBinaryFile(filename: string, bytes: Uint8Array, kind: DownloadKind, filterName: string): Promise<boolean> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const extension = filename.split(".").pop() ?? kind;
    return invoke<boolean>("dialog_save_binary_file", {
      defaultName: filename,
      filterName,
      extensions: [extension],
      data: Array.from(bytes),
    });
  }
  downloadBytesInBrowser(filename, bytes, kind);
  return true;
}

/** Settle the selection first so read errors reach the caller's error handler. */
function pickBrowserFile(extensions: string[]): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = extensions.map((extension) => `.${extension}`).join(",");
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Lets the user pick one binary file (.xlsx imports); null when cancelled. */
export async function pickBinaryFile(filterName: string, extensions: string[], maxBytes?: number): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const picked = await invoke<{ name: string; data: number[] } | null>("dialog_pick_binary_file", {
      filterName,
      extensions,
      ...(maxBytes === undefined ? {} : { maxBytes }),
    });
    return picked ? { name: picked.name, bytes: Uint8Array.from(picked.data) } : null;
  }
  const file = await pickBrowserFile(extensions);
  if (!file) return null;
  if (maxBytes !== undefined && file.size > maxBytes) throw new Error(`File exceeds ${maxBytes / 1024} KiB`);
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

/** Lets the user pick one text file; null when cancelled. */
export async function pickTextFile(filterName: string, extensions: string[], maxBytes?: number): Promise<{ name: string; text: string } | null> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<{ name: string; text: string } | null>("dialog_pick_text_file", {
      filterName,
      extensions,
      ...(maxBytes === undefined ? {} : { maxBytes }),
    });
  }
  const file = await pickBrowserFile(extensions);
  if (!file) return null;
  if (maxBytes !== undefined && file.size > maxBytes) throw new Error(`File exceeds ${maxBytes / 1024} KiB`);
  return { name: file.name, text: await file.text() };
}
