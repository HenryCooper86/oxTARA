import { useEffect, useRef, type ReactNode } from "react";
import { canvasFocusKeyEffect } from "../../lib/tara-canvas";
import { tabPanelProps } from "../../lib/tab-navigation";
import { IconX } from "../icons";

export interface TaraCanvasWorkspaceProps {
  lensPanel?: { id: string; active: string };
  canvasPanel?: { id: string; active: string };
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
  lensPanel,
  canvasPanel,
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
  const surfaceRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onExitFocusRef = useRef(onExitFocus);

  useEffect(() => {
    onExitFocusRef.current = onExitFocus;
  }, [onExitFocus]);

  useEffect(() => {
    document.documentElement.classList.toggle("tara-canvas-focus-mode", focusMode);
    if (!focusMode) {
      return () => document.documentElement.classList.remove("tara-canvas-focus-mode");
    }

    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    surfaceRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      // A dialog or overlay open over the canvas has already taken this Esc to close
      // itself; one Esc closes one layer, so focus mode stays on.
      if (event.defaultPrevented) return;
      if (canvasFocusKeyEffect(event.key, event.metaKey, event.ctrlKey, event.altKey) !== "exit") return;
      event.preventDefault();
      onExitFocusRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.documentElement.classList.remove("tara-canvas-focus-mode");
      if (previousFocusRef.current?.isConnected) previousFocusRef.current.focus();
      previousFocusRef.current = null;
    };
  }, [focusMode]);

  return (
    <section className={`tara-canvas-workspace ${focusMode ? "is-focus-mode" : ""}`} data-focus-mode={focusMode || undefined}>
      {commandBar}
      <div className={`tara-canvas-grid ${inspectorOpen ? "" : "is-inspector-closed"}`} {...(lensPanel ? tabPanelProps(lensPanel.id, lensPanel.active) : {})}>
        {rail}
        <section ref={surfaceRef} className="tara-canvas-surface" {...(canvasPanel ? tabPanelProps(canvasPanel.id, canvasPanel.active) : { "aria-label": "TARA model canvas", tabIndex: -1 })}>{canvas}</section>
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
