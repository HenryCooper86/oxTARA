import { useMemo, useState } from "react";
import { canvasObjectKey } from "../../lib/tara-canvas";
import { rankSystemCanvasHits, type CanvasSearchHit, type CanvasSearchKind } from "../../lib/tara-canvas-search";
import { IconWarning } from "../icons";
import { OverlayListbox } from "../overlay/listbox";
import { Modal } from "../ui/modal";

export const SEARCH_KIND_LABELS: Record<CanvasSearchKind, string> = {
  architectureElement: "Architecture elements",
  dataFlow: "Data flows",
  trustBoundary: "Trust boundaries",
};

export interface CanvasSearchDialogProps {
  open: boolean;
  hits: CanvasSearchHit[];
  onSelect: (hit: CanvasSearchHit) => void;
  onClose: () => void;
}

export function canvasSearchOptionId(hit: CanvasSearchHit): string {
  return `canvas-search-${canvasObjectKey(hit.ref)}`;
}

export function selectCanvasSearchHit(hit: CanvasSearchHit, onSelect: (hit: CanvasSearchHit) => void): void {
  onSelect(hit);
}

function validationClass(validation: CanvasSearchHit["validation"]): string {
  return `is-${validation}`;
}

function renderCanvasSearchHit(hit: CanvasSearchHit) {
  return (
    <>
      <span className="tara-canvas-search-copy">
        <span className="cmdpal-option-label">{hit.label}</span>
        <span className="context">{hit.context}</span>
      </span>
      <span className="tara-canvas-search-meta">
        <span className="tara-canvas-search-lens">System</span>
        {hit.validation !== "none" && (
          <span className={`tara-canvas-search-validation ${validationClass(hit.validation)}`}>
            {(hit.validation === "warning" || hit.validation === "error") && <IconWarning size={13} aria-hidden="true" />}
            {hit.validation[0].toUpperCase() + hit.validation.slice(1)}
          </span>
        )}
      </span>
    </>
  );
}

/**
 * Presentational System-canvas search surface. The route supplies its
 * already-collected hits and owns the reveal/jump side effect after selection.
 */
export function CanvasSearchDialog({ open, hits, onSelect, onClose }: CanvasSearchDialogProps) {
  const [query, setQuery] = useState("");
  const ranked = useMemo(() => rankSystemCanvasHits(hits, query), [hits, query]);

  return (
    <Modal open={open} title="Search or jump in System canvas" onClose={onClose} width={720}>
      <div className="tara-canvas-search-dialog">
        <OverlayListbox
          items={ranked}
          query={query}
          onQueryChange={setQuery}
          placeholder="Search name, id, protocol, security, warning…"
          listboxId="canvas-search-results"
          listboxLabel="System canvas search results"
          emptyMessage="No matching System objects"
          idOf={canvasSearchOptionId}
          groupOf={(hit) => ({ key: hit.kind, label: SEARCH_KIND_LABELS[hit.kind] })}
          onSelect={(hit) => selectCanvasSearchHit(hit, onSelect)}
          onClose={onClose}
          optionClassName={() => "cmdpal-option tara-canvas-search-option"}
          renderOption={renderCanvasSearchHit}
        />
      </div>
    </Modal>
  );
}
