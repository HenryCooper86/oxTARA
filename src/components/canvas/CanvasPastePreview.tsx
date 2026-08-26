import type { CanvasClipboardRead } from "../../lib/tara-canvas-clipboard";
import { IconFile } from "../icons";
import { Button } from "../ui/button";
import { Modal } from "../ui/modal";

export interface CanvasPastePreviewProps {
  open: boolean;
  read: Extract<CanvasClipboardRead, { kind: "external" }>;
  onClose: () => void;
}

export function CanvasPastePreview({ open, read, onClose }: CanvasPastePreviewProps) {
  const isJson = read.format === "json";
  const title = isJson ? "External JSON detected" : "External text detected";
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      width={560}
      footer={<Button variant="ghost" onClick={onClose}>Close</Button>}
    >
      <div className="tara-canvas-paste-intro">
        <IconFile size={18} aria-hidden="true" />
        <div>
          <strong>{isJson ? "This is valid JSON, but not a TARA Canvas payload." : "This clipboard content is plain text."}</strong>
          <p>It has not changed the project. Mapping external content belongs to a future import workflow.</p>
        </div>
      </div>
      <pre className="tara-canvas-paste-content" tabIndex={0} aria-label="Clipboard text preview">{read.text}</pre>
    </Modal>
  );
}
