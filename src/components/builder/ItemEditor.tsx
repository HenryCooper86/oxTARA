// Item overview: metadata, components, asset list
import React, { useEffect, useState } from "react";
import type { GuidedEditorRequest } from "../../lib/guided-next-task";
import { StepHelp } from "../StepHelp";
import { useApp } from "../../lib/store-context";
import { ASIL_ORDER, newAsset, uid } from "../../lib/engine";
import type { Asset, Asil, Item, SafetyGoal } from "../../lib/types";
import { Button, Card, Field, IconBtn, Modal, Pill, RecordRef, Select, TextArea, TextInput } from "../ui";
import { IconCar, IconEdit, IconPlus, IconTrash } from "../icons";
import { SEC_PROP_LABELS } from "../../lib/engine";
import { recordRef } from "../../lib/record-refs";

export function ItemEditor({ item, onSelectAsset, guidedRequest, onGuidedRequestHandled }: {
  item: Item; onSelectAsset: (id: string) => void;
  guidedRequest?: GuidedEditorRequest | null; onGuidedRequestHandled?: () => void;
}) {
  const app = useApp();
  const projectId = app.current?.id;
  const refOf = (id: string) => recordRef(app.current, id);
  const [editingMeta, setEditingMeta] = useState(false);
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description);
  const [showAddAsset, setShowAddAsset] = useState(false);
  const [assetName, setAssetName] = useState("");
  const [assetDesc, setAssetDesc] = useState("");
  const [showSafetyGoal, setShowSafetyGoal] = useState(false);
  const [editingSafetyGoal, setEditingSafetyGoal] = useState<SafetyGoal | null>(null);
  const [sgTitle, setSgTitle] = useState("");
  const [sgDesc, setSgDesc] = useState("");
  const [sgAsil, setSgAsil] = useState<Asil>("A");

  useEffect(() => {
    if (!guidedRequest || guidedRequest.projectId !== projectId || guidedRequest.target.itemId !== item.id || guidedRequest.target.assetId) return;
    if (guidedRequest.action === "edit-boundary") {
      setName(item.name); setDescription(item.description); setEditingMeta(true);
    } else if (guidedRequest.action === "add-asset") {
      setAssetName(""); setAssetDesc(""); setShowAddAsset(true);
    }
    onGuidedRequestHandled?.();
  }, [guidedRequest, projectId, item.id, item.name, item.description, onGuidedRequestHandled]);

  const mutate = (fn: (it: Item) => void, label: string) => {
    app.mutateProject((p) => {
      const it = p.items.find((x) => x.id === item.id);
      if (it) fn(it);
    }, label);
  };

  const saveMeta = () => {
    if (!name.trim()) return;
    mutate((it) => { it.name = name.trim(); it.description = description.trim(); }, "Edit item details");
    setEditingMeta(false);
  };

  const addAsset = () => {
    if (!assetName.trim()) return;
    const a: Asset = newAsset({ name: assetName.trim(), description: assetDesc.trim() });
    mutate((it) => { it.assets.push(a); }, "Add asset");
    setAssetName(""); setAssetDesc("");
    setShowAddAsset(false);
    onSelectAsset(a.id);
    app.toast("Asset added", "success");
  };

  const removeAsset = (id: string) => {
    mutate((it) => { it.assets = it.assets.filter((a) => a.id !== id); }, "Delete asset");
  };

  const openSafetyGoal = (g?: SafetyGoal) => {
    setEditingSafetyGoal(g ?? null);
    setSgTitle(g?.title ?? "");
    setSgDesc(g?.description ?? "");
    setSgAsil(g?.asil ?? "A");
    setShowSafetyGoal(true);
  };
  const saveSafetyGoal = () => {
    if (!sgTitle.trim()) return;
    mutate((it) => {
      it.safetyGoals = it.safetyGoals ?? [];
      if (editingSafetyGoal) {
        const idx = it.safetyGoals.findIndex((g) => g.id === editingSafetyGoal.id);
        if (idx >= 0) it.safetyGoals[idx] = { ...it.safetyGoals[idx], id: editingSafetyGoal.id, title: sgTitle.trim(), description: sgDesc.trim(), asil: sgAsil };
      } else {
        it.safetyGoals.push({ id: uid("sg"), title: sgTitle.trim(), description: sgDesc.trim(), asil: sgAsil });
      }
    }, editingSafetyGoal ? "Edit safety goal" : "Add safety goal");
    setShowSafetyGoal(false);
  };
  const removeSafetyGoal = (id: string) => mutate((it) => { it.safetyGoals = (it.safetyGoals ?? []).filter((g) => g.id !== id); }, "Delete safety goal");

  return (
    <div className="col">
      <Card
        title={<><RecordRef value={refOf(item.id)} /> {item.name}</>}
        subtitle={item.description || "No description"}
        actions={<Button variant="ghost" size="sm" icon={<IconEdit size={14} />} onClick={() => { setName(item.name); setDescription(item.description); setEditingMeta(true); }}>Edit</Button>}
      >
        {item.components.length > 0 && (
          <div className="row row-wrap mt-8">
            {item.components.map((c) => <Pill key={c}>{c}</Pill>)}
          </div>
        )}
        <div className="muted small mt-10">
          This system boundary is an item in the TARA model. Add the assets (ECUs, data, services, channels) that need protection.
        </div>
      </Card>

      <div className="section-title">Assets ({item.assets.length})</div>
      {item.assets.length === 0 ? (
        <Card>
          <div className="muted small mb-10">
            No assets yet. Add one manually, or open the AI assistant to suggest assets and draft full threat models.
          </div>
          <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setShowAddAsset(true)}>Add asset</Button>
        </Card>
      ) : (
        <div className="grid-2 asset-card-grid">
          {item.assets.map((a) => (
            <Card key={a.id} onClick={() => onSelectAsset(a.id)} actionLabel={`Select asset ${a.name}`}>
              <div className="row justify-between asset-card-heading">
                <div className="row gap-8 asset-card-identity">
                  {/* previously an inline style setting color to var(--accent) on an Icon*
                      wrapper, which icons.tsx documents as a dead prop (Icon never forwards
                      inline styles) — this className is the first time the accent tint
                      actually renders */}
                  <IconCar size={16} className="text-accent" />
                  <RecordRef value={refOf(a.id)} /><b className="fs-sm">{a.name}</b>
                </div>
                <button className="icon-btn icon-btn-danger" title="Delete asset" aria-label={`Delete asset ${a.name}`} onClick={(e) => { e.stopPropagation(); removeAsset(a.id); }}>
                  <IconTrash size={14} />
                </button>
              </div>
              <div className="muted small mt-6 mb-10">{a.description || "No description"}</div>
              <div className="row row-wrap">
                {a.securityProperties.map((sp) => <Pill key={sp}>{SEC_PROP_LABELS[sp]}</Pill>)}
              </div>
              <div className="muted-2 small mt-8">
                {a.damageScenarios.length} damage · {a.threatScenarios.length} threat scenario{a.threatScenarios.length === 1 ? "" : "s"}
              </div>
            </Card>
          ))}
        </div>
      )}
      {item.assets.length > 0 && (
        <Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => setShowAddAsset(true)} className="align-self-start">Add asset</Button>
      )}

      <details className="item-safety-goals" key={item.id}>
        <summary>Safety goals ({item.safetyGoals?.length ?? 0}) <span className="muted small">Optional safety links</span></summary>
        <Card>
          {(item.safetyGoals ?? []).length === 0 && (
            <div className="muted small mb-10">
              No safety goals yet. Define the top-level safety requirements (ISO 26262) that damage scenarios can be linked to.
            </div>
          )}
          {(item.safetyGoals ?? []).map((g) => (
            <div key={g.id} className="path-row">
              <div className="col flex-1 gap-3px">
                <div className="row row-wrap gap-8">
                  <b className="fs-sm">{g.title}</b>
                  <Pill tone={g.asil === "D" ? "danger" : g.asil === "C" ? "warn" : "info"}>ASIL {g.asil}</Pill>
                </div>
                {g.description && <div className="muted small">{g.description}</div>}
              </div>
              <div className="row">
                <IconBtn icon={<IconEdit size={15} />} title="Edit" onClick={() => openSafetyGoal(g)} />
                <IconBtn danger icon={<IconTrash size={15} />} title="Delete" onClick={() => removeSafetyGoal(g.id)} />
              </div>
            </div>
          ))}
          <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => openSafetyGoal()}>Add safety goal</Button>
        </Card>

      </details>

      <Modal open={editingMeta} title="Edit boundary" onClose={() => setEditingMeta(false)}
        footer={<><Button variant="ghost" onClick={() => setEditingMeta(false)}>Cancel</Button><Button variant="primary" onClick={saveMeta} disabled={!name.trim()}>Save</Button></>}>
        <StepHelp topic="boundary" />
        <Field label="Boundary name"><TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </Modal>

      <Modal open={showSafetyGoal} title={editingSafetyGoal ? "Edit safety goal" : "Add safety goal"} onClose={() => setShowSafetyGoal(false)}
        footer={<><Button variant="ghost" onClick={() => setShowSafetyGoal(false)}>Cancel</Button><Button variant="primary" onClick={saveSafetyGoal} disabled={!sgTitle.trim()}>Save</Button></>}>
        <Field label="Safety goal">
          <TextInput autoFocus value={sgTitle} onChange={(e) => setSgTitle(e.target.value)} placeholder="e.g. The vehicle shall not initiate unintended braking" />
        </Field>
        <Field label="Description"><TextArea value={sgDesc} onChange={(e) => setSgDesc(e.target.value)} /></Field>
        <Field label="ASIL">
          <Select value={sgAsil} onChange={(e) => setSgAsil(e.target.value as Asil)}
            options={ASIL_ORDER.map((a) => ({ value: a, label: a === "QM" ? "QM" : "ASIL " + a }))} />
        </Field>
      </Modal>

      <Modal open={showAddAsset} title="Add asset" onClose={() => setShowAddAsset(false)}
        footer={<><Button variant="ghost" onClick={() => setShowAddAsset(false)}>Cancel</Button><Button variant="primary" onClick={addAsset} disabled={!assetName.trim()}>Add asset</Button></>}>
        <StepHelp topic="assets" />
        <Field label="Asset name" hint="e.g. Central Gateway, Telematics Unit, CAN backbone">
          <TextInput autoFocus value={assetName} onChange={(e) => setAssetName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && assetName.trim() && addAsset()} />
        </Field>
        <Field label="Description"><TextArea value={assetDesc} onChange={(e) => setAssetDesc(e.target.value)} /></Field>
        <div className="muted small">Tip: use the AI assistant's "Suggest assets" to generate a full threat model for a known automotive asset in one step.</div>
      </Modal>
    </div>
  );
}
