import { useId, type ReactNode } from "react";
import { tabButtonId, tabPanelProps, useTabNavigation } from "../../lib/tab-navigation";
import type { CanvasRailTab } from "../../lib/tara-canvas";
import type { CanvasLayerVisibility } from "../../lib/types";
import { IconFile, IconLayout, IconMenu, IconPlus, IconSidebar } from "../icons";
import { Toggle } from "../ui/toggle";

export const CANVAS_LAYER_ROWS: readonly { key: keyof CanvasLayerVisibility; label: string }[] = [
  { key: "elements", label: "Elements" },
  { key: "flows", label: "Data flows" },
  { key: "trustBoundaries", label: "Trust boundaries" },
  { key: "analystGroups", label: "Analyst groups" },
  { key: "labels", label: "Labels" },
  { key: "warnings", label: "Warnings" },
];

export interface CanvasLayerControlsProps {
  layers: CanvasLayerVisibility;
  onLayers: (layers: CanvasLayerVisibility) => void;
}

export function CanvasLayerControls({ layers, onLayers }: CanvasLayerControlsProps) {
  return (
    <div className="tara-canvas-layer-controls" role="group" aria-label="Canvas layer visibility">
      {CANVAS_LAYER_ROWS.map((row) => (
        <Toggle
          key={row.key}
          checked={layers[row.key]}
          label={row.label}
          onChange={(checked) => onLayers({ ...layers, [row.key]: checked })}
        />
      ))}
    </div>
  );
}

const RAIL_TABS: readonly { id: CanvasRailTab; label: string; ariaLabel: string; icon: ReactNode }[] = [
  { id: "add", label: "Add", ariaLabel: "Add objects", icon: <IconPlus size={17} /> },
  { id: "outline", label: "Outline", ariaLabel: "Model outline", icon: <IconMenu size={17} /> },
  { id: "layers", label: "Layers", ariaLabel: "Canvas layers", icon: <IconLayout size={17} /> },
  { id: "savedViews", label: "Saved views", ariaLabel: "Saved views in canvas", icon: <IconFile size={17} /> },
];

export interface CanvasRailProps {
  activeTab: CanvasRailTab;
  open: boolean;
  availableTabs: ReadonlySet<CanvasRailTab>;
  onTabChange: (tab: CanvasRailTab) => void;
  onToggle: () => void;
  layers?: CanvasLayerVisibility;
  onLayers?: (layers: CanvasLayerVisibility) => void;
  children: ReactNode;
}

export function CanvasRail({ activeTab, open, availableTabs, onTabChange, onToggle, layers, onLayers, children }: CanvasRailProps) {
  const panelId = useId();
  const navigation = useTabNavigation(activeTab, RAIL_TABS.filter(tab => availableTabs.has(tab.id)).map(tab => tab.id), "vertical");
  const active = RAIL_TABS.find(({ id }) => id === activeTab) ?? RAIL_TABS[0];
  return (
    <aside className={`tara-canvas-rail ${open ? "is-open" : "is-collapsed"}`} aria-label="Canvas tools">
      <div className="tara-canvas-rail-tabs">
        <div className="tara-canvas-rail-tablist" role="tablist" aria-label="Canvas tool panels" {...navigation.listProps}>
          {RAIL_TABS.map((tab) => {
            const available = availableTabs.has(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={tabButtonId(panelId, tab.id)}
                aria-controls={panelId}
                {...navigation.buttonProps(tab.id)}
                aria-label={tab.ariaLabel}
                aria-selected={open && activeTab === tab.id}
                aria-disabled={!available}
                disabled={!available}
                title={available ? tab.label : "Available in a later canvas phase"}
                className={open && activeTab === tab.id ? "active" : ""}
                onClick={() => onTabChange(tab.id)}
              >
                {tab.icon}<span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="tara-canvas-rail-toggle"
          aria-label={open ? "Collapse canvas tools" : "Expand canvas tools"}
          title={open ? "Collapse tools" : "Expand tools"}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
        >
          <IconSidebar size={17} mirrored={!open} />
        </button>
      </div>
      <section className="tara-canvas-rail-panel" {...tabPanelProps(panelId, activeTab)} hidden={!open}>
        {open ? <>
          <div className="tara-canvas-rail-heading"><b>{active.label}</b></div>
          <div className="tara-canvas-rail-content">
            {activeTab === "layers" && layers && onLayers ? <CanvasLayerControls layers={layers} onLayers={onLayers} /> : null}
            {children}
          </div>
        </> : null}
      </section>
    </aside>
  );
}
