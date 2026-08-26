import { IconCheck, IconShield } from "../icons";

export interface CanvasStatusBarProps {
  selectedCount: number;
  zoomPercent: number;
  validationLabel: string;
  saveLabel: string;
}

export function CanvasStatusBar({ selectedCount, zoomPercent, validationLabel, saveLabel }: CanvasStatusBarProps) {
  return (
    <div className="tara-canvas-statusbar" aria-label="Canvas status">
      <span>{selectedCount} selected</span>
      <span>{zoomPercent}%</span>
      <span><IconShield size={13} /> {validationLabel}</span>
      <span className="tara-canvas-status-spacer" />
      <span>Local-first</span>
      <span aria-live="polite" aria-atomic="true"><IconCheck size={13} /> {saveLabel}</span>
    </div>
  );
}
