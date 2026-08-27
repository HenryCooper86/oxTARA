import { IconCheck, IconShield } from "../icons";

export interface CanvasStatusBarProps {
  selectedCount: number;
  zoomPercent: number;
  validationLabel: string;
  saveLabel: string;
  groupCount?: number;
  lockedCount?: number;
  activeSavedViewName?: string;
}

export function CanvasStatusBar({
  selectedCount,
  zoomPercent,
  validationLabel,
  saveLabel,
  groupCount = 0,
  lockedCount = 0,
  activeSavedViewName,
}: CanvasStatusBarProps) {
  return (
    <div className="tara-canvas-statusbar" aria-label="Canvas status">
      <span className="tara-canvas-status-selection">{selectedCount} selected</span>
      <span className="tara-canvas-status-zoom">{zoomPercent}%</span>
      <span className="tara-canvas-status-validation"><IconShield size={13} /> {validationLabel}</span>
      <span className="tara-canvas-status-groups">{groupCount} group{groupCount === 1 ? "" : "s"}</span>
      <span className="tara-canvas-status-locks">{lockedCount} position{lockedCount === 1 ? "" : "s"} locked</span>
      {activeSavedViewName ? <span className="tara-canvas-status-saved-view">Saved view: {activeSavedViewName}</span> : null}
      <span className="tara-canvas-status-spacer" />
      <span className="tara-canvas-status-locality">Local-first</span>
      <span className="tara-canvas-status-save" aria-live="polite" aria-atomic="true"><IconCheck size={13} /> {saveLabel}</span>
    </div>
  );
}
