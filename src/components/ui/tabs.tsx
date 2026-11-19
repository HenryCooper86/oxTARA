// Named horizontal tabs with manual activation and a linked active panel.
import React from "react";
import { tabButtonId, useTabNavigation } from "../../lib/tab-navigation";

export function Tabs({ tabs, active, onChange, panelId, label, focusOnMount }: {
  tabs: { id: string; label: React.ReactNode; disabled?: boolean }[];
  active: string;
  onChange: (id: string) => void;
  panelId: string;
  focusOnMount?: boolean;
  label: string;
}) {
  const navigation = useTabNavigation(active, tabs.filter(tab => !tab.disabled).map(tab => tab.id));
  return (
    <div className="tabs" role="tablist" aria-label={label} {...navigation.listProps}>
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" id={tabButtonId(panelId, tab.id)}
          aria-controls={panelId} aria-selected={active === tab.id} autoFocus={focusOnMount && active === tab.id} disabled={tab.disabled}
          {...navigation.buttonProps(tab.id)}
          className={`tab ${active === tab.id ? "tab-active" : ""}`}
          onClick={() => onChange(tab.id)}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}
