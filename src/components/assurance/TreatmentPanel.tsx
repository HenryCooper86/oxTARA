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
//
// DRAFTS. Unlike GoalsPanel and ClaimsPanel, which write through to the project on every
// keystroke, this panel keeps an unsaved draft behind an explicit Save. That is deliberate:
// `treatmentComplete` requires a non-blank rationale, so a half-typed rationale written
// into `path.treatment` would immediately count as a *recorded* decision and print as one
// in the report an OEM signs off on. The cost of that choice is that a draft must never be
// lost silently — selecting another path in the always-visible list, or switching Assurance
// tabs (which unmounts this panel entirely), previously discarded it with no warning. So
// drafts live per attack path in `draftStore` below, survive this component's unmount, and
// every path holding one is flagged in the list and in the editor heading.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildRiskRegister } from "../../lib/risk-register";
import { useApp } from "../../lib/store";
import { FEAS_METRIC_LABELS, IMPACT_CATEGORY_LABELS, pathImpactSources, validImpact, validFeasibility, attackFeasibility, attackPathRisk, formatDate, impactValue, isRiskAcceptable, nowIso } from "../../lib/engine";
import { recordRef } from "../../lib/record-refs";
import { riskModelOf } from "../../lib/risk-model";
import { TREATMENT_LABELS, recordedResidualRisk, residualRisk, treatmentComplete } from "../../lib/treatment";
import type {
  Asset, AttackPath, FeasibilityMetrics, ImpactRating, Item, Project, RiskModel, RiskTreatmentOption, RiskValue, FeasibilityMethod, ThreatScenario } from "../../lib/types";
import { Button, EmptyState, Field, Pill, RiskPill, SegmentedControl, Select, StridePill, TextArea, TextInput } from "../ui";
import { FeasGrid, NumSelect } from "../builder/AssetEditor";
import { IconCheck, IconChevronRight, IconWarning } from "../icons";

const TREATMENT_OPTIONS: RiskTreatmentOption[] = ["avoid", "reduce", "share", "retain"];

interface TreatmentEntry {
  item: Item;
  asset: Asset;
  threat: ThreatScenario;
  path: AttackPath;
  risk: RiskValue;
}

/** Assessed paths requiring treatment or carrying a saved decision, in item -> asset -> threat -> path
 * order — the same order the nav list groups by, so consecutive entries sharing an asset
 * or threat are always adjacent. */
function collectTreatmentEntries(project: Project, method: FeasibilityMethod): TreatmentEntry[] {
  const model = riskModelOf(project);
  const out: TreatmentEntry[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          const risk = attackPathRisk(asset, path, method, model);
          if (risk === null || (isRiskAcceptable(risk, model) && !path.treatment)) continue;
          out.push({ item, asset, threat, path, risk });
        }
      }
    }
  }
  return out;
}

function residualStatus(risk: RiskValue | null, model: RiskModel): { label: string; tone: "success" | "danger" | "warn" } {
  if (risk === null) return { label: "Residual ratings need review", tone: "warn" };
  return isRiskAcceptable(risk, model)
    ? { label: "Residual risk within threshold", tone: "success" }
    : { label: "Residual risk still requires treatment", tone: "danger" };
}

/**
 * The attack-feasibility number this panel displays. It sits on the same line as `risk`,
 * so it MUST be computed the same way `risk` is — that is the whole reason this exists
 * as a named function rather than an inline call.
 *
 * It used to hardcode "max" because `attackPathRisk` did too, and the panel would
 * otherwise have contradicted itself (printing "Attack feasibility: 3 · risk 5" over a
 * metrics grid showing 5). The open question that comment named — whether the
 * max | average setting should drive risk at all — has since been answered: it does.
 * So both sides now take the same `method`, and the consistency is structural rather
 * than a matched pair of hardcoded literals that a later edit could separate.
 */
export function treatmentAttackFeasibility(path: AttackPath, method: FeasibilityMethod): number | null {
  return attackFeasibility(path.feasibility, method);
}

// ---------- unsaved drafts ----------

/** The editor state of one attack path's treatment decision, before it is recorded. */
export interface TreatmentDraft {
  option: RiskTreatmentOption;
  rationale: string;
  decidedBy: string;
  residualFeasibility?: FeasibilityMetrics;
  residualImpact?: ImpactRating;
}

/**
 * Drafts keyed `${projectId}::${pathId}`, held at module scope so they outlive this
 * panel: switching Assurance tabs unmounts it, and so does leaving the workspace.
 *
 * Session-lived on purpose. A draft is unsaved editor state, not project data, and must
 * never reach the saved model — a half-typed rationale in `path.treatment` would satisfy
 * `treatmentComplete` and print in the report as a recorded decision. Losing drafts when
 * the app closes is the accepted limit of this approach; losing one on a tab click, which
 * is what happened before, is not.
 */
let draftStore: Record<string, TreatmentDraft> = {};

/** Exported so TreatmentPanel.test.tsx can pin the per-project scoping directly: the
 * same `pathId` in two different projects must produce two different keys, or a draft
 * typed in one project's Treatment tab leaks into another project that happens to reuse
 * an attack-path id (e.g. a duplicated or re-imported project). */
export const draftKey = (projectId: string, pathId: string) => `${projectId}::${pathId}`;

/** Every attack path id that still exists anywhere in the project — the population a
 * draft's `pathId` must belong to for the draft to still mean anything. */
function projectPathIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) ids.add(path.id);
      }
    }
  }
  return ids;
}

/**
 * Drops every draft scoped to `project` whose `pathId` no longer resolves to an attack
 * path in it — a draft abandoned by navigating away before Save/Clear/Discard, or one
 * orphaned when its path (or the path's threat, asset or item) was deleted elsewhere.
 * Drafts scoped to *other* projects are left untouched: `draftStore` is shared across
 * every open project for the life of the process (see the doc comment above `draftKey`),
 * and a sweep triggered by viewing one project must never reach across that boundary.
 * Returns `drafts` unchanged (same reference) when nothing needed dropping, so callers
 * can skip a state update.
 */
export function pruneDrafts(drafts: Record<string, TreatmentDraft>, project: Project): Record<string, TreatmentDraft> {
  const prefix = `${project.id}::`;
  const validKeys = new Set(Array.from(projectPathIds(project), (pathId) => draftKey(project.id, pathId)));
  let changed = false;
  const next: Record<string, TreatmentDraft> = {};
  for (const [key, draft] of Object.entries(drafts)) {
    if (key.startsWith(prefix) && !validKeys.has(key)) { changed = true; continue; }
    next[key] = draft;
  }
  return changed ? next : drafts;
}

const FEAS_KEYS = FEAS_METRIC_LABELS.map((metric) => metric.key);
const IMPACT_KEYS = IMPACT_CATEGORY_LABELS.map((category) => category.key);

function sameFeasibility(a?: FeasibilityMetrics, b?: FeasibilityMetrics): boolean {
  if (!a || !b) return !a && !b;
  return FEAS_KEYS.every((key) => a[key] === b[key]);
}

function sameImpact(a?: ImpactRating, b?: ImpactRating): boolean {
  if (!a || !b) return !a && !b;
  return IMPACT_KEYS.every((key) => a[key] === b[key]);
}

/** The draft an editor opens on: the path's recorded decision, or the empty defaults. */
export function treatmentDraftFromPath(path: AttackPath): TreatmentDraft {
  const treatment = path.treatment;
  return {
    option: treatment?.option ?? "reduce",
    rationale: treatment?.rationale ?? "",
    decidedBy: treatment?.decidedBy ?? "",
    residualFeasibility: treatment?.residualFeasibility,
    residualImpact: treatment?.residualImpact,
  };
}

/**
 * True when a draft holds anything the path's recorded decision does not — i.e. content
 * that would be lost if the draft were dropped. Drives the unsaved flag in the list and
 * the "Unsaved changes" pill in the editor, so it must compare every field the editor can
 * change, including the two optional residual ratings.
 */
export function treatmentDraftDiffers(draft: TreatmentDraft, path: AttackPath): boolean {
  const recorded = treatmentDraftFromPath(path);
  return draft.option !== recorded.option
    || draft.rationale !== recorded.rationale
    || draft.decidedBy !== recorded.decidedBy
    || !sameFeasibility(draft.residualFeasibility, recorded.residualFeasibility)
    || !sameImpact(draft.residualImpact, recorded.residualImpact);
}

function TreatmentEmptyState({ project, hasEntries, focused }: { project: Project; hasEntries: boolean; focused: boolean }) {
  const app = useApp();
  if (focused) return <EmptyState icon={<IconWarning size={24} />} title="Review the attack path"
    hint="Return to the assessment to check this path. Treatment is available for assessed paths above the threshold and for reviewing saved decisions." />;
  if (hasEntries) return <EmptyState title="Select an attack path"
    hint="Choose a path from the list to record its avoid / reduce / share / retain decision." />;

  const rows = buildRiskRegister(project, app.feasibilityMethod);
  const incomplete = rows.find((row) => row.status === "assessment");
  if (rows.length && !incomplete) return <EmptyState icon={<IconCheck size={24} />} title="No treatment required"
    hint={`Every assessed attack path is within the acceptable risk threshold (risk value ${riskModelOf(project).acceptableMax} or below).`} />;
  return <EmptyState icon={<IconWarning size={24} />}
    title={incomplete ? "Assessment incomplete" : "No threats recorded"}
    hint={incomplete
      ? `${incomplete.threat} · ${incomplete.assessmentGap}. Complete the assessment to determine whether treatment is needed.`
      : "Record a threat and assess its paths in Analysis to determine whether treatment is needed."}
    action={<Button variant="subtle" onClick={() => {
      app.setPendingSelection(incomplete?.target ?? null);
      app.setView("tara");
    }}>{incomplete ? "Review incomplete assessment" : "Open Analysis"}</Button>}
  />;
}

export function TreatmentPanel({ project, focusPathId }: { project: Project; focusPathId?: string }) {
  const app = useApp();
  const model = riskModelOf(project);
  const entries = useMemo(() => collectTreatmentEntries(project, app.feasibilityMethod), [project, app.feasibilityMethod]);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(() => {
    const hit = app.pendingSelection;
    return hit?.kind === "attackPath" && hit.view === "assurance" ? hit.id : null;
  });

  useEffect(() => {
    // Analysis owns navigation when embedding one path; do not consume its selection.
    if (focusPathId !== undefined) return;
    const hit = app.pendingSelection;
    if (hit?.kind !== "attackPath" || hit.view !== "assurance") return;
    const entry = entries.find((candidate) => candidate.path.id === hit.id
      && candidate.item.id === hit.itemId && candidate.asset.id === hit.assetId && candidate.threat.id === hit.threatId);
    if (entry) setSelectedPathId(entry.path.id);
    app.consumePendingSelection();
    // Navigation consumes a pending hit once; ordinary project edits keep the selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.pendingSelection, focusPathId]);
  // Seeded from the module store, so a draft typed before a tab switch is still here.
  const [drafts, setDrafts] = useState<Record<string, TreatmentDraft>>(draftStore);

  useEffect(() => { draftStore = drafts; }, [drafts]);

  // Runs on mount and on every project change (not just when this panel's own edits
  // change it — any mutation anywhere re-renders Assurance with a new `project`), so a
  // path deleted while this tab wasn't even open still gets its orphaned draft dropped
  // the next time an engineer looks at Treatment. A no-op prune returns `drafts`
  // unchanged, so this only ever triggers a re-render when something actually needed
  // dropping.
  useEffect(() => {
    setDrafts((prev) => pruneDrafts(prev, project));
  }, [project]);

  useEffect(() => {
    if (!entries.some((entry) => entry.path.id === selectedPathId)) {
      setSelectedPathId(entries[0]?.path.id ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries.map((entry) => entry.path.id).join(","), selectedPathId]);

  const selected = entries.find((entry) => entry.path.id === (focusPathId ?? selectedPathId)) ?? null;

  const draftFor = (pathId: string): TreatmentDraft | undefined => drafts[draftKey(project.id, pathId)];
  const setDraft = (pathId: string, draft: TreatmentDraft) =>
    setDrafts((prev) => ({ ...prev, [draftKey(project.id, pathId)]: draft }));
  const discardDraft = (pathId: string) =>
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey(project.id, pathId)];
      return next;
    });
  const hasUnsavedDraft = (entry: TreatmentEntry): boolean => {
    const draft = draftFor(entry.path.id);
    return !!draft && treatmentDraftDiffers(draft, entry.path);
  };

  return (
    <>
      {focusPathId === undefined && <aside className="assurance-nav">
        <div className="assurance-panel-head">
          <div><span>Risk treatment</span><b>{entries.length} attack path{entries.length === 1 ? "" : "s"}</b></div>
        </div>
        <div className="assurance-nav-body">
          {entries.length > 0 && (
            <div className="treatment-list">
              {entries.map((entry, index) => {
                const prev = entries[index - 1];
                const newAsset = !prev || prev.asset.id !== entry.asset.id;
                const newThreat = newAsset || prev.threat.id !== entry.threat.id;
                const complete = treatmentComplete(entry.path);
                const residual = recordedResidualRisk(entry.asset, entry.path, app.feasibilityMethod, model);
                const unsaved = hasUnsavedDraft(entry);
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
                      className={`treatment-row ${selectedPathId === entry.path.id ? "active" : ""} ${unsaved ? "has-unsaved-draft" : ""}`}
                      title={`${entry.path.title}${unsaved ? " — Unsaved edits" : ""}`}
                      onClick={() => setSelectedPathId(entry.path.id)}
                    >
                      <span className="treatment-row-copy">
                        <b>{entry.path.title}</b>
                        {/* The unsaved flag takes the vector's line: a draft nobody can see
                            is the failure mode this replaces, and the vector is repeated in
                            the editor heading anyway. */}
                        <small className={unsaved ? "treatment-unsaved-flag" : undefined}>
                          {unsaved ? "Unsaved edits" : entry.path.vector}
                        </small>
                      </span>
                      <span className="treatment-row-risk">
                        <RiskPill value={entry.risk} showLabel={false} />
                        {residual !== null && <><IconChevronRight size={12} /><RiskPill value={residual} showLabel={false} /></>}
                      </span>
                      <span className={`treatment-decision-dot ${complete ? "decision-complete" : "decision-pending"}`} title={complete ? "Decision recorded" : entry.path.treatment ? "Incomplete decision" : "Decision required"} />
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>
      </aside>}

      <section className="assurance-editor" aria-label="Risk treatment editor">
        {!selected ? (
          <TreatmentEmptyState project={project} hasEntries={entries.length > 0} focused={focusPathId !== undefined} />
        ) : (
          <TreatmentEditor
            key={selected.path.id}
            entry={selected}
            focusHeading={focusPathId !== undefined}
            draft={draftFor(selected.path.id) ?? treatmentDraftFromPath(selected.path)}
            dirty={hasUnsavedDraft(selected)}
            onDraft={(draft) => setDraft(selected.path.id, draft)}
            onDiscardDraft={() => discardDraft(selected.path.id)}
          />
        )}
      </section>
    </>
  );
}

function TreatmentEditor({ entry, focusHeading, draft, dirty, onDraft, onDiscardDraft }: {
  focusHeading: boolean;
  entry: TreatmentEntry;
  draft: TreatmentDraft;
  dirty: boolean;
  onDraft: (draft: TreatmentDraft) => void;
  onDiscardDraft: () => void;
}) {
  const app = useApp();
  const { item, asset, threat, path, risk } = entry;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focusHeading) heading.current?.focus(); }, [focusHeading, path.id]);
  const existing = path.treatment;

  // The draft is owned by TreatmentPanel, not by this component: state held here would be
  // destroyed by the `key={path.id}` remount on every selection change, which is exactly
  // the rationale loss this panel had to stop.
  const { option, rationale, decidedBy, residualFeasibility, residualImpact } = draft;
  const update = (patch: Partial<TreatmentDraft>) => onDraft({ ...draft, ...patch });
  const setResidualFeasibility = (value: FeasibilityMetrics | undefined) => update({ residualFeasibility: value });
  const setResidualImpact = (value: ImpactRating | undefined) => update({ residualImpact: value });

  const impactSources = pathImpactSources(asset, path);
  const sourceImpact = impactSources[0]?.impact;
  const ratedImpact = sourceImpact && validImpact(sourceImpact) ? sourceImpact : null;
  const initialImpact = ratedImpact ? impactValue(ratedImpact) : "Unassessed";
  const initialFeasibility = validFeasibility(path.feasibility) ? path.feasibility : null;
  const af = treatmentAttackFeasibility(path, app.feasibilityMethod);
  const complete = treatmentComplete(path);
  const canSave = rationale.trim().length > 0;
  // `entry` (and everything it carries) comes from the project TreatmentPanel was passed,
  // but this component only has `app` in scope -- `app.current` is that same project.
  const model = riskModelOf(app.current);

  const draftRisk = residualRisk(asset, { ...path, treatment: { option, rationale, decidedBy, residualFeasibility, residualImpact } }, app.feasibilityMethod, model);
  const draftHasResidual = !!(residualFeasibility || residualImpact);
  const draftStatus = residualStatus(draftRisk, model);

  const mutatePath = (mutate: (target: AttackPath) => void, label: string) => {
    app.mutateProject((p) => {
      const target = p.items.find((i) => i.id === item.id)
        ?.assets.find((a) => a.id === asset.id)
        ?.threatScenarios.find((t) => t.id === threat.id)
        ?.attackPaths.find((ap) => ap.id === path.id);
      if (target) mutate(target);
    }, label);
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
    }, "Record risk treatment decision");
    // The decision is now recorded on the project, so there is no unsaved state left to
    // keep — dropping the draft is what makes the editor read back from the saved model.
    onDiscardDraft();
    app.toast("Risk treatment decision saved", "success");
  };

  const clearDecision = () => {
    mutatePath((target) => { target.treatment = undefined; }, "Clear risk treatment decision");
    onDiscardDraft();
    app.toast("Risk treatment decision cleared", "info");
  };

  return (
    <div className="treatment-editor-scroll">
      <div className="treatment-editor-heading">
        <span>{item.name} / {asset.name} / {threat.title}</span>
        <h3 ref={heading} tabIndex={-1}>{path.title}</h3>
        <div className="treatment-editor-badges">
          <Pill>{path.vector}</Pill>
          <RiskPill value={risk} />
          <Pill tone={complete ? "success" : "warn"}>{complete ? "Decision recorded" : existing ? "Incomplete decision" : "Needs decision"}</Pill>
          {dirty && <Pill tone="warn">Unsaved changes</Pill>}
          {existing?.decidedAt && <span className="muted-2 small">Last recorded {formatDate(existing.decidedAt)}{existing.decidedBy ? ` by ${existing.decidedBy}` : ""}</span>}
        </div>
      </div>

      <section className="treatment-editor-section">
        <div className="treatment-section-title"><span>01</span><div><b>Attack path record</b><small>Context carried from the TARA — this is why the initial risk is what it is.</small></div></div>
        <p className="muted small">{path.description || "No description recorded."}</p>
        <div className="row row-wrap gap-8 mb-8">
          <span className="small"><span className="muted-2">Initial impact:</span> {initialImpact} · {path.damageScenarioId ? impactSources[0]?.title : "Highest impact across asset damage scenarios"}</span>
          <span className="small"><span className="muted-2">Attack feasibility:</span> {af} · risk {risk}</span>
        </div>
        <FeasGrid m={path.feasibility} fullLabels />
      </section>

      <section className="treatment-editor-section">
        <div className="treatment-section-title"><span>02</span><div><b>Treatment decision</b><small>Avoid, reduce, share or retain — with the rationale an auditor will read.</small></div></div>
        <Field label="Decision" group>
          <SegmentedControl
            aria-label="Risk treatment decision"
            value={option}
            onChange={(value) => update({ option: value })}
            options={TREATMENT_OPTIONS.map((value) => ({ value, label: TREATMENT_LABELS[value] }))}
          />
        </Field>
        <Field label="Rationale" hint="Required. An empty or whitespace-only rationale cannot be saved." className="mt-10">
          <TextArea rows={4} value={rationale} onChange={(e) => update({ rationale: e.target.value })} placeholder="Explain why this option addresses the risk, and to what residual level." />
        </Field>
        <Field label="Decided by" className="mt-10">
          <TextInput value={decidedBy} onChange={(e) => update({ decidedBy: e.target.value })} placeholder="Optional — responsible engineer or reviewer" />
        </Field>
      </section>

      <section className="treatment-editor-section">
        <div className="treatment-section-title"><span>03</span><div><b>Residual risk</b><small>Leave both ratings blank if residual risk has not been assessed. If you rate only feasibility or impact, the other keeps its initial rating. A residual result is recorded when you save the decision with a rationale.</small></div></div>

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
              : initialFeasibility && <Button variant="ghost" size="sm" onClick={() => setResidualFeasibility({ ...initialFeasibility })}>Rate residual feasibility</Button>}
          </div>
          {/* The scale direction, worded as in AssetEditor's attack-path modal. These five
              numbers ascend in feasibility, not in attacker effort, and the cells' own
              tooltips ("Time the attacker needs", "Skill level required") read as effort —
              so the second place an engineer types them needs the same cue as the first.
              This grid feeds residual risk in the signed report. */}
          <small className="treatment-scale-hint">1 = very low — hard to execute … 5 = very high — easy to execute</small>
          {residualFeasibility && <FeasGrid m={residualFeasibility} fullLabels editable onChange={setResidualFeasibility} />}
        </div>

        <div className="treatment-residual-block">
          <div className="treatment-residual-head">
            <b>Residual impact</b>
            {residualImpact && <Button variant="ghost" size="sm" onClick={() => setResidualImpact(undefined)}>Clear</Button>}
            {!residualImpact && impactSources.length === 1 && ratedImpact && (
              <Button variant="ghost" size="sm" onClick={() => setResidualImpact({ ...ratedImpact })}>Rate residual impact</Button>
            )}
          </div>
          {!residualImpact && impactSources.length > 1 && (
            <Field label="Start residual impact from" hint="These damage scenarios share the highest initial impact. Choose which category ratings to use as the starting point.">
              <Select value="" onChange={(event) => {
                const source = impactSources.find((damage) => damage.id === event.target.value);
                if (source && validImpact(source.impact)) setResidualImpact({ ...source.impact });
              }} options={[{ value: "", label: "Choose a damage scenario" }, ...impactSources.map((damage) => ({
                value: damage.id, label: [recordRef(app.current, damage.id), damage.title].filter(Boolean).join(" · "),
              }))]} />
            </Field>
          )}
          {residualImpact && (
            <div className="grid-2">
              {IMPACT_CATEGORY_LABELS.map((c) => (
                <Field key={c.key} label={<span>{c.label} <span className="muted-2">({c.hint})</span></span>}>
                  <NumSelect value={residualImpact[c.key]} max={4} onChange={(v) => update({ residualImpact: { ...residualImpact, [c.key]: v } })} />
                </Field>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="treatment-editor-actions">
        <div className="row-wrap">
          {existing && <Button variant="danger" size="sm" onClick={clearDecision}>Clear decision</Button>}
          {dirty && <Button variant="ghost" size="sm" onClick={onDiscardDraft}>Discard changes</Button>}
        </div>
        {dirty
          ? <span className="treatment-unsaved-note">Not recorded yet — this edit is kept while you look at other paths, but only Save writes it to the project.</span>
          : <span />}
        <Button variant="accent" size="sm" icon={<IconCheck size={14} />} disabled={!canSave} onClick={save}>Save decision</Button>
      </div>
    </div>
  );
}
