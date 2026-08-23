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
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20 }}>Threat Library</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>Built-in automotive cybersecurity templates — use them as a starting point for your TARA.</p>
        </div>
        {project && (
          <div className="row" style={{ alignItems: "center" }}>
            <span className="small muted">Add to item:</span>
            <Select style={{ width: 220 }} value={effectiveTarget} onChange={(e) => setTargetItem(e.target.value)}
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
          <div className="row" style={{ marginBottom: 12 }}>
            <div className="row" style={{ flex: 1, position: "relative" }}>
              <IconSearch size={16} style={{ position: "absolute", left: 10, color: "var(--text-tertiary)" }} />
              <input className="input" style={{ paddingLeft: 32 }} placeholder="Search assets (e.g. gateway, telematics, charging…)" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Pill tone="accent">{filtered.length} template{filtered.length === 1 ? "" : "s"}</Pill>
          </div>

          <div className="lib-grid">
            {filtered.map((t) => {
              const open = expanded.has(t.name);
              return (
                <Card key={t.name} className="lib-card">
                  <div className="card-head" style={{ cursor: "pointer" }} onClick={() => toggle(t.name)}>
                    <div>
                      <div className="card-title">{t.name}</div>
                      <div className="card-subtitle">{t.description}</div>
                    </div>
                    {open ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                  </div>
                  <div className="row row-wrap" style={{ marginBottom: open ? 10 : 0 }}>
                    {t.securityProperties.map((sp) => <Pill key={sp} tone="accent">{SEC_PROP_LABELS[sp]}</Pill>)}
                  </div>
                  {open && (
                    <>
                      <div className="small muted" style={{ marginBottom: 6 }}>{t.damage.length} damage scenario(s) · {t.threats.length} threat scenario(s)</div>
                      <div className="threat-list">
                        {t.threats.map((th) => (
                          <div key={th.title} className="lib-threat">
                            <div className="row" style={{ gap: 7, flexWrap: "wrap" }}>
                              <b style={{ fontSize: 12.5 }}>{th.title}</b>
                              <StridePill stride={th.stride} />
                            </div>
                            <div className="muted small" style={{ marginTop: 4 }}>{th.description}</div>
                            <div className="muted-2 small" style={{ marginTop: 4 }}>
                              {th.attackPaths.length} attack path{th.attackPaths.length === 1 ? "" : "s"} · {th.mitigations.length} mitigation{th.mitigations.length === 1 ? "" : "s"}
                            </div>
                          </div>
                        ))}
                      </div>
                      <Button
                        size="sm" variant="accent" icon={<IconPlus size={14} />}
                        style={{ marginTop: 10 }}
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
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {GENERIC_MITIGATIONS.map((m) => <li key={m} style={{ margin: "3px 0" }}>{m}</li>)}
            </ul>
          </Card>
          <div className="grid-2">
            {(Object.keys(STRIDE_MITIGATIONS) as StrideCat[]).map((s) => (
              <Card key={s} title={<span>{STRIDE_LABELS[s]}</span>}>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {STRIDE_MITIGATIONS[s].map((m) => <li key={m} style={{ margin: "3px 0", fontSize: 13 }}>{m}</li>)}
                </ul>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
