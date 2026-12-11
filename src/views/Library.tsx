import { tabPanelProps } from "../lib/tab-navigation";
// Threat library: built-in automotive asset templates + vendor platform packs + mitigation catalog
import React, { useId, useMemo, useState } from "react";
import { ASSET_TEMPLATES, STRIDE_MITIGATIONS, GENERIC_MITIGATIONS } from "../lib/catalog";
import { draftAsset, draftAssetFromTemplate } from "../lib/catalog";
import type { AssetTemplate } from "../lib/catalog";
import { PLATFORM_PACKS, applyArchitectureTemplate, linkAssetIntoArchitecture, platformBomRef, seedPlatformBom } from "../lib/platform-catalog";
import type { ArchitectureTemplate, PlatformPack } from "../lib/platform-catalog";
import { governanceMemberCan } from "../lib/governance";
import { createControlByTitle, normalizeControlTitle } from "../lib/controls";
import { controlSearchHit } from "../lib/search";
import type { LibraryControl } from "../lib/control-library";
import { useApp } from "../lib/store-context";
import { Button, Card, Pill, Select, StridePill, Tabs } from "../components/ui";
import { IconChevronDown, IconChevronRight, IconPlus, IconSearch, IconShield } from "../components/icons";
import { SEC_PROP_LABELS, STRIDE_LABELS } from "../lib/engine";
import type { Control, StrideCat } from "../lib/types";
import { EngineeringWorkflowGuide } from "../components/EngineeringWorkflowGuide";
import { confirmAction } from "../lib/confirm";

function TemplateGrid({ templates, idPrefix, expanded, toggle, onAdd, disabled, disabledTitle }: {
  templates: AssetTemplate[];
  idPrefix: string;
  expanded: Set<string>;
  toggle: (name: string) => void;
  onAdd: (tpl: AssetTemplate) => void;
  disabled: boolean;
  disabledTitle?: string;
}) {
  return (
    <div className="lib-grid">
      {templates.map((t, i) => {
        const open = expanded.has(t.name);
        return (
          <Card key={t.name} className="lib-card">
            <button type="button" className="card-head library-card-toggle" aria-expanded={open} aria-controls={`${idPrefix}-${i}`} onClick={() => toggle(t.name)}>
              <span>
                <span className="card-title">{t.name}</span>
                <span className="card-subtitle">{t.description}</span>
              </span>
              {open ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
            </button>
            <div className={`row row-wrap ${open ? "mb-10" : ""}`}>
              {t.securityProperties.map((sp) => <Pill key={sp}>{SEC_PROP_LABELS[sp]}</Pill>)}
            </div>
            <div id={`${idPrefix}-${i}`} hidden={!open}>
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
                    disabled={disabled}
                    title={disabledTitle}
                    onClick={() => onAdd(t)}
                  >
                    Add to project
                  </Button>
                </>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export function Library() {
  const tabPanelId = useId();
  const app = useApp();
  const [tab, setTab] = useState("assets");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [targetItem, setTargetItem] = useState<string>("");

  const project = app.current;
  const controlsByTitle = useMemo(() => {
    const index = new Map<string, Control>();
    if (tab !== "controls") return index;
    for (const control of project?.controls ?? []) {
      const key = normalizeControlTitle(control.title);
      if (!index.has(key)) index.set(key, control);
    }
    return index;
  }, [tab, project?.controls]);
  const items = project?.items ?? [];
  const effectiveTarget = items.find((item) => item.id === targetItem)?.id || items[0]?.id || "";

  const toggle = (name: string) => {
    setExpanded((s) => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n; });
  };

  const filtered = ASSET_TEMPLATES.filter((t) =>
    !query.trim() || (t.name + " " + t.description).toLowerCase().includes(query.trim().toLowerCase()),
  );

  const matchesQuery = (text: string) =>
    !query.trim() || text.toLowerCase().includes(query.trim().toLowerCase());
  const filteredPacks = PLATFORM_PACKS
    .map((pack) => ({
      ...pack,
      templates: pack.templates.filter((t) => matchesQuery(t.name + " " + t.description)),
      architectures: pack.architectures.filter((t) => matchesQuery(t.name + " " + t.description)),
    }))
    .filter((pack) => pack.templates.length > 0 || pack.architectures.length > 0);
  // Count templates AND architecture starters: `filteredPacks` keeps a pack
  // when either matches, so a templates-only count here desyncs the pill and
  // the empty state from what the list below actually renders.
  const filteredPackCount = filteredPacks.reduce((sum, pack) => sum + pack.templates.length + pack.architectures.length, 0);

  const addToProject = (tpl: (typeof ASSET_TEMPLATES)[number]) => {
    if (!project) { app.toast("Open a project first", "error"); return; }
    if (!effectiveTarget) { app.toast("Add an item to the project first", "error"); return; }
    const a = draftAsset(tpl.name, tpl.description);
    app.mutateProject((p) => {
      const it = p.items.find((i) => i.id === effectiveTarget);
      if (it) it.assets.push(a);
    }, "Add asset from library");
    app.toast(`"${tpl.name}" added as an asset`, "success");
  };

  const addPlatformToProject = (tpl: AssetTemplate) => {
    if (!project) { app.toast("Open a project first", "error"); return; }
    if (!effectiveTarget) { app.toast("Add an item to the project first", "error"); return; }
    const a = draftAssetFromTemplate(tpl);
    let linkedElements = 0;
    app.mutateProject((p) => {
      const it = p.items.find((i) => i.id === effectiveTarget);
      if (it) it.assets.push(a);
      if (p.architecture && p.architecture.elements.length > 0) {
        const { architecture, linked } = linkAssetIntoArchitecture(p.architecture, tpl.name, a.id);
        if (linked > 0) { p.architecture = architecture; linkedElements = linked; }
      }
    }, "Add asset from platform pack");
    app.toast(`"${tpl.name}" added as an asset${linkedElements ? ` · ${linkedElements} diagram element${linkedElements === 1 ? "" : "s"} linked` : ""}`, "success");
  };

  const addLibraryControl = (entry: LibraryControl) => {
    if (!project) { app.toast("Open a project first", "error"); return; }
    let added = false;
    app.mutateProject(p => {
      const created = createControlByTitle(p, entry.title);
      if (created) {
        created.description = entry.description;
        added = true;
      }
    }, "Add control from library");
    if (added) app.toast(`"${entry.title}" added as a proposed control`, "success");
  };

  const addDisabled = !project || !effectiveTarget;
  const addDisabledTitle = !project ? "Open an analysis first" : !effectiveTarget ? "Define a system boundary first" : undefined;

  const applyStarter = async (starter: ArchitectureTemplate) => {
    if (!project) { app.toast("Open a project first", "error"); return; }
    const existing = project.architecture ?? { elements: [], flows: [] };
    if (existing.elements.length > 0) {
      const confirmed = await confirmAction({
        title: "Replace diagram?",
        message: `Replace this analysis's diagram (${existing.elements.length} elements · ${existing.flows.length} flows) with the "${starter.name}" starter? Elements and flows are replaced; your TARA records are untouched.`,
        confirmLabel: "Replace diagram",
      });
      if (!confirmed) return;
    }
    const resolveAssetId = (assetTemplateName: string) =>
      project.items.flatMap((item) => item.assets).find((asset) => asset.name === assetTemplateName)?.id;
    const architecture = applyArchitectureTemplate(starter, resolveAssetId);
    const linked = architecture.elements.filter((element) => element.assetId).length;
    app.mutateProject((p) => {
      p.architecture = architecture;
    }, `Apply ${starter.name} starter`);
    app.toast(`"${starter.name}" applied as the analysis diagram${linked ? ` · ${linked} element${linked === 1 ? "" : "s"} linked to existing assets` : ""}`, "success");
  };

  const canManageBom = !!project?.governance
    && governanceMemberCan(project.governance, project.governance.activeMemberId, "manageInventory");
  const bomDisabled = !project || !canManageBom;
  const bomDisabledTitle = !project
    ? "Open an analysis first"
    : !canManageBom ? "The active governance role cannot manage the product inventory" : undefined;

  const seedPackBom = (pack: PlatformPack) => {
    if (!project) { app.toast("Open a project first", "error"); return; }
    const present = new Set((project.continuousAssurance?.components ?? []).map((component) => component.bomRef));
    const skipped = pack.bomPreset.filter((entry) => present.has(platformBomRef(pack.id, entry.name))).length;
    const added = pack.bomPreset.length - skipped;
    try {
      const committed = app.commitContinuousAssurance((current) =>
        seedPlatformBom(current, pack, current.governance?.activeMemberId).project, project.id);
      if (!committed) {
        app.toast("BOM was not updated. The project is busy or no longer open.", "error");
        return;
      }
      app.toast(added === 0
        ? `${pack.vendor} BOM entries are already in this analysis`
        : `${added} ${pack.vendor} component${added === 1 ? "" : "s"} added to the product BOM${skipped ? ` · ${skipped} already present` : ""}`, "success");
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
    }
  };

  return (
    <div className="library-page">
      <div className="library-titlebar">
        <div>
          <span className="section-kicker">Built-in guidance</span>
          <h1>Guidance</h1>
          <p className="muted">Find your engineering workflow, explore threats and controls, and bring relevant templates into your analysis.</p>
        </div>
        {items.length > 0 && (
          <div className="row">
            <span className="small muted">Add to item:</span>
            <Select aria-label="Target item" className="library-target-select" value={effectiveTarget} onChange={(e) => setTargetItem(e.target.value)}
              options={items.map((i) => ({ value: i.id, label: i.name }))} />
          </div>
        )}
      </div>

      <EngineeringWorkflowGuide />

      <Tabs
          panelId={tabPanelId} label="Engineering library sections"
        tabs={[
          { id: "assets", label: "Asset templates" },
          { id: "platforms", label: "Platform packs" },
          { id: "controls", label: "Control library" },
          { id: "mitigations", label: "Mitigation catalog" },
        ]}
        active={tab}
        onChange={setTab}
      />

      <div {...tabPanelProps(tabPanelId, tab)}>
      {tab === "assets" && (
        <>
          {(!project || !effectiveTarget) && (
            <div className="library-context-note">
              <IconShield size={17} />
              <span>{!project ? "Browse freely. Open an analysis to add templates to your assessment." : "Define a system boundary before adding asset templates."}</span>
              <Button variant="ghost" size="sm" onClick={() => app.setView(project ? "tara" : "dashboard")}>
                {project ? "Define system boundary" : "Go to analyses"}
              </Button>
            </div>
          )}
          <div className="row mb">
            <div className="row library-search-row">
              <IconSearch size={16} className="library-search-icon" />
              <input className="input library-search-input" aria-label="Search asset templates" type="search" placeholder="Search assets (e.g. gateway, telematics, charging…)" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Pill tone="accent">{filtered.length} template{filtered.length === 1 ? "" : "s"}</Pill>
          </div>

          {filtered.length === 0 && (
            <div className="library-empty" role="status">
              <IconSearch size={28} />
              <h2>No matching templates</h2>
              <p>Try a component such as gateway, telematics, or charging.</p>
              <Button variant="subtle" onClick={() => setQuery("")}>Clear search</Button>
            </div>
          )}
          <TemplateGrid templates={filtered} idPrefix="template" expanded={expanded} toggle={toggle} onAdd={addToProject} disabled={addDisabled} disabledTitle={addDisabledTitle} />
        </>
      )}

      {tab === "platforms" && (
        <>
          <div className="library-context-note">
            <IconShield size={17} />
            <span>Vendor platform packs are added explicitly — they never feed automatic suggestions. Facts follow public vendor material; ratings are analyst-adjustable defaults.</span>
          </div>
          {(!project || !effectiveTarget) && (
            <div className="library-context-note">
              <IconShield size={17} />
              <span>{!project ? "Browse freely. Open an analysis to add templates to your assessment." : "Define a system boundary before adding asset templates."}</span>
              <Button variant="ghost" size="sm" onClick={() => app.setView(project ? "tara" : "dashboard")}>
                {project ? "Define system boundary" : "Go to analyses"}
              </Button>
            </div>
          )}
          <div className="row mb">
            <div className="row library-search-row">
              <IconSearch size={16} className="library-search-icon" />
              <input className="input library-search-input" aria-label="Search platform packs" type="search" placeholder="Search platforms (e.g. journey, RDK, toolchain, teleoperation…)" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Pill tone="accent">{filteredPackCount} match{filteredPackCount === 1 ? "" : "es"}</Pill>
          </div>

          {filteredPacks.length === 0 && (
            <div className="library-empty" role="status">
              <IconSearch size={28} />
              <h2>No matching platform packs</h2>
              <p>Try a platform keyword such as journey, RDK, toolchain, or teleoperation.</p>
              <Button variant="subtle" onClick={() => setQuery("")}>Clear search</Button>
            </div>
          )}
          {filteredPacks.map((pack) => (
            <div key={pack.id} className="mb-10">
              <div className="row row-wrap gap-7 mb-6">
                <b className="fs-xs">{pack.vendor}</b>
                <span className="muted small">{pack.blurb}</span>
              </div>
              {/* ids must be pack-scoped: `TemplateGrid` builds them from the
                  local index, so a shared prefix duplicates ids across packs
                  and breaks every toggle's aria-controls target. */}
              <TemplateGrid templates={pack.templates} idPrefix={`platform-template-${pack.id}`} expanded={expanded} toggle={toggle} onAdd={addPlatformToProject} disabled={addDisabled} disabledTitle={addDisabledTitle} />
              {pack.architectures.length > 0 && (
                <>
                  <div className="row row-wrap gap-7 mt-10 mb-6">
                    <b className="fs-xs">Architecture starters</b>
                    <span className="muted small">Complete diagrams to start from — boundary crossings are left honestly unauthenticated where the protocol is.</span>
                  </div>
                  <div className="lib-grid">
                    {pack.architectures.map((starter) => {
                      const isCurrentSource = project?.architecture?.template?.id === starter.id;
                      return (
                        <Card key={starter.id} className="lib-card">
                          <div className="card-head">
                            <span>
                              <span className="card-title">{starter.name}</span>
                              <span className="card-subtitle">{starter.description}</span>
                            </span>
                          </div>
                          <div className="row row-wrap gap-7">
                            <Pill>{starter.elements.length} elements</Pill>
                            <Pill>{starter.flows.length} flows</Pill>
                            {isCurrentSource && <Pill tone="accent">Current diagram source</Pill>}
                          </div>
                          <Button
                            size="sm" variant="accent"
                            className="mt-10"
                            disabled={!project}
                            title={!project ? "Open an analysis first" : undefined}
                            onClick={() => applyStarter(starter)}
                          >
                            Apply to analysis
                          </Button>
                        </Card>
                      );
                    })}
                  </div>
                </>
              )}
              {pack.bomPreset.length > 0 && (
                <>
                  <div className="row row-wrap gap-7 mt-10 mb-6">
                    <b className="fs-xs">Bill of materials</b>
                    <span className="muted small">Supplier-attributed inventory entries. Versions ship unpinned — pin the deployed release and package URL per entry; advisory monitors query components once a package URL is set.</span>
                  </div>
                  <Card className="lib-card">
                    <div className="card-head">
                      <span>
                        <span className="card-title">{pack.vendor} platform stack</span>
                        <span className="card-subtitle">{pack.bomPreset.map((entry) => entry.name).join(" · ")}</span>
                      </span>
                    </div>
                    <Button
                      size="sm" variant="accent"
                      className="mt-10"
                      disabled={bomDisabled}
                      title={bomDisabledTitle}
                      onClick={() => seedPackBom(pack)}
                    >
                      Seed {pack.bomPreset.length} components
                    </Button>
                  </Card>
                </>
              )}
            </div>
          ))}
        </>
      )}

      {tab === "controls" && (
        <>
          <div className="library-context-note">
            <IconShield size={17} />
            <span>Controls saved on this device. Add a proposed control to the open analysis, or open its existing record to review the status and owner.</span>
          </div>
          <div className="row mb">
            <div className="row library-search-row">
              <IconSearch size={16} className="library-search-icon" />
              <input className="input library-search-input" aria-label="Search control library" type="search" placeholder="Search saved controls…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Pill tone="accent">{app.controlLibrary.length} saved</Pill>
          </div>
          {app.controlLibrary.length === 0 && (
            <div className="library-empty" role="status">
              <IconShield size={28} />
              <h2>No saved controls yet</h2>
              <p>Open any analysis's controls register and use "Save to library" on a control worth reusing.</p>
            </div>
          )}
          <div className="lib-grid">
            {app.controlLibrary
              .filter((entry) => !query.trim() || (entry.title + " " + (entry.description ?? "")).toLowerCase().includes(query.trim().toLowerCase()))
              .map(entry => {
                const existing = controlsByTitle.get(normalizeControlTitle(entry.title));
                return <Card key={entry.title} className="lib-card">
                  <div className="card-head">
                    <span>
                      <span className="card-title">{entry.title}</span>
                      <span className="card-subtitle">{entry.description ?? "No description recorded."}</span>
                    </span>
                  </div>
                  <div className="row row-wrap gap-7">
                    {entry.savedFrom && <Pill>from {entry.savedFrom}</Pill>}
                  </div>
                  <div className="row gap-8 mt-10">
                    <Button
                      size="sm" variant="accent"
                      disabled={!project}
                      title={!project ? "Open an analysis first" : undefined}
                      onClick={() => {
                        if (existing && project) {
                          app.setPendingSelection(controlSearchHit(project, existing));
                          app.setView("tara");
                        } else addLibraryControl(entry);
                      }}
                    >
                      {existing ? "Open control" : "Add to analysis"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => app.removeControlFromLibrary(entry.title)}>Remove</Button>
                  </div>
                </Card>;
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
    </div>
  );
}
