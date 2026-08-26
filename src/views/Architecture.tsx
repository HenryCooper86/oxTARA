import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArchitectureCanvas, type ArchitectureSelection } from "../components/ArchitectureCanvas";
import { CanvasCommandBar, CanvasRail, CanvasStatusBar, TaraCanvasWorkspace } from "../components/canvas";
import { NODE_HEIGHT, NODE_WIDTH } from "../lib/canvas-geometry";
import type { Viewport } from "../lib/canvas-viewport";
import { buildThreatIndex, DEFAULT_LENS, type OverlayLens, type OverlayMode } from "../lib/canvas-overlays";
import { traceSummary, traceToElement, type AttackTrace } from "../lib/attack-trace";
import { materializeRegions, membershipFor, resolveRegions } from "../lib/canvas-boundaries";
import { useApp } from "../lib/store";
import { getArchitecture, uid } from "../lib/engine";
import {
  importedArchitectureThreatsByIdentity,
  syncArchitectureThreat,
  type ImportedArchitectureThreatRef,
} from "../lib/architecture-threats";
import {
  ARCH_ELEMENT_SUGGESTIONS,
  AUTOMOTIVE_RULE_PACK,
  BOUNDARY_SUGGESTIONS,
  PROTOCOL_SUGGESTIONS,
  elementKindFor,
  flowSecurityCoverage,
  generatedThreatIdentity,
  generateThreatsFromArchitecture,
  validateArchitecture,
  type GeneratedThreat,
  type ModelMessage,
} from "../lib/dfd";
import type {
  ArchElement,
  Architecture as ArchitectureModel,
  CanvasPosition,
  DataFlow,
  ElementKind,
  ElementSecurityProfile,
  FlowSecurityProfile,
  StrideCat,
  TrustBoundaryRegion,
} from "../lib/types";
import {
  Button,
  EmptyState,
  Field,
  IconBtn,
  Modal,
  Pill,
  RiskPill,
  Select,
  StridePill,
  TagInput,
  TextArea,
  TextInput,
  Toggle,
} from "../components/ui";
import {
  IconBrain,
  IconCar,
  IconCheck,
  IconEdit,
  IconFile,
  IconFlow,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShield,
  IconTrash,
  IconWarning,
} from "../components/icons";
import {
  DEFAULT_CANVAS_PREFERENCES,
  loadCanvasPreferences,
  saveCanvasPreferences,
  type CanvasRailTab,
  type CanvasWorkspacePreferences,
  type TaraCanvasLens,
} from "../lib/tara-canvas";

type ArchitectureMode = "design" | "analyze";

const SYSTEM_LENSES: ReadonlySet<TaraCanvasLens> = new Set(["system"]);
const SYSTEM_RAIL_TABS: ReadonlySet<CanvasRailTab> = new Set(["add", "outline", "layers"]);

const KIND_LABELS: Record<ElementKind, string> = {
  process: "Process / ECU",
  dataStore: "Data store",
  externalInteractor: "External interactor",
  trustBoundary: "Trust boundary",
};

const PRIORITY_RV: Record<GeneratedThreat["priority"], 1 | 2 | 3 | 4 | 5> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  informational: 1,
};

const STRIDE_OPTIONS: Array<{ value: "all" | StrideCat; label: string }> = [
  { value: "all", label: "All STRIDE" },
  { value: "spoofing", label: "Spoofing" },
  { value: "tampering", label: "Tampering" },
  { value: "repudiation", label: "Repudiation" },
  { value: "informationDisclosure", label: "Information disclosure" },
  { value: "denialOfService", label: "Denial of service" },
  { value: "elevationOfPrivilege", label: "Elevation of privilege" },
];

function kindIcon(kind: ElementKind) {
  if (kind === "dataStore") return <IconFile size={15} />;
  if (kind === "externalInteractor") return <IconFlow size={15} />;
  if (kind === "trustBoundary") return <IconShield size={15} />;
  return <IconCar size={15} />;
}

function initialPosition(index: number): CanvasPosition {
  const column = index % 4;
  const row = Math.floor(index / 4) % 2;
  return { x: 54 + column * 236, y: 120 + row * 210 };
}

export function architectureSelectionCount(
  selection: ArchitectureSelection,
  multi: string[],
  exists: (selection: Exclude<ArchitectureSelection, null>) => boolean = () => true,
): number {
  const selected = new Set(
    multi
      .map((id) => ({ kind: "element" as const, id }))
      .filter(exists)
      .map(({ id }) => `element:${id}`),
  );
  if (selection && exists(selection)) selected.add(`${selection.kind}:${selection.id}`);
  return selected.size;
}

export function canvasValidationLabel(errorCount: number, warningCount: number): string {
  if (!errorCount && !warningCount) return "Model valid";
  const labels: string[] = [];
  if (errorCount) labels.push(`${errorCount} error${errorCount === 1 ? "" : "s"}`);
  if (warningCount) labels.push(`${warningCount} warning${warningCount === 1 ? "" : "s"}`);
  return labels.join(" · ");
}

function defaultCanvasPreferences(): CanvasWorkspacePreferences {
  return { ...DEFAULT_CANVAS_PREFERENCES, viewport: { ...DEFAULT_CANVAS_PREFERENCES.viewport } };
}

function systemCanvasPreferences(projectId: string): CanvasWorkspacePreferences {
  if (typeof window === "undefined") return defaultCanvasPreferences();
  const stored = loadCanvasPreferences(window.localStorage, projectId);
  return {
    ...stored,
    lens: "system",
    railTab: stored.railTab === "savedViews" ? "add" : stored.railTab,
  };
}

function StencilPalette({ architecture, onAdd }: {
  architecture: ArchitectureModel;
  onAdd: (name: string, kind: ElementKind) => void;
}) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const suggestions = ARCH_ELEMENT_SUGGESTIONS.filter((suggestion) =>
    !normalized || suggestion.name.toLowerCase().includes(normalized) || KIND_LABELS[suggestion.kind].toLowerCase().includes(normalized),
  );
  const existingNames = new Set(architecture.elements.map((element) => element.name.toLowerCase()));

  return (
    <aside className="architecture-stencils" aria-label="Automotive stencil palette">
      <div className="architecture-panel-head">
        <div><b>Automotive stencils</b><span>Drag-ready building blocks</span></div>
      </div>
      <label className="architecture-search">
        <IconSearch size={14} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find ECU, store, actor…" />
      </label>
      <div className="architecture-stencil-list">
        {suggestions.map((suggestion) => (
          <button
            type="button"
            key={`${suggestion.kind}-${suggestion.name}`}
            onClick={() => onAdd(suggestion.name, suggestion.kind)}
            className="architecture-stencil"
            disabled={existingNames.has(suggestion.name.toLowerCase())}
            title={existingNames.has(suggestion.name.toLowerCase()) ? "Already on this diagram" : `Add ${suggestion.name}`}
          >
            <span>{kindIcon(suggestion.kind)}</span>
            <span><b>{suggestion.name}</b><small>{KIND_LABELS[suggestion.kind]}</small></span>
            <IconPlus size={13} />
          </button>
        ))}
      </div>
    </aside>
  );
}

// Overlay picker plus the two lens dimensions. The lens selects appear only
// for the risk overlay: they narrow which threats count toward a colour, and
// coverage counts elements rather than threats, so they would silently do
// nothing there.
function OverlayControls({ overlay, lens, onOverlay, onLens }: {
  overlay: OverlayMode;
  lens: OverlayLens;
  onOverlay: (mode: OverlayMode) => void;
  onLens: (lens: OverlayLens) => void;
}) {
  return (
    <div className="architecture-overlay-controls">
      <div className="seg" role="group" aria-label="Diagram overlay">
        {(["none", "risk", "coverage"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            className={overlay === mode ? "active" : ""}
            aria-pressed={overlay === mode}
            onClick={() => onOverlay(mode)}
          >
            {mode === "none" ? "Plain" : mode === "risk" ? "Risk" : "Coverage"}
          </button>
        ))}
      </div>
      {overlay === "risk" ? (
        <>
          <Select
            aria-label="Filter the overlay by STRIDE category"
            value={lens.stride}
            onChange={(event) => onLens({ ...lens, stride: event.target.value as OverlayLens["stride"] })}
            options={STRIDE_OPTIONS}
          />
          <Select
            aria-label="Filter the overlay by threat state"
            value={lens.focus}
            onChange={(event) => onLens({ ...lens, focus: event.target.value as OverlayLens["focus"] })}
            options={[
              { value: "all", label: "All threats" },
              { value: "unacceptable", label: "Unacceptable risk" },
              { value: "unmitigated", label: "Still open" },
            ]}
          />
        </>
      ) : null}
    </div>
  );
}

function SecurityFact({ label, checked }: { label: string; checked: boolean }) {
  return <span className={checked ? "security-fact is-covered" : "security-fact"}>{checked ? <IconCheck size={12} /> : <IconWarning size={12} />}{label}</span>;
}

function SelectionInspector({ architecture, selection, onEdit, onDelete, onRenameBoundary, onDeleteBoundary, trace, onTrace }: {
  architecture: ArchitectureModel;
  selection: ArchitectureSelection;
  onEdit: (selection: Exclude<ArchitectureSelection, null>) => void;
  onDelete: (selection: Exclude<ArchitectureSelection, null>) => void;
  onRenameBoundary: (id: string, name: string) => void;
  onDeleteBoundary: (id: string) => void;
  trace: AttackTrace | null;
  onTrace: (elementId: string | null) => void;
}) {
  const element = selection?.kind === "element" ? architecture.elements.find((entry) => entry.id === selection.id) : undefined;
  const flow = selection?.kind === "flow" ? architecture.flows.find((entry) => entry.id === selection.id) : undefined;

  if (element) {
    const security = element.security ?? {};
    return (
      <aside className="architecture-inspector">
        <div className="architecture-panel-head">
          <div><span>Element properties</span><b>{element.name}</b></div>
          <div className="row"><IconBtn icon={<IconEdit size={14} />} title="Edit element" onClick={() => onEdit(selection!)} /><IconBtn danger icon={<IconTrash size={14} />} title="Delete element" onClick={() => onDelete(selection!)} /></div>
        </div>
        <div className="architecture-inspector-kind">{kindIcon(element.kind)}<span><b>{KIND_LABELS[element.kind]}</b><small>{element.description || "No description"}</small></span></div>
        <div className="architecture-inspector-section"><span>Trust zones</span><div className="row-wrap">{element.boundaries.length ? element.boundaries.map((boundary) => <Pill key={boundary}>{boundary}</Pill>) : <em>No boundary assigned</em>}</div></div>
        <div className="architecture-inspector-section">
          <span>Security profile</span>
          <div className="security-facts">
            <SecurityFact label="Authenticated" checked={Boolean(security.authenticated)} />
            <SecurityFact label="Authorization" checked={Boolean(security.authorization)} />
            <SecurityFact label="Secure boot" checked={Boolean(security.secureBoot)} />
            <SecurityFact label="Audit logging" checked={Boolean(security.auditLogging)} />
            {element.kind === "dataStore" ? <SecurityFact label="Encrypted at rest" checked={Boolean(security.encryptedAtRest)} /> : null}
          </div>
        </div>
        {security.outOfScope ? <div className="architecture-scope-note"><IconWarning size={14} /><span><b>Out of scope</b>{security.outOfScopeReason || "No rationale recorded"}</span></div> : null}
        <div className="architecture-inspector-section">
          <span>Attack route</span>
          {trace && trace.targetId === element.id ? (
            <>
              <div className="architecture-route-steps">
                {trace.steps.map((step, index) => {
                  const via = step.viaFlowId ? architecture.flows.find((flow) => flow.id === step.viaFlowId) : undefined;
                  const node = architecture.elements.find((entry) => entry.id === step.elementId);
                  return (
                    <div className="architecture-route-step" key={step.elementId}>
                      <b>{index + 1}</b>
                      <span>{node?.name ?? step.elementId}</span>
                      {via ? <small>via {via.name || via.protocol}</small> : <small>entry point</small>}
                    </div>
                  );
                })}
              </div>
              <small>{traceSummary(architecture, trace)}</small>
              {/* Said plainly, because it is the difference between evidence
                  and a suggestion: no route in this product is authored. */}
              <p className="architecture-route-note">Derived from the modelled flows, following their direction. Not an authored attack path.</p>
              <Button size="sm" variant="ghost" onClick={() => onTrace(null)}>Clear route</Button>
            </>
          ) : (
            <Button size="sm" variant="subtle" icon={<IconSearch size={14} />} onClick={() => onTrace(element.id)}>Trace attack route here</Button>
          )}
        </div>
      </aside>
    );
  }

  if (flow) {
    const source = architecture.elements.find((element) => element.id === flow.sourceId)?.name ?? "Unknown source";
    const target = architecture.elements.find((element) => element.id === flow.targetId)?.name ?? "Unknown target";
    const coverage = flowSecurityCoverage(flow);
    return (
      <aside className="architecture-inspector">
        <div className="architecture-panel-head">
          <div><span>Flow properties</span><b>{flow.name || flow.protocol}</b></div>
          <div className="row"><IconBtn icon={<IconEdit size={14} />} title="Edit flow" onClick={() => onEdit(selection!)} /><IconBtn danger icon={<IconTrash size={14} />} title="Delete flow" onClick={() => onDelete(selection!)} /></div>
        </div>
        <div className="architecture-flow-route"><b>{source}</b><IconFlow size={15} /><b>{target}</b></div>
        <div className="architecture-inspector-grid"><div><span>Protocol</span><b>{flow.protocol || "Data"}</b></div><div><span>Boundary</span><b>{flow.crossesBoundary ? "Crosses zone" : "Same zone"}</b></div></div>
        <div className="architecture-inspector-section">
          <span>Control coverage · {coverage.protected}/{coverage.total}</span>
          <div className="architecture-coverage"><i style={{ width: `${Math.round((coverage.protected / coverage.total) * 100)}%` }} /></div>
          {coverage.missing.length ? <small>Missing: {coverage.missing.join(", ")}</small> : <small>All modeled controls are present.</small>}
        </div>
      </aside>
    );
  }

  if (selection?.kind === "boundary") {
    const positions = new Map<string, CanvasPosition>();
    architecture.elements.forEach((element, index) => positions.set(element.id, element.position ?? initialPosition(index)));
    const regions = resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT);
    const region = regions.find((entry) => entry.id === selection.id);
    if (region) {
      const members = architecture.elements.filter((element) => (element.boundaries ?? []).includes(region.name));
      return (
        <aside className="architecture-inspector">
          <div className="architecture-panel-head">
            <div><span>Trust boundary</span><b>{region.name}</b></div>
            <div className="row"><IconBtn danger icon={<IconTrash size={14} />} title="Delete trust boundary" onClick={() => onDeleteBoundary(region.id)} /></div>
          </div>
          <Field label="Zone name" hint="The name the rule pack matches on, and the one elements carry as their trust-zone tag.">
            <TextInput value={region.name} onChange={(event) => onRenameBoundary(region.id, event.target.value)} />
          </Field>
          <div className="architecture-inspector-grid">
            <div><span>Position</span><b>{Math.round(region.x)}, {Math.round(region.y)}</b></div>
            <div><span>Size</span><b>{Math.round(region.width)} × {Math.round(region.height)}</b></div>
          </div>
          <div className="architecture-inspector-section">
            <span>Contains · {members.length}</span>
            <div className="row-wrap">{members.length ? members.map((element) => <Pill key={element.id}>{element.name}</Pill>) : <em>Drag elements inside to include them</em>}</div>
          </div>
          <div className="architecture-inspector-section">
            <span>Editing</span>
            <small>Drag the label to move the zone, or its handles to resize. Alt+Arrow nudges it from the keyboard.</small>
          </div>
        </aside>
      );
    }
  }

  return (
    <aside className="architecture-inspector architecture-inspector-empty">
      <div className="architecture-panel-head"><div><b>Diagram inspector</b><span>Select a node, flow or zone</span></div></div>
      <IconShield size={28} />
      <b>{architecture.elements.length} elements · {architecture.flows.length} flows</b>
      <p>Choose an object on the canvas to inspect its trust zones and modeled controls.</p>
      <div className="architecture-rule-pack"><span>Active rule pack</span><b>{AUTOMOTIVE_RULE_PACK.manifest.name}</b><code>v{AUTOMOTIVE_RULE_PACK.manifest.version}</code></div>
    </aside>
  );
}

function ModelMessages({ messages, onSelect }: { messages: ModelMessage[]; onSelect: (selection: ArchitectureSelection) => void }) {
  return (
    <div className="architecture-messages">
      <div className="architecture-messages-head"><span><IconWarning size={14} /> Model messages</span><b>{messages.length || "Clear"}</b></div>
      {messages.length ? (
        <div className="architecture-message-list">
          {messages.slice(0, 5).map((message) => (
            <button key={message.id} type="button" onClick={() => message.entity && onSelect(message.entity)} disabled={!message.entity}>
              <span className={`message-dot message-${message.severity}`} />
              <span><b>{message.title}</b><small>{message.detail}</small></span>
            </button>
          ))}
        </div>
      ) : <div className="architecture-message-clear"><IconCheck size={14} /> No structural problems detected.</div>}
    </div>
  );
}

type ThreatImportState =
  | { kind: "candidate"; count: 0; versions: string[] }
  | { kind: "current" | "stale" | "duplicate"; count: number; versions: string[] };

function importStateFor(threat: GeneratedThreat, imported: Map<string, ImportedArchitectureThreatRef[]>): ThreatImportState {
  const matches = imported.get(generatedThreatIdentity(threat)) ?? [];
  if (!matches.length) return { kind: "candidate", count: 0, versions: [] };
  const versions = [...new Set(matches.map((match) => match.threat.architectureSource?.rulePackVersion).filter((version): version is string => Boolean(version)))];
  if (matches.length > 1) return { kind: "duplicate", count: matches.length, versions };
  return versions[0] === threat.rulePackVersion
    ? { kind: "current", count: 1, versions }
    : { kind: "stale", count: 1, versions };
}

function ThreatInspector({ threat, importState, canInsert, onInsert }: {
  threat: GeneratedThreat | null;
  importState: ThreatImportState;
  canInsert: boolean;
  onInsert: (threat: GeneratedThreat) => void;
}) {
  if (!threat) return <aside className="threat-inspector"><div className="architecture-inspector-empty"><IconBrain size={28} /><b>No generated threats</b><p>Add a connected interaction to run the automotive rule pack.</p></div></aside>;
  return (
    <aside className="threat-inspector">
      <div className="threat-inspector-head">
        <div className="row-wrap"><StridePill stride={threat.stride} /><RiskPill value={PRIORITY_RV[threat.priority]} /></div>
        <code>{threat.ruleId}</code>
      </div>
      <h3>{threat.title}</h3>
      <div className="threat-interaction"><IconFlow size={14} /><span>{threat.interaction.label}</span></div>
      <div className="threat-detail-block"><span>Why it was generated</span><p>{threat.description}</p></div>
      <div className="threat-detail-block"><span>Credible attack method</span><p>{threat.attackMethod}</p></div>
      <div className="threat-detail-block recommendation"><span>Recommended treatment</span><p>{threat.recommendation}</p></div>
      <div className="threat-rule-provenance"><span>Deterministic provenance</span><b>{threat.rulePackId} · v{threat.rulePackVersion}</b></div>
      {(importState.kind === "stale" || importState.kind === "duplicate") && (
        <div className="threat-version-warning"><IconWarning size={14} /><span><b>{importState.kind === "duplicate" ? `${importState.count} imported copies` : "Rule-pack update available"}</b><small>{importState.versions.length ? `Imported v${importState.versions.join(", v")} · current v${threat.rulePackVersion}` : `Current rule pack v${threat.rulePackVersion}`}</small></span></div>
      )}
      <Button
        variant={importState.kind === "current" ? "subtle" : "accent"}
        icon={importState.kind === "current" ? <IconCheck size={14} /> : importState.kind === "candidate" ? <IconPlus size={14} /> : <IconRefresh size={14} />}
        disabled={importState.kind === "current" || (importState.kind === "candidate" && !canInsert)}
        onClick={() => onInsert(threat)}
      >
        {importState.kind === "current" ? "Added to TARA" : importState.kind === "duplicate" ? `Update & consolidate ${importState.count}` : importState.kind === "stale" ? `Update to v${threat.rulePackVersion}` : "Add to TARA analysis"}
      </Button>
    </aside>
  );
}

export function Architecture() {
  const app = useApp();
  const project = app.current;
  const [mode, setMode] = useState<ArchitectureMode>("design");
  const [overlay, setOverlay] = useState<OverlayMode>("none");
  const [lens, setLens] = useState<OverlayLens>(DEFAULT_LENS);
  const [traceTargetId, setTraceTargetId] = useState<string | null>(null);
  const [multi, setMulti] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ mode: "element" | "flow"; initial?: ArchElement | DataFlow } | null>(null);
  const [selection, setSelection] = useState<ArchitectureSelection>(null);
  const [selectedThreatId, setSelectedThreatId] = useState<string | null>(null);
  const [targetItemId, setTargetItemId] = useState("");
  const [targetAssetId, setTargetAssetId] = useState("");
  const [threatSearch, setThreatSearch] = useState("");
  const [strideFilter, setStrideFilter] = useState<"all" | StrideCat>("all");
  const [focusMode, setFocusMode] = useState(false);
  const [canvasPreferences, setCanvasPreferences] = useState<CanvasWorkspacePreferences>(() =>
    project ? systemCanvasPreferences(project.id) : defaultCanvasPreferences(),
  );

  useEffect(() => {
    if (!project) return;
    setCanvasPreferences(systemCanvasPreferences(project.id));
  }, [project?.id]);

  useEffect(() => {
    if (!project || typeof window === "undefined") return;
    const timer = window.setTimeout(() => {
      saveCanvasPreferences(window.localStorage, project.id, canvasPreferences);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [project?.id, canvasPreferences]);

  const handleViewportChange = useCallback((viewport: Viewport) => {
    setCanvasPreferences((current) => (
      current.viewport.x === viewport.x
      && current.viewport.y === viewport.y
      && current.viewport.k === viewport.k
        ? current
        : { ...current, viewport }
    ));
  }, []);

  // A search hit of kind "element" or "flow" maps 1:1 onto
  // ArchitectureSelection's own discriminant, so its `kind`/`id` carry
  // straight across; switching to design mode is what makes the inspector
  // (which only renders there, see the mode==="design" branch below)
  // visible for it. Keyed on `app.pendingSelection` (the field), not `[]`:
  // this view fully unmounts/remounts on `app.view` switch (App.tsx's
  // `app.view === "x" && <View />` chain), so this still fires once on a
  // fresh navigation the same as a mount-only `[]` effect would -- but
  // keying on the field also fires it again when a hit is selected while
  // already sitting on Architecture (searching from inside the workspace
  // you're already on), which `[]` could never catch since nothing
  // remounts in that case. Not `[app]`, which would refire on every store
  // change (`app` is a fresh object every AppProvider render, see
  // store.tsx) -- `consumePendingSelection` reads a ref internally, so a
  // closure over an older `app` still reads the live value regardless. The
  // no-op branch below (`pending` null or a kind this view doesn't handle)
  // needs no extra guard: it simply sets nothing, so the second firing this
  // produces once `consumePendingSelection` clears the value back to null
  // is a stable no-op, not a loop (see store.tsx's own doc on
  // consumePendingSelection's read-and-clear semantics for why).
  useEffect(() => {
    const pending = app.consumePendingSelection();
    if (pending?.kind === "element" || pending?.kind === "flow") {
      setSelection({ kind: pending.kind, id: pending.id });
      setMode("design");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.pendingSelection]);

  const architecture: ArchitectureModel = useMemo(() => project ? getArchitecture(project) : { elements: [], flows: [] }, [project]);
  const generated = useMemo(() => generateThreatsFromArchitecture(architecture), [architecture]);
  const messages = useMemo(() => validateArchitecture(architecture), [architecture]);
  const selectedThreat = generated.find((threat) => threat.id === selectedThreatId) ?? generated[0] ?? null;
  const normalizedSearch = threatSearch.trim().toLowerCase();
  const filteredThreats = generated.filter((threat) =>
    (strideFilter === "all" || threat.stride === strideFilter)
    && (!normalizedSearch || `${threat.title} ${threat.interaction.label} ${threat.ruleId}`.toLowerCase().includes(normalizedSearch)),
  );
  const importedByIdentity = useMemo<Map<string, ImportedArchitectureThreatRef[]>>(
    () => project ? importedArchitectureThreatsByIdentity(project) : new Map(),
    [project],
  );
  const generatedImportSummary = useMemo(() => {
    const states = new Map<string, ThreatImportState>();
    let newCount = 0;
    let updateCount = 0;
    for (const threat of generated) {
      const identity = generatedThreatIdentity(threat);
      const state = importStateFor(threat, importedByIdentity);
      states.set(identity, state);
      if (state.kind === "candidate") newCount++;
      else if (state.kind === "stale" || state.kind === "duplicate") updateCount++;
    }
    return { states, newCount, updateCount };
  }, [generated, importedByIdentity]);

  if (!project) {
    return <EmptyState icon={<IconShield size={24} />} title="No project open" hint="Open a project to model its data-flow architecture." action={<Button variant="primary" onClick={() => app.setView("dashboard")}>Go to dashboard</Button>} />;
  }

  const effectiveItemId = targetItemId || project.items[0]?.id || "";
  const targetAssets = project.items.find((item) => item.id === effectiveItemId)?.assets ?? [];
  const effectiveTargetAsset = targetAssetId || targetAssets[0]?.id || "";
  const selectedImportState = selectedThreat ? importStateFor(selectedThreat, importedByIdentity) : { kind: "candidate", count: 0, versions: [] } satisfies ThreatImportState;
  const generatedStates = generatedImportSummary.states;
  const newFindingCount = generatedImportSummary.newCount;
  const updateFindingCount = generatedImportSummary.updateCount;

  const mutateArchitecture = (mutate: (current: ArchitectureModel) => void, label: string) => {
    app.mutateProject((currentProject) => {
      const current = currentProject.architecture ?? { elements: [], flows: [] };
      if (!current.template) current.template = { ...AUTOMOTIVE_RULE_PACK.manifest };
      if (!current.diagramName) current.diagramName = "Vehicle architecture";
      mutate(current);
      currentProject.architecture = current;
    }, label);
  };

  const saveElement = (element: ArchElement) => {
    const isNew = !architecture.elements.some((entry) => entry.id === element.id);
    mutateArchitecture((current) => {
      const index = current.elements.findIndex((entry) => entry.id === element.id);
      if (index >= 0) current.elements[index] = element;
      else current.elements.push(element);
    }, isNew ? "Add architecture element" : "Edit architecture element");
  };

  const saveFlow = (flow: DataFlow) => {
    const isNew = !architecture.flows.some((entry) => entry.id === flow.id);
    mutateArchitecture((current) => {
      const index = current.flows.findIndex((entry) => entry.id === flow.id);
      if (index >= 0) current.flows[index] = flow;
      else current.flows.push(flow);
    }, isNew ? "Add data flow" : "Edit data flow");
  };

  const addStencil = (name: string, kind: ElementKind) => {
    const id = uid("elm");
    saveElement({
      id,
      name,
      kind,
      description: "",
      boundaries: [],
      position: initialPosition(architecture.elements.length),
      security: { safetyCritical: /brak|steer|adas|airbag|bms|powertrain/i.test(name) },
    });
    setSelection({ kind: "element", id });
  };

  const forgetFromMulti = (id: string) => setMulti((current) => current.filter((entry) => entry !== id));

  const removeSelection = (currentSelection: Exclude<ArchitectureSelection, null>) => {
    mutateArchitecture((current) => {
      if (currentSelection.kind === "element") {
        current.elements = current.elements.filter((element) => element.id !== currentSelection.id);
        current.flows = current.flows.filter((flow) => flow.sourceId !== currentSelection.id && flow.targetId !== currentSelection.id);
      } else {
        current.flows = current.flows.filter((flow) => flow.id !== currentSelection.id);
      }
    }, currentSelection.kind === "element" ? "Delete architecture element" : "Delete data flow");
    setSelection(null);
    // A deleted element left in the group would resurrect on the next align,
    // writing a position for an id the model no longer has.
    if (currentSelection.kind === "element") {
      forgetFromMulti(currentSelection.id);
      if (traceTargetId === currentSelection.id) setTraceTargetId(null);
    }
  };

  const editSelection = (currentSelection: Exclude<ArchitectureSelection, null>) => {
    if (currentSelection.kind === "element") setEditing({ mode: "element", initial: architecture.elements.find((element) => element.id === currentSelection.id) });
    else setEditing({ mode: "flow", initial: architecture.flows.find((flow) => flow.id === currentSelection.id) });
  };

  const moveElement = (elementId: string, position: CanvasPosition) => mutateArchitecture((current) => {
    const element = current.elements.find((entry) => entry.id === elementId);
    if (element) element.position = position;
    syncMembership(current);
  }, "Move architecture element");

  // Built here rather than in the canvas: the canvas takes an architecture and
  // knows nothing about projects, assets or risk arithmetic, and giving it a
  // whole Project just to colour boxes would undo that.
  const threatIndex = useMemo(
    () => (project && overlay !== "none" ? buildThreatIndex(project, app.feasibilityMethod, lens) : null),
    [project, overlay, lens, app.feasibilityMethod],
  );

  // Recomputed from the live diagram, never stored: a route is a consequence
  // of the flows currently modelled, so caching one would let it survive the
  // edit that invalidated it and quietly claim a path that no longer exists.
  const trace = useMemo(
    () => (traceTargetId ? traceToElement(architecture, traceTargetId) : null),
    [architecture, traceTargetId],
  );

  const positionsOf = (current: ArchitectureModel) => {
    const map = new Map<string, CanvasPosition>();
    current.elements.forEach((element, index) => map.set(element.id, element.position ?? initialPosition(index)));
    return map;
  };

  // Rewrites every element's `boundaries` tags from what the geometry actually
  // contains. Runs ONLY once a project has stored regions: while regions are
  // still derived they are computed *from* these same tags, so recomputing the
  // tags from them would be circular -- and would quietly erase a tag whose
  // element sits outside the box its own tag produced.
  //
  // The tags stay the interchange value on purpose. dfd.ts's rule pack, the
  // inspector and the report all read `element.boundaries`, so keeping them in
  // sync means geometry became the source of truth without any consumer having
  // to learn about geometry.
  const syncMembership = (current: ArchitectureModel) => {
    if (!current.boundaries || current.boundaries.length === 0) return;
    const regions = current.boundaries;
    current.elements.forEach((element, index) => {
      if (element.kind === "trustBoundary") return;
      const position = element.position ?? initialPosition(index);
      element.boundaries = membershipFor(regions, {
        x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT,
      });
    });
  };

  const moveMany = (moves: Map<string, CanvasPosition>) => mutateArchitecture((current) => {
    for (const element of current.elements) {
      const next = moves.get(element.id);
      if (next) element.position = next;
    }
    syncMembership(current);
  }, "Move architecture elements");

  const applyBoundaries = (regions: TrustBoundaryRegion[]) => mutateArchitecture((current) => {
    current.boundaries = regions;
    syncMembership(current);
  }, "Edit trust boundary");

  const addBoundary = () => mutateArchitecture((current) => {
    // Materialize whatever is on screen before appending, so adding the first
    // explicit zone does not make the existing derived ones disappear.
    const existing = materializeRegions(
      resolveRegions(current.boundaries, current.elements, positionsOf(current), NODE_WIDTH, NODE_HEIGHT),
    );
    existing.push({
      id: uid("bnd"),
      name: `Trust zone ${existing.length + 1}`,
      x: 60, y: 60, width: 520, height: 340,
    });
    current.boundaries = existing;
    syncMembership(current);
  }, "Add trust boundary");

  const renameBoundary = (id: string, name: string) => mutateArchitecture((current) => {
    const region = current.boundaries?.find((entry) => entry.id === id);
    if (region) region.name = name;
    syncMembership(current);
  }, "Rename trust boundary");

  const removeBoundary = (id: string) => mutateArchitecture((current) => {
    const existing = materializeRegions(
      resolveRegions(current.boundaries, current.elements, positionsOf(current), NODE_WIDTH, NODE_HEIGHT),
    );
    current.boundaries = existing.filter((region) => region.id !== id);
    syncMembership(current);
  }, "Delete trust boundary");

  // One mutation for the whole arrangement, not one per node: auto-layout that
  // recorded an undo entry per element would take one ⌘Z press per node in the
  // diagram to take back, which on a 40-ECU architecture is not an undo at all.
  const applyLayout = (positions: Map<string, CanvasPosition>) => mutateArchitecture((current) => {
    for (const element of current.elements) {
      const next = positions.get(element.id);
      if (next) element.position = next;
    }
    syncMembership(current);
  }, "Arrange architecture");

  const chooseThreat = (threat: GeneratedThreat) => {
    setSelectedThreatId(threat.id);
    setSelection(threat.interaction.flowId ? { kind: "flow", id: threat.interaction.flowId } : { kind: "element", id: threat.interaction.sourceId });
  };

  const insertThreat = (threat: GeneratedThreat) => {
    const importState = importStateFor(threat, importedByIdentity);
    if (importState.kind === "candidate" && !effectiveTargetAsset) return;
    if (importState.kind === "current") return;
    app.mutateProject((currentProject) => {
      syncArchitectureThreat(currentProject, threat, { itemId: effectiveItemId, assetId: effectiveTargetAsset });
    }, importState.kind === "candidate" ? "Insert architecture threat" : importState.kind === "duplicate" ? "Update and consolidate architecture threats" : "Update architecture threat");
    app.toast(importState.kind === "candidate" ? "Architecture threat added to the TARA analysis" : importState.kind === "duplicate" ? `${importState.count} imported copies updated and consolidated` : `Architecture threat updated to rule pack v${threat.rulePackVersion}`, "success");
  };

  const insertAll = () => {
    if (!effectiveTargetAsset) return;
    const pending = generated.filter((threat) => importStateFor(threat, importedByIdentity).kind === "candidate");
    if (!pending.length) { app.toast(updateFindingCount ? "No new findings to add; review the available rule-pack updates" : "All generated threats are already in the TARA analysis", "info"); return; }
    app.mutateProject((currentProject) => {
      const item = currentProject.items.find((entry) => entry.id === effectiveItemId);
      const asset = item?.assets.find((entry) => entry.id === effectiveTargetAsset);
      if (!asset) return;
      for (const threat of pending) {
        syncArchitectureThreat(currentProject, threat, { itemId: item!.id, assetId: asset.id });
      }
    }, "Insert all architecture threats");
    app.toast(`${pending.length} architecture threats added to the TARA analysis`, "success");
  };

  const validationErrors = messages.filter((message) => message.severity === "error").length;
  const validationWarnings = messages.filter((message) => message.severity === "warning").length;
  const validationLabel = canvasValidationLabel(validationErrors, validationWarnings);
  const canvasSelectionExists = (candidate: Exclude<ArchitectureSelection, null>) => {
    if (candidate.kind === "element") return architecture.elements.some((element) => element.id === candidate.id);
    if (candidate.kind === "flow") return architecture.flows.some((flow) => flow.id === candidate.id);
    return resolveRegions(architecture.boundaries, architecture.elements, positionsOf(architecture), NODE_WIDTH, NODE_HEIGHT)
      .some((boundary) => boundary.id === candidate.id);
  };
  const selectedCount = architectureSelectionCount(selection, multi, canvasSelectionExists);
  const saveLabel = app.saveState === "saving"
    ? "Saving…"
    : app.saveState === "error"
      ? "Save failed"
      : app.saveState === "saved"
        ? "All changes saved"
        : "Ready";

  const updateCanvasPreferences = (patch: Partial<CanvasWorkspacePreferences>) => {
    setCanvasPreferences((current) => ({ ...current, ...patch }));
  };

  const compactCanvas = () => typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches;

  const toggleCanvasInspector = () => {
    setCanvasPreferences((current) => {
      const inspectorOpen = !current.inspectorOpen;
      return {
        ...current,
        inspectorOpen,
        railOpen: inspectorOpen && compactCanvas() ? false : current.railOpen,
      };
    });
  };

  const openCanvasRail = (railTab: CanvasRailTab) => {
    setCanvasPreferences((current) => ({
      ...current,
      railTab,
      railOpen: true,
      inspectorOpen: compactCanvas() ? false : current.inspectorOpen,
    }));
  };

  const toggleCanvasRail = () => {
    setCanvasPreferences((current) => {
      const railOpen = !current.railOpen;
      return {
        ...current,
        railOpen,
        inspectorOpen: railOpen && compactCanvas() ? false : current.inspectorOpen,
      };
    });
  };

  const undoCanvasChange = () => {
    const label = app.undo();
    if (label) app.toast(`Undid ${label}`, "info");
  };

  const redoCanvasChange = () => {
    const label = app.redo();
    if (label) app.toast(`Redid ${label}`, "info");
  };

  const railContent = canvasPreferences.railTab === "add" ? (
    <div className="tara-canvas-add-panel">
      <div className="tara-canvas-rail-actions">
        <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => setEditing({ mode: "flow" })}>Data flow</Button>
        <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => setEditing({ mode: "element" })}>Custom object</Button>
        <Button variant="subtle" size="sm" icon={<IconShield size={14} />} onClick={addBoundary}>Trust zone</Button>
      </div>
      <StencilPalette architecture={architecture} onAdd={addStencil} />
    </div>
  ) : canvasPreferences.railTab === "outline" ? (
    <div className="tara-canvas-outline">
      <section>
        <span>Elements · {architecture.elements.length}</span>
        {architecture.elements.map((element) => (
          <button key={element.id} type="button" className={selection?.kind === "element" && selection.id === element.id ? "active" : ""} aria-pressed={selection?.kind === "element" && selection.id === element.id} onClick={() => setSelection({ kind: "element", id: element.id })}>
            {kindIcon(element.kind)}<span><b>{element.name}</b><small>{KIND_LABELS[element.kind]}</small></span>
          </button>
        ))}
      </section>
      <section>
        <span>Flows · {architecture.flows.length}</span>
        {architecture.flows.map((flow) => (
          <button key={flow.id} type="button" className={selection?.kind === "flow" && selection.id === flow.id ? "active" : ""} aria-pressed={selection?.kind === "flow" && selection.id === flow.id} onClick={() => setSelection({ kind: "flow", id: flow.id })}>
            <IconFlow size={15} /><span><b>{flow.name || flow.protocol || "Data flow"}</b><small>{flow.protocol || "Data"}</small></span>
          </button>
        ))}
      </section>
    </div>
  ) : (
    <div className="tara-canvas-layers-panel">
      <section><span>Diagram overlay</span><OverlayControls overlay={overlay} lens={lens} onOverlay={setOverlay} onLens={setLens} /></section>
      <section><span>ISO/SAE 21434 completeness</span><ModelMessages messages={messages} onSelect={setSelection} /></section>
    </div>
  );

  const designContent = (
    <section className="architecture-design-center tara-canvas-system-content">
      <div className="architecture-panel-head architecture-canvas-panel-head">
        <div><b>System model · {architecture.diagramName || "Vehicle architecture"}</b><span id="architecture-canvas-hint">Tab in, then Arrow keys move between elements and flows, Enter selects, and Alt+Arrow repositions the focused element (hold Shift for a larger step).</span></div>
      </div>
      <ArchitectureCanvas
        key={`${project.id}-system-design`}
        architecture={architecture}
        selected={selection}
        interactive
        onSelect={setSelection}
        onMove={moveElement}
        onLayout={applyLayout}
        onBoundaries={applyBoundaries}
        overlay={overlay}
        threatIndex={threatIndex}
        trace={trace}
        multi={multi}
        onMulti={setMulti}
        onMoveMany={moveMany}
        describedById="architecture-canvas-hint"
        initialViewport={canvasPreferences.viewport}
        onViewportChange={handleViewportChange}
      />
      <ModelMessages messages={messages} onSelect={setSelection} />
    </section>
  );

  const analyzeContent = (
    <div className="architecture-analysis-workbench tara-canvas-analysis-content">
      <section className="architecture-analysis-canvas">
        <div className="architecture-analysis-canvas-head"><div><b>Interaction focus</b><span>{selectedThreat?.interaction.label ?? "Select a threat below"}</span></div><div className="architecture-legend"><span><i className="legend-source" /> Involved</span><span><i className="legend-flow" /> Threatened flow</span></div></div>
        <ArchitectureCanvas architecture={architecture} selected={selection} highlightedThreat={selectedThreat} compact onSelect={setSelection} overlay={overlay} threatIndex={threatIndex} trace={trace} />
      </section>
      <section className="threat-review-list">
        <div className="threat-review-toolbar">
          <div><b>Generated threat review</b><span>{filteredThreats.length} of {generated.length} findings · {newFindingCount} new{updateFindingCount ? ` · ${updateFindingCount} update${updateFindingCount === 1 ? "" : "s"}` : ""}</span></div>
          <label className="architecture-search"><IconSearch size={14} /><input value={threatSearch} onChange={(event) => setThreatSearch(event.target.value)} placeholder="Search threats…" /></label>
          <Select value={strideFilter} onChange={(event) => setStrideFilter(event.target.value as "all" | StrideCat)} options={STRIDE_OPTIONS} aria-label="Filter generated threats by STRIDE" />
        </div>
        <div className="threat-review-target">
          <Field label="Insert into item"><Select value={effectiveItemId} onChange={(event) => { setTargetItemId(event.target.value); setTargetAssetId(""); }} options={project.items.map((item) => ({ value: item.id, label: item.name }))} /></Field>
          <Field label="Insert into asset"><Select value={effectiveTargetAsset} onChange={(event) => setTargetAssetId(event.target.value)} options={targetAssets.map((asset) => ({ value: asset.id, label: asset.name }))} /></Field>
          <Button size="sm" variant="accent" icon={<IconPlus size={14} />} onClick={insertAll} disabled={!effectiveTargetAsset || newFindingCount === 0}>Add all new</Button>
        </div>
        {filteredThreats.length ? (
          <div className="threat-review-table-wrap">
            <table className="threat-review-table">
              <thead><tr><th>Threat</th><th>Category</th><th>Interaction</th><th>Priority</th><th>Status</th></tr></thead>
              <tbody>
                {filteredThreats.map((threat) => {
                  const active = selectedThreat?.id === threat.id;
                  const importState = generatedStates.get(generatedThreatIdentity(threat)) ?? { kind: "candidate", count: 0, versions: [] } satisfies ThreatImportState;
                  return (
                    <tr key={threat.id} className={active ? "active" : ""}>
                      <td><button type="button" onClick={() => chooseThreat(threat)}><b>{threat.title}</b><code>{threat.ruleId}</code></button></td>
                      <td><StridePill stride={threat.stride} /></td>
                      <td>{threat.interaction.label}</td>
                      <td><RiskPill value={PRIORITY_RV[threat.priority]} /></td>
                      <td>{importState.kind === "current" ? <Pill tone="success">In TARA</Pill> : importState.kind === "duplicate" ? <Pill tone="danger">{importState.count} copies</Pill> : importState.kind === "stale" ? <Pill tone="warn">Update v{importState.versions[0] ?? "?"}</Pill> : <Pill tone="warn">Candidate</Pill>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <div className="threat-review-empty"><IconSearch size={22} /><b>No matching threats</b><span>Adjust the STRIDE or text filter.</span></div>}
      </section>
    </div>
  );

  return (
    <div className="architecture-page tara-canvas-page">
      <TaraCanvasWorkspace
        focusMode={focusMode}
        inspectorOpen={canvasPreferences.inspectorOpen}
        onExitFocus={() => setFocusMode(false)}
        onToggleInspector={toggleCanvasInspector}
        commandBar={(
          <CanvasCommandBar
            lens={canvasPreferences.lens}
            availableLenses={SYSTEM_LENSES}
            canUndo={app.canUndo}
            canRedo={app.canRedo}
            validationCount={messages.length}
            focusMode={focusMode}
            inspectorOpen={canvasPreferences.inspectorOpen}
            onLensChange={(nextLens) => updateCanvasPreferences({ lens: nextLens })}
            onUndo={undoCanvasChange}
            onRedo={redoCanvasChange}
            onSearch={() => app.openOverlay("search")}
            onToggleFocus={() => setFocusMode((current) => !current)}
            onToggleInspector={toggleCanvasInspector}
            actions={(
              <div className="tara-canvas-mode-tabs" role="tablist" aria-label="System lens mode">
                <button type="button" role="tab" aria-selected={mode === "design"} className={mode === "design" ? "active" : ""} onClick={() => setMode("design")}><IconFlow size={14} /> Design <span>{architecture.elements.length}</span></button>
                <button type="button" role="tab" aria-selected={mode === "analyze"} className={mode === "analyze" ? "active" : ""} onClick={() => setMode("analyze")}><IconSearch size={14} /> Analyze <span>{generated.length}</span></button>
                {mode === "analyze" ? <button type="button" onClick={() => setSelectedThreatId(null)} title="Reset threat focus"><IconRefresh size={14} /></button> : null}
              </div>
            )}
          />
        )}
        rail={(
          <CanvasRail
            activeTab={canvasPreferences.railTab}
            open={canvasPreferences.railOpen}
            availableTabs={SYSTEM_RAIL_TABS}
            onTabChange={openCanvasRail}
            onToggle={toggleCanvasRail}
          >
            {railContent}
          </CanvasRail>
        )}
        canvas={mode === "design" ? designContent : analyzeContent}
        inspector={mode === "design"
          ? <SelectionInspector architecture={architecture} selection={selection} onEdit={editSelection} onDelete={removeSelection} onRenameBoundary={renameBoundary} onDeleteBoundary={removeBoundary} trace={trace} onTrace={setTraceTargetId} />
          : <ThreatInspector threat={selectedThreat} importState={selectedImportState} canInsert={Boolean(effectiveTargetAsset)} onInsert={insertThreat} />}
        statusBar={<CanvasStatusBar selectedCount={selectedCount} zoomPercent={Math.round(canvasPreferences.viewport.k * 100)} validationLabel={validationLabel} saveLabel={saveLabel} />}
      />

      <ElementModal open={editing?.mode === "element"} initial={editing?.mode === "element" ? editing.initial as ArchElement | undefined : undefined} onClose={() => setEditing(null)} onSave={saveElement} allAssets={project.items.flatMap((item) => item.assets.map((asset) => ({ itemName: item.name, assetId: asset.id, assetName: asset.name })))} position={initialPosition(architecture.elements.length)} />
      <FlowModal open={editing?.mode === "flow"} initial={editing?.mode === "flow" ? editing.initial as DataFlow | undefined : undefined} onClose={() => setEditing(null)} onSave={saveFlow} elements={architecture.elements} />
    </div>
  );
}

function ElementModal({ open, initial, onClose, onSave, allAssets, position }: {
  open: boolean;
  initial?: ArchElement;
  onClose: () => void;
  onSave: (element: ArchElement) => void;
  allAssets: { itemName: string; assetId: string; assetName: string }[];
  position: CanvasPosition;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ElementKind>("process");
  const [description, setDescription] = useState("");
  const [boundaries, setBoundaries] = useState<string[]>([]);
  const [assetId, setAssetId] = useState("");
  const [security, setSecurity] = useState<ElementSecurityProfile>({});

  React.useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setKind(initial?.kind ?? "process");
    setDescription(initial?.description ?? "");
    setBoundaries(initial?.boundaries ?? []);
    setAssetId(initial?.assetId ?? "");
    setSecurity(initial?.security ?? {});
  }, [open, initial]);

  const patchSecurity = (value: Partial<ElementSecurityProfile>) => setSecurity((current) => ({ ...current, ...value }));
  const save = () => {
    if (!name.trim()) return;
    onSave({ id: initial?.id ?? uid("elm"), name: name.trim(), kind, description, boundaries, assetId: assetId || undefined, position: initial?.position ?? position, security });
    onClose();
  };

  return (
    <Modal open={open} title={initial ? "Edit architecture element" : "Add architecture element"} onClose={onClose} width={720} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!name.trim()}>Save element</Button></>}>
      <div className="grid-2"><Field label="Name"><TextInput autoFocus value={name} onChange={(event) => { setName(event.target.value); if (!initial) setKind(elementKindFor(event.target.value)); }} placeholder="e.g. Central Gateway" /></Field><Field label="Type"><Select value={kind} onChange={(event) => setKind(event.target.value as ElementKind)} options={Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))} /></Field></div>
      <Field label="Description"><TextArea value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
      <Field label="Trust zones" hint="The canvas draws a boundary around elements that share a zone."><TagInput values={boundaries} onChange={setBoundaries} suggestions={BOUNDARY_SUGGESTIONS} placeholder="Add trust zone and press Enter" /></Field>
      <Field label="Link to TARA asset"><Select value={assetId} onChange={(event) => setAssetId(event.target.value)} options={[{ value: "", label: "— none —" }, ...allAssets.map((asset) => ({ value: asset.assetId, label: `${asset.assetName} · ${asset.itemName}` }))]} /></Field>
      <div className="modal-section-title">Security properties used by the rule engine</div>
      <div className="security-toggle-grid">
        <Toggle checked={Boolean(security.safetyCritical)} onChange={(value) => patchSecurity({ safetyCritical: value })} label="Safety-critical function" />
        <Toggle checked={Boolean(security.authenticated)} onChange={(value) => patchSecurity({ authenticated: value })} label="Authenticated identity" />
        <Toggle checked={Boolean(security.authorization)} onChange={(value) => patchSecurity({ authorization: value })} label="Authorization enforced" />
        <Toggle checked={Boolean(security.secureBoot)} onChange={(value) => patchSecurity({ secureBoot: value })} label="Secure boot" />
        <Toggle checked={Boolean(security.encryptedAtRest)} onChange={(value) => patchSecurity({ encryptedAtRest: value })} label="Encrypted at rest" />
        <Toggle checked={Boolean(security.auditLogging)} onChange={(value) => patchSecurity({ auditLogging: value })} label="Audit logging" />
      </div>
      <div className="scope-control"><Toggle checked={Boolean(security.outOfScope)} onChange={(value) => patchSecurity({ outOfScope: value })} label="Exclude from threat generation" />{security.outOfScope ? <Field label="Required engineering rationale"><TextArea value={security.outOfScopeReason ?? ""} onChange={(event) => patchSecurity({ outOfScopeReason: event.target.value })} placeholder="Why is this element outside the analysis scope?" /></Field> : null}</div>
    </Modal>
  );
}

function FlowModal({ open, initial, onClose, onSave, elements }: {
  open: boolean;
  initial?: DataFlow;
  onClose: () => void;
  onSave: (flow: DataFlow) => void;
  elements: ArchElement[];
}) {
  const [name, setName] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [protocol, setProtocol] = useState("CAN");
  const [crossesBoundary, setCrossesBoundary] = useState(false);
  const [description, setDescription] = useState("");
  const [security, setSecurity] = useState<FlowSecurityProfile>({});

  React.useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setSourceId(initial?.sourceId ?? "");
    setTargetId(initial?.targetId ?? "");
    setProtocol(initial?.protocol ?? "CAN");
    setCrossesBoundary(initial?.crossesBoundary ?? false);
    setDescription(initial?.description ?? "");
    setSecurity(initial?.security ?? {
      sourceAuthenticated: initial?.authenticated ?? false,
      destinationAuthenticated: initial?.authenticated ?? false,
      integrityProtected: initial?.authenticated ?? false,
    });
  }, [open, initial]);

  const patchSecurity = (value: Partial<FlowSecurityProfile>) => setSecurity((current) => ({ ...current, ...value }));
  const options = elements.filter((element) => element.kind !== "trustBoundary").map((element) => ({ value: element.id, label: `${element.name} · ${KIND_LABELS[element.kind]}` }));
  const save = () => {
    if (!sourceId || !targetId) return;
    onSave({ id: initial?.id ?? uid("flw"), name: name.trim(), sourceId, targetId, protocol, crossesBoundary, authenticated: Boolean(security.sourceAuthenticated && security.destinationAuthenticated), description, security });
    onClose();
  };

  return (
    <Modal open={open} title={initial ? "Edit data flow" : "Add data flow"} onClose={onClose} width={720} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!sourceId || !targetId || sourceId === targetId}>Save flow</Button></>}>
      <Field label="Flow name"><TextInput autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Chassis control messages" /></Field>
      <div className="grid-2"><Field label="Source"><Select value={sourceId} onChange={(event) => setSourceId(event.target.value)} options={[{ value: "", label: "— select source —" }, ...options]} /></Field><Field label="Destination"><Select value={targetId} onChange={(event) => setTargetId(event.target.value)} options={[{ value: "", label: "— select destination —" }, ...options]} /></Field></div>
      <div className="grid-2"><Field label="Protocol"><input className="input" list="architecture-protocols" value={protocol} onChange={(event) => setProtocol(event.target.value)} /><datalist id="architecture-protocols">{PROTOCOL_SUGGESTIONS.map((value) => <option key={value} value={value} />)}</datalist></Field><Field label="Description"><TextInput value={description} onChange={(event) => setDescription(event.target.value)} /></Field></div>
      <Toggle checked={crossesBoundary} onChange={setCrossesBoundary} label="Crosses a trust-zone boundary" />
      <div className="modal-section-title">Modeled controls used by threat rules</div>
      <div className="security-toggle-grid">
        <Toggle checked={Boolean(security.sourceAuthenticated)} onChange={(value) => patchSecurity({ sourceAuthenticated: value })} label="Source authenticated" />
        <Toggle checked={Boolean(security.destinationAuthenticated)} onChange={(value) => patchSecurity({ destinationAuthenticated: value })} label="Destination authenticated" />
        <Toggle checked={Boolean(security.confidentialityProtected)} onChange={(value) => patchSecurity({ confidentialityProtected: value })} label="Confidentiality protected" />
        <Toggle checked={Boolean(security.integrityProtected)} onChange={(value) => patchSecurity({ integrityProtected: value })} label="Integrity protected" />
        <Toggle checked={Boolean(security.replayProtected)} onChange={(value) => patchSecurity({ replayProtected: value })} label="Replay protected" />
        <Toggle checked={Boolean(security.rateLimited)} onChange={(value) => patchSecurity({ rateLimited: value })} label="Rate limited" />
        <Toggle checked={Boolean(security.auditLogged)} onChange={(value) => patchSecurity({ auditLogged: value })} label="Audit logged" />
      </div>
    </Modal>
  );
}
