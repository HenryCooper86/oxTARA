import type { ReactNode } from "react";
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, ArrowLeftIcon, ArrowRightIcon } from "@phosphor-icons/react";
import type { TaraCanvasLens } from "../../lib/tara-canvas";
import { TARA_CANVAS_LENSES } from "../../lib/tara-canvas";
import { tabButtonId, useTabNavigation } from "../../lib/tab-navigation";
import type { CanvasSavedView } from "../../lib/types";
import { IconFit, IconSearch, IconShield, IconSidebar } from "../icons";
import { CanvasSavedViewSelector } from "./CanvasSavedViewSelector";

export interface CanvasCommandBarProps {
  panelId: string;
  lens: TaraCanvasLens;
  availableLenses: ReadonlySet<TaraCanvasLens>;
  canUndo: boolean;
  canRedo: boolean;
  canNavigateBack?: boolean;
  canNavigateForward?: boolean;
  validationCount: number;
  focusMode: boolean;
  inspectorOpen: boolean;
  savedViews?: readonly CanvasSavedView[];
  onLensChange: (lens: TaraCanvasLens) => void;
  onUndo: () => void;
  onRedo: () => void;
  onNavigateBack?: () => void;
  onNavigateForward?: () => void;
  onSearch: () => void;
  onToggleFocus: () => void;
  onToggleInspector: () => void;
  onApplySavedView?: (id: string) => void;
  actions?: ReactNode;
}

export function CanvasCommandBar({
  panelId,
  lens,
  availableLenses,
  canUndo,
  canRedo,
  canNavigateBack = false,
  canNavigateForward = false,
  validationCount,
  focusMode,
  inspectorOpen,
  savedViews = [],
  onLensChange,
  onUndo,
  onRedo,
  onNavigateBack,
  onNavigateForward,
  onSearch,
  onToggleFocus,
  onToggleInspector,
  onApplySavedView,
  actions,
}: CanvasCommandBarProps) {
  const navigation = useTabNavigation(lens, TARA_CANVAS_LENSES.filter(entry => availableLenses.has(entry.id)).map(entry => entry.id));
  return (
    <div className="tara-canvas-commandbar" aria-label="TARA Canvas commands">
      <div className="tara-canvas-commandbar-lens-row">
        <div className="tara-canvas-lenses" role="tablist" aria-label="TARA Canvas lenses" {...navigation.listProps}>
          {TARA_CANVAS_LENSES.map((entry) => {
            const available = availableLenses.has(entry.id);
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                id={tabButtonId(panelId, entry.id)}
                aria-controls={panelId}
                {...navigation.buttonProps(entry.id)}
                aria-selected={lens === entry.id}
                aria-disabled={!available}
                disabled={!available}
                className={lens === entry.id ? "active" : ""}
                title={available ? entry.label : "Available in a later canvas phase"}
                onClick={() => onLensChange(entry.id)}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="tara-canvas-commandbar-control-row">
        <button type="button" className="tara-canvas-search" title="Search or jump in TARA Canvas" onClick={onSearch}>
          <IconSearch size={15} />
          <span>Search or jump…</span>
          <kbd>⌘F</kbd>
        </button>

        {onApplySavedView ? (
          <CanvasSavedViewSelector
            views={savedViews}
            availableLenses={availableLenses}
            onApply={onApplySavedView}
          />
        ) : null}

        <div className="tara-canvas-command-actions">
          {onNavigateBack && onNavigateForward ? (
            <>
              <button type="button" aria-label="Back in canvas navigation" title="Back in canvas navigation" disabled={!canNavigateBack} onClick={onNavigateBack}><ArrowLeftIcon size={16} /></button>
              <button type="button" aria-label="Forward in canvas navigation" title="Forward in canvas navigation" disabled={!canNavigateForward} onClick={onNavigateForward}><ArrowRightIcon size={16} /></button>
            </>
          ) : null}
          <button type="button" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={onUndo}><ArrowCounterClockwiseIcon size={16} /></button>
          <button type="button" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={onRedo}><ArrowClockwiseIcon size={16} /></button>
          <button type="button" className="tara-canvas-validation" aria-label={validationCount ? `Validation ${validationCount}: canvas validation messages` : "Model valid: no canvas validation messages"} title="Canvas validation">
            <IconShield size={16} /> <span>{validationCount ? `Validation ${validationCount}` : "Model valid"}</span>
          </button>
          {actions}
          <button
            type="button"
            aria-label={inspectorOpen ? "Hide canvas inspector" : "Show canvas inspector"}
            title={inspectorOpen ? "Hide inspector" : "Show inspector"}
            aria-pressed={inspectorOpen}
            onClick={onToggleInspector}
          >
            <IconSidebar size={16} mirrored />
          </button>
          <button
            type="button"
            aria-label={focusMode ? "Exit canvas focus mode" : "Enter canvas focus mode"}
            title={focusMode ? "Exit focus mode" : "Focus mode"}
            aria-pressed={focusMode}
            onClick={onToggleFocus}
          >
            <IconFit size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
