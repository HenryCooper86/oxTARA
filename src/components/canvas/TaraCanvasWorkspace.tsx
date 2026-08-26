import type { ReactNode } from "react";
import { IconX } from "../icons";

export interface TaraCanvasWorkspaceProps {
  commandBar: ReactNode;
  rail: ReactNode;
  canvas: ReactNode;
  inspector: ReactNode;
  statusBar: ReactNode;
  focusMode: boolean;
  inspectorOpen: boolean;
  onExitFocus: () => void;
  onToggleInspector: () => void;
}

export function TaraCanvasWorkspace({
  commandBar,
  rail,
  canvas,
  inspector,
  statusBar,
  focusMode,
  inspectorOpen,
  onExitFocus,
  onToggleInspector,
}: TaraCanvasWorkspaceProps) {
  return (
    <section className={`tara-canvas-workspace ${focusMode ? "is-focus-mode" : ""}`} data-focus-mode={focusMode || undefined}>
      {commandBar}
      <div className="tara-canvas-grid">
        {rail}
        <section className="tara-canvas-surface" aria-label="TARA model canvas" tabIndex={-1}>{canvas}</section>
        {inspectorOpen ? (
          <aside className="tara-canvas-inspector" aria-label="Canvas inspector">
            <button type="button" className="tara-canvas-inspector-close" aria-label="Hide canvas inspector" title="Hide inspector" onClick={onToggleInspector}>
              <IconX size={15} />
            </button>
            {inspector}
          </aside>
        ) : null}
      </div>
      {statusBar}
      {focusMode ? <button type="button" className="sr-only" onClick={onExitFocus}>Exit canvas focus mode</button> : null}
    </section>
  );
}
