import { useLayoutEffect, useRef, useState } from "react";
import { slugify } from "../../lib/download";
import { saveBinaryFile, saveTextFile } from "../../lib/file-exchange";
import { useApp } from "../../lib/store-context";
import { persistenceErrorMessage } from "../../lib/store-helpers";
import { IconDownload } from "../icons";
import { Button } from "../ui";

type Format = "csv" | "xlsx";

export function RegisterExportButtons({ name, projectName, hasRows, csv, xlsx }: {
  name: "Controls register" | "Risk register" | "Baseline changes"; projectName: string; hasRows: boolean;
  csv: () => string; xlsx: () => Uint8Array;
}) {
  const app = useApp();
  const [format, setFormat] = useState<Format | null>(null);
  const inFlight = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);

  // WKWebView drops focus when a focused button is disabled during the native dialog.
  // Restore it after React enables the button, unless focus has already moved elsewhere.
  useLayoutEffect(() => {
    if (format) return;
    const button = opener.current;
    opener.current = null;
    if (button?.isConnected && !button.disabled && document.activeElement === document.body) {
      button.focus({ preventScroll: true });
    }
  }, [format]);

  async function save(kind: Format, button: Element) {
    if (!hasRows || inFlight.current) return;
    inFlight.current = true;
    opener.current = button instanceof HTMLButtonElement && button === document.activeElement ? button : null;
    setFormat(kind);
    try {
      const filename = `${slugify(projectName)}-${slugify(name.toLowerCase())}.${kind}`;
      const written = kind === "csv"
        ? await saveTextFile(filename, "\uFEFF" + csv(), kind, "CSV")
        : await saveBinaryFile(filename, xlsx(), kind, "Excel workbook");
      if (written) app.toast(`${name} exported`, "success");
    } catch (error) {
      app.toast(persistenceErrorMessage(`${name} export failed`, error), "error");
    } finally {
      inFlight.current = false;
      setFormat(null);
    }
  }

  // A disabled control with no reason reads as broken; say why when filters leave nothing to export.
  const none = hasRows ? undefined : "No rows match the current filters";
  return <>
    <Button variant="subtle" size="sm" icon={<IconDownload size={15} />} disabled={!hasRows || !!format}
      title={none}
      onClick={event => void save("xlsx", event.currentTarget)}>{format === "xlsx" ? "Exporting…" : "Export matching rows to Excel"}</Button>
    <Button variant="ghost" size="sm" icon={<IconDownload size={15} />} disabled={!hasRows || !!format}
      title={none ?? "Export all matching rows to CSV"} onClick={event => void save("csv", event.currentTarget)}>{format === "csv" ? "Exporting…" : "CSV"}</Button>
  </>;
}
