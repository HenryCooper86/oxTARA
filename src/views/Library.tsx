// Threat library: built-in automotive asset templates + mitigation catalog
import React, { useState } from "react";
import { ASSET_TEMPLATES, STRIDE_MITIGATIONS, GENERIC_MITIGATIONS } from "../lib/catalog";
import { draftAsset } from "../lib/catalog";
import { useApp } from "../lib/store";
import { Button, Card, Pill, Select, StridePill, Tabs } from "../components/ui";
import { IconChevronDown, IconChevronRight, IconPlus, IconSearch, IconShield } from "../components/icons";
import { SEC_PROP_LABELS, STRIDE_LABELS } from "../lib/engine";
import type { StrideCat } from "../lib/types";

export function Library() {
  const app = useApp();
  const [tab, setTab] = useState("assets");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [targetItem, setTargetItem] = useState<string>("");

  const project = app.current;
  const items = project?.items ?? [];
  const effectiveTarget = targetItem || items[0]?.id || "";

  const toggle = (name: string) => {
    setExpanded((s) => { const n = new Set(s); n.has(name) ? n.delete(name) : n.add(name); return n; });
  };

  const filtered = ASSET_TEMPLATES.filter((t) =>
    !query.trim() || (t.name + " " + t.description).toLowerCase().includes(query.toLowerCase()),
  );

  const addToProject = (tpl: (typeof ASSET_TEMPLATES)[number]) => {
    if (!project) { app.toast("Open a project first", "error"); return; }
    if (!effectiveTarget) { app.toast("Add an item to the project first", "error"); return; }
    const a = draftAsset(tpl.name, tpl.description);
    app.mutateProject((p) => {
      const it = p.items.find((i) => i.id === effectiveTarget);
      if (it) it.assets.push(a);
    });
    app.toast(`"${tpl.name}" added as an asset`, "success");
  };

  return (
    <div>
      <div className="library-titlebar">
        <div>
          <h1>Threat Library</h1>
          <p className="muted">Built-in automotive cybersecurity templates — use them as a starting point for your TARA.</p>
        </div>
        {project && (
          <div className="row">
            <span className="small muted">Add to item:</span>
            <Select className="library-target-select" value={effectiveTarget} onChange={(e) => setTargetItem(e.target.value)}
              options={items.map((i) => ({ value: i.id, label: i.name }))} />
          </div>
        )}
      </div>

      <Tabs
        tabs={[
          { id: "assets", label: "Asset templates" },
          { id: "mitigations", label: "Mitigation catalog" },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === "assets" && (
        <>
          <div className="row mb">
            <div className="row library-search-row">
              <IconSearch size={16} className="library-search-icon" />
              <input className="input library-search-input" placeholder="Search assets (e.g. gateway, telematics, charging…)" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Pill tone="accent">{filtered.length} template{filtered.length === 1 ? "" : "s"}</Pill>
          </div>

          <div className="lib-grid">
            {filtered.map((t) => {
              const open = expanded.has(t.name);
              return (
                <Card key={t.name} className="lib-card">
                  <div className="card-head card-head-clickable" onClick={() => toggle(t.name)}>
                    <div>
                      <div className="card-title">{t.name}</div>
                      <div className="card-subtitle">{t.description}</div>
                    </div>
                    {open ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                  </div>
                  {/* marginBottom depends on `open` state — data-driven, stays inline */}
                  <div className="row row-wrap" style={{ marginBottom: open ? 10 : 0 }}>
                    {t.securityProperties.map((sp) => <Pill key={sp} tone="accent">{SEC_PROP_LABELS[sp]}</Pill>)}
                  </div>
                  {open && (
                    <>
                      <div className="small muted mb-6">{t.damage.length} damage scenario(s) · {t.threats.length} threat scenario(s)</div>
                      <div className="threat-list">
                        {t.threats.map((th) => (
                          <div key={th.title} className="lib-threat">
                            <div className="row row-wrap gap-7">
                              <b className="fs-xs">{th.title}</b>
                              <StridePill stride={th.stride} />
                            </div>
                            <div className="muted small mt-4">{th.description}</div>
                            <div className="muted-2 small mt-4">
                              {th.attackPaths.length} attack path{th.attackPaths.length === 1 ? "" : "s"} · {th.mitigations.length} mitigation{th.mitigations.length === 1 ? "" : "s"}
                            </div>
                          </div>
                        ))}
                      </div>
                      <Button
                        size="sm" variant="accent" icon={<IconPlus size={14} />}
                        className="mt-10"
                        disabled={!project}
                        title={!project ? "Open a project first" : undefined}
                        onClick={() => addToProject(t)}
                      >
                        Add to project
                      </Button>
                    </>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}

      {tab === "mitigations" && (
        <div className="col">
          <Card title="General automotive security controls">
            <ul className="mitigation-ul">
              {GENERIC_MITIGATIONS.map((m) => <li key={m} className="mitigation-li">{m}</li>)}
            </ul>
          </Card>
          <div className="grid-2">
            {(Object.keys(STRIDE_MITIGATIONS) as StrideCat[]).map((s) => (
              <Card key={s} title={<span>{STRIDE_LABELS[s]}</span>}>
                <ul className="mitigation-ul">
                  {STRIDE_MITIGATIONS[s].map((m) => <li key={m} className="mitigation-li fs-sm">{m}</li>)}
                </ul>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
