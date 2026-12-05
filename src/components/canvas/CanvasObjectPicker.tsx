import { useMemo, useState } from "react";
import type { CanvasObjectRef } from "../../lib/types";
import { OverlayListbox } from "../overlay/listbox";
import { Modal } from "../ui/modal";
import {
  canvasObjectTargetId,
  filterCanvasObjectTargets,
  selectCanvasObjectTarget,
  type CanvasObjectTarget,
} from "./canvas-object-picker-helpers";

export interface CanvasObjectPickerProps {
  open: boolean;
  targets: CanvasObjectTarget[];
  onSelect: (ref: CanvasObjectRef) => void;
  onClose: () => void;
  title?: string;
}

const groupOfTarget = (target: CanvasObjectTarget) => ({ key: target.ref.kind, label: target.kindLabel });
const targetClassName = () => "cmdpal-option tara-canvas-target-option";
const renderTarget = (target: CanvasObjectTarget) => (
  <>
    <span className="cmdpal-option-label">{target.label}</span>
    {target.description && <small>{target.description}</small>}
  </>
);

export function CanvasObjectPicker({
  open,
  targets,
  onSelect,
  onClose,
  title = "Connect to…",
}: CanvasObjectPickerProps) {
  const [query, setQuery] = useState("");
  const filteredTargets = useMemo(() => filterCanvasObjectTargets(targets, query), [query, targets]);
  return (
    <Modal open={open} title={title} onClose={onClose} width={560}>
      <div className="tara-canvas-object-picker">
        <OverlayListbox
          items={filteredTargets}
          query={query}
          onQueryChange={setQuery}
          placeholder="Search compatible targets…"
          listboxId="canvas-compatible-targets"
          listboxLabel="Compatible connection targets"
          emptyMessage="No compatible targets"
          idOf={canvasObjectTargetId}
          groupOf={groupOfTarget}
          onSelect={(target) => selectCanvasObjectTarget(target, onSelect)}
          onClose={onClose}
          renderOption={renderTarget}
          optionClassName={targetClassName}
        />
      </div>
    </Modal>
  );
}
