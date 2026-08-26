import type { ReactNode } from "react";
import type { CanvasRailTab } from "../../lib/tara-canvas";
import { IconFile, IconLayout, IconMenu, IconPlus, IconSidebar } from "../icons";

const RAIL_TABS: readonly { id: CanvasRailTab; label: string; ariaLabel: string; icon: ReactNode }[] = [
  { id: "add", label: "Add", ariaLabel: "Add objects", icon: <IconPlus size={17} /> },
  { id: "outline", label: "Outline", ariaLabel: "Model outline", icon: <IconMenu size={17} /> },
  { id: "layers", label: "Layers", ariaLabel: "Canvas layers", icon: <IconLayout size={17} /> },
  { id: "savedViews", label: "Saved views", ariaLabel: "Saved canvas views", icon: <IconFile size={17} /> },
];

export interface CanvasRailProps {
  activeTab: CanvasRailTab;
  open: boolean;
  availableTabs: ReadonlySet<CanvasRailTab>;
  onTabChange: (tab: CanvasRailTab) => void;
  onToggle: () => void;
  children: ReactNode;
}

export function CanvasRail({ activeTab, open, availableTabs, onTabChange, onToggle, children }: CanvasRailProps) {
  const active = RAIL_TABS.find(({ id }) => id === activeTab) ?? RAIL_TABS[0];
  return (
    <aside className={`tara-canvas-rail ${open ? "is-open" : "is-collapsed"}`} aria-label="Canvas tools">
      <div className="tara-canvas-rail-tabs" role="tablist" aria-label="Canvas tool panels" aria-orientation="vertical">
        {RAIL_TABS.map((tab) => {
          const available = availableTabs.has(tab.id);
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-label={tab.ariaLabel}
              aria-selected={activeTab === tab.id}
              aria-disabled={!available}
              disabled={!available}
              title={available ? tab.label : "Available in a later canvas phase"}
              className={activeTab === tab.id ? "active" : ""}
              onClick={() => onTabChange(tab.id)}
            >
              {tab.icon}<span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className="tara-canvas-rail-toggle"
          aria-label={open ? "Collapse canvas tools" : "Expand canvas tools"}
          title={open ? "Collapse tools" : "Expand tools"}
          aria-expanded={open}
          onClick={onToggle}
        >
          <IconSidebar size={17} mirrored={!open} />
        </button>
      </div>
      {open ? (
        <section className="tara-canvas-rail-panel" role="tabpanel" aria-label={`${active.label} panel`}>
          <div className="tara-canvas-rail-heading"><b>{active.label}</b></div>
          <div className="tara-canvas-rail-content">{children}</div>
        </section>
      ) : null}
    </aside>
  );
}
