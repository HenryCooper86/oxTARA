// TARA Builder: item tree + detail editor + AI assistant
import React, { useEffect, useMemo, useState } from "react";
import { useApp } from "../lib/store";
import { newItem, projectReadiness, summarizeProject } from "../lib/engine";
import { ItemEditor } from "../components/builder/ItemEditor";
import { AssetEditor } from "../components/builder/AssetEditor";
import { Assistant, type AssistantContext } from "../components/Assistant";
import { Button, EmptyState, Modal, Field, TextInput, TextArea, Pill } from "../components/ui";
import { IconCar, IconLibrary, IconPlus, IconShield, IconWarning } from "../components/icons";

export function TARAView() {
  const app = useApp();
  const project = app.current;
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedThreatId, setSelectedThreatId] = useState<string | null>(null);
  const [showNewItem, setShowNewItem] = useState(false);
  const [itemName, setItemName] = useState("");
  const [itemDesc, setItemDesc] = useState("");

  const selectedItem = project?.items.find((i) => i.id === selectedItemId) ?? null;
  const selectedAsset = selectedItem?.assets.find((a) => a.id === selectedAssetId) ?? null;

  const summary = useMemo(() => (project ? summarizeProject(project) : null), [project]);
  const readiness = useMemo(() => (project ? projectReadiness(project) : null), [project]);

  useEffect(() => {
    const firstItem = project?.items[0];
    setSelectedItemId(firstItem?.id ?? null);
    setSelectedAssetId(null);
    setSelectedThreatId(null);
  }, [project?.id, project?.items[0]?.id]);

  if (!project) {
    return (
      <EmptyState icon={<IconShield size={24} />} title="No project open" hint="Create or open a project from the dashboard." />
    );
  }

  const addItem = () => {
    if (!itemName.trim()) return;
    const it = newItem({ name: itemName.trim(), description: itemDesc.trim() });
    app.mutateProject((p) => { p.items.push(it); });
    setItemName(""); setItemDesc("");
    setShowNewItem(false);
    setSelectedItemId(it.id);
    setSelectedAssetId(null);
    setSelectedThreatId(null);
    app.toast("Item added", "success");
  };

  const selectAsset = (assetId: string) => {
    setSelectedAssetId(assetId);
    setSelectedThreatId(null);
  };

  const ctx: AssistantContext = {
    itemId: selectedItemId ?? undefined,
    itemName: selectedItem?.name,
    itemDescription: selectedItem?.description,
    assetId: selectedAssetId ?? undefined,
    assetName: selectedAsset?.name,
    assetDescription: selectedAsset?.description,
    threatId: selectedThreatId ?? undefined,
    threatTitle: selectedAsset?.threatScenarios.find((t) => t.id === selectedThreatId)?.title,
    stride: selectedAsset?.threatScenarios.find((t) => t.id === selectedThreatId)?.stride,
  };

  return (
    <div className="tara-layout" style={{ height: "100%" }}>
      {/* left: tree */}
      <div className="tara-left">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span className="section-title" style={{ margin: 0 }}>Items</span>
          <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => setShowNewItem(true)}>Item</Button>
        </div>
        <div style={{ overflow: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
          {project.items.length === 0 && (
            <div className="muted small" style={{ padding: 8 }}>No items yet. Add an item to begin.</div>
          )}
          {project.items.map((it) => (
            <div key={it.id}>
              <button
                className={`tree-item ${selectedItemId === it.id && !selectedAssetId ? "active" : ""}`}
                onClick={() => { setSelectedItemId(it.id); setSelectedAssetId(null); setSelectedThreatId(null); }}
              >
                <IconCar size={15} />
                <span style={{ flex: 1, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.name}</span>
              </button>
              {it.assets.map((a) => (
                <button
                  key={a.id}
                  className={`tree-item tree-asset ${selectedAssetId === a.id ? "active" : ""}`}
                  onClick={() => { setSelectedItemId(it.id); selectAsset(a.id); }}
                >
                  <IconShield size={13} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
                </button>
              ))}
            </div>
          ))}
        </div>

        {summary && readiness && (
          <div className="analysis-pulse-card">
            <div className="analysis-pulse-head"><span>Analysis pulse</span><b>{readiness.score}%</b></div>
            <div className="progress-track"><span style={{ width: `${readiness.score}%` }} /></div>
            <div className="analysis-pulse-next">{readiness.nextAction}</div>
            <div className="analysis-pulse-stats">
              <span><b>{readiness.steps.filter((step) => step.complete).length}/6</b> stages ready</span>
              {(summary.riskCounts[5] ?? 0) + (summary.riskCounts[4] ?? 0) > 0 ? (
                <Pill tone="danger"><IconWarning size={11} /> {(summary.riskCounts[5] ?? 0) + (summary.riskCounts[4] ?? 0)} priority</Pill>
              ) : (
                <Pill tone="accent"><IconShield size={11} /> In progress</Pill>
              )}
            </div>
          </div>
        )}
      </div>

      {/* center: editor */}
      <div className="tara-center" style={{ overflow: "auto", paddingRight: 4 }}>
        {!selectedItem ? (
          <EmptyState
            icon={<IconCar size={24} />}
            title="Define the first system boundary"
            hint="An item is the vehicle, platform or component you are analysing. From there, Tara guides you through assets, damage, threats, attack paths and treatment."
            action={<div className="row row-wrap" style={{ justifyContent: "center" }}><Button variant="primary" icon={<IconPlus size={15} />} onClick={() => setShowNewItem(true)}>Add first item</Button><Button variant="subtle" icon={<IconLibrary size={15} />} onClick={() => app.setView("library")}>Browse templates</Button></div>}
          />
        ) : selectedAsset ? (
          <AssetEditor itemId={selectedItem.id} asset={selectedAsset} />
        ) : (
          <ItemEditor item={selectedItem} onSelectAsset={selectAsset} />
        )}
      </div>

      {/* right: assistant */}
      {app.assistantOpen && (
        <div className="tara-right" style={{ display: "flex", flexDirection: "column" }}>
          <Assistant ctx={ctx} />
        </div>
      )}

      <Modal open={showNewItem} title="Add item" onClose={() => setShowNewItem(false)}
        footer={<><Button variant="ghost" onClick={() => setShowNewItem(false)}>Cancel</Button><Button variant="primary" onClick={addItem} disabled={!itemName.trim()}>Add item</Button></>}>
        <Field label="Item name" hint="The system/component under analysis">
          <TextInput autoFocus value={itemName} onChange={(e) => setItemName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && itemName.trim() && addItem()} />
        </Field>
        <Field label="Description"><TextArea value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}
