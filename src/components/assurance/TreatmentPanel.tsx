// TreatmentPanel — ISO/SAE 21434 clause 9 risk treatment.
//
// Every attack path whose initial risk is above the acceptable threshold
// (`isRiskAcceptable`, never hardcoded here) needs an explicit avoid / reduce / share /
// retain decision with a mandatory rationale — that rationale is what an auditor reads,
// so the save control stays disabled while it is blank (matching `treatmentComplete`'s
// own `.trim().length > 0` check exactly). Grouped by asset then threat, mirroring the
// hierarchy `components/builder/AssetEditor.tsx` already uses for the same attack paths,
// so an engineer moving between the TARA and the assurance case finds the same path in
// the same place.
//
// Residual ratings are optional and, per `residualRisk`'s own contract, are never
// clamped to the initial rating — a residual worse than initial is real data, not a bug,
// and this panel must show it honestly rather than assume the arrow only ever points down.
import React, { useEffect, useState } from "react";
import { useApp } from "../../lib/store";
import { IMPACT_CATEGORY_LABELS, attackFeasibility, attackPathRisk, isRiskAcceptable, nowIso } from "../../lib/engine";
import { TREATMENT_LABELS, residualRisk, treatmentComplete } from "../../lib/treatment";
import type {
  Asset, AttackPath, FeasibilityMetrics, ImpactRating, Item, Project, RiskTreatmentOption, RiskValue, ThreatScenario,
} from "../../lib/types";
import { Button, EmptyState, Field, Pill, RiskPill, SegmentedControl, StridePill, TextArea, TextInput } from "../ui";
import { FeasGrid, NumSelect } from "../builder/AssetEditor";
import { IconCheck, IconChevronRight, IconWarning } from "../icons";

const TREATMENT_OPTIONS: RiskTreatmentOption[] = ["avoid", "reduce", "share", "retain"];

const DEFAULT_IMPACT: ImpactRating = { safety: 0, financial: 1, operational: 0, privacy: 0 };

interface TreatmentEntry {
  item: Item;
  asset: Asset;
  threat: ThreatScenario;
  path: AttackPath;
  risk: RiskValue;
}

/** Every attack path above the acceptable threshold, in item -> asset -> threat -> path
 * order — the same order the nav list groups by, so consecutive entries sharing an asset
 * or threat are always adjacent. */
function collectTreatmentEntries(project: Project): TreatmentEntry[] {
  const out: TreatmentEntry[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          const risk = attackPathRisk(asset, path);
          if (isRiskAcceptable(risk)) continue;
          out.push({ item, asset, threat, path, risk });
        }
      }
    }
  }
  return out;
}

function formatDate(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

/** True once the path's *persisted* decision carries a residual rating — distinct from a
 * draft being edited but not yet saved (see `TreatmentEditor`'s own live preview). */
function hasPersistedResidual(path: AttackPath): boolean {
  return !!(path.treatment?.residualImpact || path.treatment?.residualFeasibility);
}

function residualStatus(risk: RiskValue): { label: string; tone: "success" | "danger" } {
  return isRiskAcceptable(risk)
    ? { label: "Residual risk acceptable", tone: "success" }
    : { label: "Residual risk still requires treatment", tone: "danger" };
}

export function TreatmentPanel({ project }: { project: Project }) {
  const entries = collectTreatmentEntries(project);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(null);

  useEffect(() => {
    if (!entries.some((entry) => entry.path.id === selectedPathId)) {
      setSelectedPathId(entries[0]?.path.id ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries.map((entry) => entry.path.id).join(","), selectedPathId]);

  const selected = entries.find((entry) => entry.path.id === selectedPathId) ?? null;

  return (
    <>
      <aside className="assurance-nav">
        <div className="assurance-panel-head">
          <div><span>Risk treatment</span><b>{entries.length} attack path{entries.length === 1 ? "" : "s"}</b></div>
        </div>
        <div className="assurance-nav-body">
          {entries.length === 0 ? (
            <EmptyState
              icon={<IconCheck size={24} />}
              title="No treatment required"
              hint="Every attack path in this analysis is within the acceptable risk threshold (risk value 2 or below)."
            />
          ) : (
            <div className="treatment-list">
              {entries.map((entry, index) => {
                const prev = entries[index - 1];
                const newAsset = !prev || prev.asset.id !== entry.asset.id;
                const newThreat = newAsset || prev.threat.id !== entry.threat.id;
                const complete = treatmentComplete(entry.path);
                const showResidual = hasPersistedResidual(entry.path);
                const residual = showResidual ? residualRisk(entry.asset, entry.path) : null;
                return (
                  <React.Fragment key={entry.path.id}>
                    {newAsset && <div className="treatment-group-asset">{entry.item.name} / {entry.asset.name}</div>}
                    {newThreat && (
                      <div className="treatment-group-threat">
                        <StridePill stride={entry.threat.stride} />
                        <span>{entry.threat.title}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      className={`treatment-row ${selectedPathId === entry.path.id ? "active" : ""}`}
                      onClick={() => setSelectedPathId(entry.path.id)}
                    >
                      <span className="treatment-row-copy">
                        <b>{entry.path.title}</b>
                        <small>{entry.path.vector}</small>
                      </span>
                      <span className="treatment-row-risk">
                        <RiskPill value={entry.risk} showLabel={false} />
                        {residual !== null && <><IconChevronRight size={12} /><RiskPill value={residual} showLabel={false} /></>}
                      </span>
                      <span className={`treatment-decision-dot ${complete ? "decision-complete" : "decision-pending"}`} title={complete ? "Decision recorded" : "Decision required"} />
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <main className="assurance-editor">
        {!selected ? (
          <EmptyState
            icon={entries.length ? <IconWarning size={24} /> : <IconCheck size={24} />}
            title={entries.length ? "Select an attack path" : "No attack paths require treatment"}
            hint={entries.length
              ? "Choose a path from the list to record its avoid / reduce / share / retain decision."
              : "Every attack path in scope is already within the acceptable risk threshold (risk value 2 or below)."}
          />
        ) : (
          <TreatmentEditor key={selected.path.id} entry={selected} />
        )}
      </main>
    </>
  );
}

function TreatmentEditor({ entry }: { entry: TreatmentEntry }) {
  const app = useApp();
  const { item, asset, threat, path, risk } = entry;
  const existing = path.treatment;

  const [option, setOption] = useState<RiskTreatmentOption>(existing?.option ?? "reduce");
  const [rationale, setRationale] = useState(existing?.rationale ?? "");
  const [decidedBy, setDecidedBy] = useState(existing?.decidedBy ?? "");
  const [residualFeasibility, setResidualFeasibility] = useState<FeasibilityMetrics | undefined>(existing?.residualFeasibility);
  const [residualImpact, setResidualImpact] = useState<ImpactRating | undefined>(existing?.residualImpact);

  const linkedDamage = path.damageScenarioId ? asset.damageScenarios.find((d) => d.id === path.damageScenarioId) : undefined;
  // "max", not app.feasibilityMethod: this number is printed on the same line as `risk`,
  // which comes from `attackPathRisk` — and `attackPathRisk` hardcodes "max" (engine.ts).
  // With the Settings method on `average` the panel contradicted itself, rendering e.g.
  // "Attack feasibility: 3 · risk 5" with the raw metrics grid showing a 5 directly below.
  // Whether the max | average setting should drive risk at all is a separate open
  // question; this only keeps the panel consistent with the risk it displays.
  const af = attackFeasibility(path.feasibility, "max");
  const complete = treatmentComplete(path);
  const canSave = rationale.trim().length > 0;

  const draftRisk = residualRisk(asset, { ...path, treatment: { option, rationale, decidedBy, residualFeasibility, residualImpact } });
  const draftHasResidual = !!(residualFeasibility || residualImpact);
  const draftStatus = residualStatus(draftRisk);

  const mutatePath = (mutate: (target: AttackPath) => void) => {
    app.mutateProject((p) => {
      const target = p.items.find((i) => i.id === item.id)
        ?.assets.find((a) => a.id === asset.id)
        ?.threatScenarios.find((t) => t.id === threat.id)
        ?.attackPaths.find((ap) => ap.id === path.id);
      if (target) mutate(target);
    });
  };

  const save = () => {
    if (!canSave) return;
    mutatePath((target) => {
      target.treatment = {
        option,
        rationale: rationale.trim(),
        decidedBy: decidedBy.trim() || undefined,
        decidedAt: nowIso(),
        residualImpact,
        residualFeasibility,
      };
    });
    app.toast("Risk treatment decision saved", "success");
  };

  const clearDecision = () => {
    mutatePath((target) => { target.treatment = undefined; });
    setOption("reduce");
    setRationale("");
    setDecidedBy("");
    setResidualFeasibility(undefined);
    setResidualImpact(undefined);
    app.toast("Risk treatment decision cleared", "info");
  };

  return (
    <div className="treatment-editor-scroll">
      <div className="treatment-editor-heading">
        <span>{item.name} / {asset.name} / {threat.title}</span>
        <h3>{path.title}</h3>
        <div className="treatment-editor-badges">
          <Pill>{path.vector}</Pill>
          <RiskPill value={risk} />
          <Pill tone={complete ? "success" : "warn"}>{complete ? "Decision recorded" : "Needs decision"}</Pill>
          {existing?.decidedAt && <span className="muted-2 small">Last recorded {formatDate(existing.decidedAt)}{existing.decidedBy ? ` by ${existing.decidedBy}` : ""}</span>}
        </div>
      </div>

      <section className="treatment-editor-section">
        <div className="treatment-section-title"><span>01</span><div><b>Attack path record</b><small>Context carried from the TARA — this is why the initial risk is what it is.</small></div></div>
        <p className="muted small">{path.description || "No description recorded."}</p>
        <div className="row row-wrap gap-8 mb-8">
          <span className="small"><span className="muted-2">Linked damage scenario:</span> {linkedDamage?.title ?? "— uses asset max impact —"}</span>
          <span className="small"><span className="muted-2">Attack feasibility:</span> {af} · risk {risk}</span>
        </div>
        <FeasGrid m={path.feasibility} />
      </section>

      <section className="treatment-editor-section">
        <div className="treatment-section-title"><span>02</span><div><b>Treatment decision</b><small>Avoid, reduce, share or retain — with the rationale an auditor will read.</small></div></div>
        <Field label="Decision">
          <SegmentedControl
            aria-label="Risk treatment decision"
            value={option}
            onChange={setOption}
            options={TREATMENT_OPTIONS.map((value) => ({ value, label: TREATMENT_LABELS[value] }))}
          />
        </Field>
        <Field label="Rationale" hint="Required. An empty or whitespace-only rationale cannot be saved." className="mt-10">
          <TextArea rows={4} value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Explain why this option addresses the risk, and to what residual level." />
        </Field>
        <Field label="Decided by" className="mt-10">
          <TextInput value={decidedBy} onChange={(e) => setDecidedBy(e.target.value)} placeholder="Optional — responsible engineer or reviewer" />
        </Field>
      </section>

      <section className="treatment-editor-section">
        <div className="treatment-section-title"><span>03</span><div><b>Residual risk</b><small>Optional re-rating after treatment. Left blank, residual risk reports the same as initial.</small></div></div>

        <div className="treatment-risk-transition">
          <div className="treatment-risk-step"><span>Initial</span><RiskPill value={risk} /></div>
          {draftHasResidual && (
            <>
              <IconChevronRight size={16} />
              <div className="treatment-risk-step"><span>Residual</span><RiskPill value={draftRisk} /></div>
              <Pill tone={draftStatus.tone}>{draftStatus.label}</Pill>
            </>
          )}
        </div>

        <div className="treatment-residual-block">
          <div className="treatment-residual-head">
            <b>Residual attack feasibility</b>
            {residualFeasibility
              ? <Button variant="ghost" size="sm" onClick={() => setResidualFeasibility(undefined)}>Clear</Button>
              : <Button variant="ghost" size="sm" onClick={() => setResidualFeasibility({ ...path.feasibility })}>Rate residual feasibility</Button>}
          </div>
          {/* The scale direction, worded as in AssetEditor's attack-path modal. These five
              numbers ascend in feasibility, not in attacker effort, and the cells' own
              tooltips ("Time the attacker needs", "Skill level required") read as effort —
              so the second place an engineer types them needs the same cue as the first.
              This grid feeds residual risk in the signed report. */}
          <small className="treatment-scale-hint">1 = very low — hard to execute … 5 = very high — easy to execute</small>
          {residualFeasibility && <FeasGrid m={residualFeasibility} editable onChange={setResidualFeasibility} />}
        </div>

        <div className="treatment-residual-block">
          <div className="treatment-residual-head">
            <b>Residual impact</b>
            {residualImpact
              ? <Button variant="ghost" size="sm" onClick={() => setResidualImpact(undefined)}>Clear</Button>
              : <Button variant="ghost" size="sm" onClick={() => setResidualImpact({ ...(linkedDamage?.impact ?? DEFAULT_IMPACT) })}>Rate residual impact</Button>}
          </div>
          {residualImpact && (
            <div className="grid-2">
              {IMPACT_CATEGORY_LABELS.map((c) => (
                <Field key={c.key} label={<span>{c.label} <span className="muted-2">({c.hint})</span></span>}>
                  <NumSelect value={residualImpact[c.key]} max={4} onChange={(v) => setResidualImpact({ ...residualImpact, [c.key]: v })} />
                </Field>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="treatment-editor-actions">
        {existing && <Button variant="danger" size="sm" onClick={clearDecision}>Clear decision</Button>}
        <span />
        <Button variant="accent" size="sm" icon={<IconCheck size={14} />} disabled={!canSave} onClick={save}>Save decision</Button>
      </div>
    </div>
  );
}
