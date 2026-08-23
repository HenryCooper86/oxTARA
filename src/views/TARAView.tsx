// TARA Builder: item tree + detail editor + AI assistant
import React, { useEffect, useMemo, useState } from "react";
import { useApp } from "../lib/store";
import { newItem, projectReadiness, summarizeProject } from "../lib/engine";
import { ItemEditor } from "../components/builder/ItemEditor";
import { AssetEditor } from "../components/builder/AssetEditor";
import { Assistant, type AssistantContext } from "../components/Assistant";
import { ErrorBoundary } from "../components/ErrorBoundary";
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

  // Resets selection to the first item on mount/project-switch, the same as
  // before Task 11 -- now also the one place a search result's pending
  // selection is read: a search hit that lands here (kind "item" or
  // "asset"; damage/threat/attack-path/mitigation are Task 12's tier) always
  // carries `itemId`, and `assetId` too for an asset hit, so folding the
  // read in here means one pending value drives both selectedItemId and
  // selectedAssetId with no risk of a second, separately-declared effect
  // racing this one for which write lands last in the same commit -- see
  // this task's brief on why TARAView is the one view where that would be
  // awkward. `app` is deliberately not a dependency: it's a fresh object
  // every AppProvider render (see store.tsx), and consumePendingSelection
  // reads a ref internally, so a closure over an older `app` still reads
  // the live value -- adding it here would just make this effect refire on
  // every keystroke elsewhere in the app.
  useEffect(() => {
    const pending = app.consumePendingSelection();
    const firstItem = project?.items[0];
    setSelectedItemId(pending?.itemId ?? firstItem?.id ?? null);
    setSelectedAssetId(pending?.assetId ?? null);
    setSelectedThreatId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, project?.items[0]?.id]);

  if (!project) {
    return (
      <EmptyState icon={<IconShield size={24} />} title="No project open" hint="Create or open a project from the dashboard." />
    );
  }

  const addItem = () => {
    if (!itemName.trim()) return;
    const it = newItem({ name: itemName.trim(), description: itemDesc.trim() });
    app.mutateProject((p) => { p.items.push(it); }, "Add item");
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
    <div className="tara-layout">
      {/* left: tree */}
      <div className="tara-left">
        <div className="row tara-tree-head">
          <span className="section-title section-title-flush">Items</span>
          <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => setShowNewItem(true)}>Item</Button>
        </div>
        <div className="tara-tree-list">
          {project.items.length === 0 && (
            <div className="muted small tara-tree-empty">No items yet. Add an item to begin.</div>
          )}
          {project.items.map((it) => (
            <div key={it.id}>
              <button
                className={`tree-item ${selectedItemId === it.id && !selectedAssetId ? "active" : ""}`}
                onClick={() => { setSelectedItemId(it.id); setSelectedAssetId(null); setSelectedThreatId(null); }}
              >
                <IconCar size={15} />
                <span className="tree-item-label truncate">{it.name}</span>
              </button>
              {it.assets.map((a) => (
                <button
                  key={a.id}
                  className={`tree-item tree-asset ${selectedAssetId === a.id ? "active" : ""}`}
                  onClick={() => { setSelectedItemId(it.id); selectAsset(a.id); }}
                >
                  <IconShield size={13} />
                  <span className="truncate">{a.name}</span>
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
              <span><b>{readiness.steps.filter((step) => step.complete).length}/{readiness.steps.length}</b> stages ready</span>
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
      <div className="tara-center">
        {!selectedItem ? (
          <EmptyState
            icon={<IconCar size={24} />}
            title="Define the first system boundary"
            hint="An item is the vehicle, platform or component you are analysing. From there, Tara guides you through assets, damage, threats, attack paths and treatment."
            action={<div className="row row-wrap justify-center"><Button variant="primary" icon={<IconPlus size={15} />} onClick={() => setShowNewItem(true)}>Add first item</Button><Button variant="subtle" icon={<IconLibrary size={15} />} onClick={() => app.setView("library")}>Browse templates</Button></div>}
          />
        ) : selectedAsset ? (
          <AssetEditor itemId={selectedItem.id} asset={selectedAsset} />
        ) : (
          <ItemEditor item={selectedItem} onSelectAsset={selectAsset} />
        )}
      </div>

      {/* right: assistant */}
      {app.assistantOpen && (
        <div className="tara-right">
          {/* A model response is untrusted, arbitrarily-shaped output rendered into the UI
              (see the `it === null` case in Assistant.tsx, which reproduces a real crash a
              bad response caused). This boundary keeps a failure here -- including one
              thrown before Assistant's own JSX exists, e.g. during a hook update from a
              streaming response -- from taking the rest of the workspace down with it. */}
          <ErrorBoundary fallbackLabel="Assistant">
            <Assistant ctx={ctx} />
          </ErrorBoundary>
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
