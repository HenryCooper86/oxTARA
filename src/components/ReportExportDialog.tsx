import { Button, Modal } from "./ui";

export type ReportExportFormat = "docx" | "pdf" | "markdown" | "json";

export function ReportExportDialog({ open, onClose, onExport, busy, status }: {
  open: boolean;
  onClose: () => void;
  onExport: (format: ReportExportFormat) => void;
  busy: boolean;
  status: string;
}) {
  return (
    <Modal open={open} title="Export report" onClose={onClose}
      footer={<Button variant="ghost" onClick={onClose}>Cancel</Button>}>
      <p className="modal-intro">Current report: {status}. The exported document retains this publication status.</p>
      <div className="report-export-options">
        <div><Button variant="primary" disabled={busy} onClick={() => onExport("docx")}>Word (.docx)</Button><p>Editable document for engineering review and comments.</p></div>
        <div><Button variant="subtle" disabled={busy} onClick={() => onExport("pdf")}>Print / Save PDF</Button><p>Use the print dialog to print or save a PDF.</p></div>
        <div><Button variant="subtle" disabled={busy} onClick={() => onExport("markdown")}>Markdown (.md)</Button><p>Text report for documentation and version control.</p></div>
      </div>
      <details className="report-project-export">
        <summary>Project data and backup</summary>
        <p className="small muted">The JSON package contains the full analysis and evidence for backup or importing into oxTARA.</p>
        <Button variant="subtle" disabled={busy} onClick={() => onExport("json")}>Export project package (.json)</Button>
      </details>
    </Modal>
  );
}
