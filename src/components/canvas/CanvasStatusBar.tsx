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
      <span>{selectedCount} selected</span>
      <span>{zoomPercent}%</span>
      <span><IconShield size={13} /> {validationLabel}</span>
      <span>{groupCount} group{groupCount === 1 ? "" : "s"}</span>
      <span>{lockedCount} position{lockedCount === 1 ? "" : "s"} locked</span>
      {activeSavedViewName ? <span>Saved view: {activeSavedViewName}</span> : null}
      <span className="tara-canvas-status-spacer" />
      <span>Local-first</span>
      <span aria-live="polite" aria-atomic="true"><IconCheck size={13} /> {saveLabel}</span>
    </div>
  );
}
