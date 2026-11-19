// Asset detail editor: damage scenarios, threat scenarios, attack paths, controls, risk
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { GuidedEditorRequest } from "../../lib/guided-next-task";
import { ControlEvidenceButton } from "../assurance/TestEvidenceList";
import { ControlPathFields } from "./ControlPathFields";
import { StepHelp } from "../StepHelp";
import { useApp, type AssetRecordKind, type AssetRecordSelection } from "../../lib/store";
import {
  FEAS_METRIC_LABELS, IMPACT_CATEGORY_LABELS, THREAT_STATUS_LABELS, attackFeasibility,
  attackPathRisk, assessmentGap, pathDamageIssue, firstInvalidImpactCategory, validImpact, assetMaxImpact, asilOf, damageAsil, hasRationale, impactValue, isSafetyRelevant,
  threatAsil, threatRisk, uid, unratedFeasibility, unratedImpact,
} from "../../lib/engine";
import { riskModelOf } from "../../lib/risk-model";
import { controlEvidenceSummary } from "../../lib/control-evidence";
import type { Asset, Asil, AttackPath, Control, ControlStatus, DamageScenario, InitialFeasibilityMetrics, HaraRating, HazardousEvent, InitialImpactRating, Project, RiskValue, SafetyGoal, StrideCat, ThreatScenario, ThreatStatus } from "../../lib/types";
import { Button, Card, Field, IconBtn, Modal, Pill, RecordRef, RiskPill, Select, StridePill, TextArea, TextInput } from "../ui";
import { IconChevronDown, IconChevronRight, IconEdit, IconPlus, IconTrash } from "../icons";
import { SEC_PROP_LABELS } from "../../lib/engine";
import { HARA_SCALE } from "../../lib/safety";
import { hazardousEventSearchHit, type SafetyDamagePosition } from "../../lib/search";
import { recordRef } from "../../lib/record-refs";
import {
  CONTROL_STATUSES, CONTROL_STATUS_LABELS, controlUsage, controlsOf, linkControlToThreat, linkControlsByTitle, matchControls, newControl, pruneControlLinks,
  type ResolvedControl,
} from "../../lib/controls";

const STRIDE: StrideCat[] = ["spoofing", "tampering", "repudiation", "informationDisclosure", "denialOfService", "elevationOfPrivilege"];

// Exported so other TARA-adjacent editors (e.g. assurance/TreatmentPanel's residual
// ratings) reuse the same rating controls instead of re-implementing them.
export function NumSelect({ value, max, onChange, autoFocus }: {
  value: number; max: number; onChange: (v: number) => void; autoFocus?: boolean;
}) {
  const valid = Number.isInteger(value) && value >= 0 && value <= max;
  return (
    <select className="input select" value={valid ? value : ""} autoFocus={autoFocus} onChange={(e) => onChange(Number(e.target.value))}>
      {!valid && <option value="" disabled>Needs rating</option>}
      {Array.from({ length: max + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}
    </select>
  );
}

export function FeasGrid<T extends InitialFeasibilityMetrics>({ m, editable, onChange, ariaLabelPrefix, fullLabels = false }: {
  m: T; editable?: boolean; onChange?: (m: T) => void; ariaLabelPrefix?: string; fullLabels?: boolean;
}) {
  return (
    <div className="feas-grid">
      {FEAS_METRIC_LABELS.map((f) => (
        <div className="feas-cell" key={f.key} title={f.hint}>
          <b>{m[f.key] ?? "—"}</b>
          <span>{fullLabels ? f.label : f.label.slice(0, 3).toUpperCase()}</span>
          {editable && onChange && (
            <select
              className="input select feas-cell-select"
              aria-label={ariaLabelPrefix ? `${f.label} — ${ariaLabelPrefix}` : f.label}
              value={m[f.key] ?? ""}
              onChange={(e) => onChange({ ...m, [f.key]: Number(e.target.value) })}
            >
              {m[f.key] === null && <option value="" disabled>Unrated</option>}
              {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------- modals ----------------

// Pure record builders for the three editor modals. Each spreads the record being
// edited FIRST, so a field the modal does not own (threat status, its justification,
// attack method, architecture rule-pack provenance, a recorded treatment decision)
// survives a title edit. Before this, each modal rebuilt the record from the six or
// so fields it displayed and silently deleted the rest — an OEM-signed treatment
// decision vanished when its attack path was renamed.
export function buildDamageRecord(
  initial: DamageScenario | undefined,
  draft: { title: string; description: string; impact: InitialImpactRating; hara?: HaraRating; safetyGoalId: string; impactRationale: string },
): DamageScenario {
  return {
    ...initial,
    id: initial?.id ?? uid("dmg"),
    title: draft.title.trim(),
    description: draft.description,
    impact: draft.impact,
    hara: draft.hara,
    safetyGoalId: draft.safetyGoalId || undefined,
    impactRationale: draft.impactRationale.trim() || undefined,
  };
}

export function buildThreatRecord(
  initial: ThreatScenario | undefined,
  draft: { title: string; description: string; stride: StrideCat },
): ThreatScenario {
  return {
    ...initial,
    id: initial?.id ?? uid("thr"),
    title: draft.title.trim(),
    description: draft.description,
    stride: draft.stride,
    attackPaths: initial?.attackPaths ?? [],
    controlLinks: initial?.controlLinks ?? [],
  };
}

export function buildPathRecord(
  initial: AttackPath | undefined,
  draft: { title: string; description: string; vector: string; damageScenarioId: string; feasibility: InitialFeasibilityMetrics; feasibilityRationale: string },
): AttackPath {
  return {
    ...initial,
    id: initial?.id ?? uid("atk"),
    title: draft.title.trim(),
    description: draft.description,
    vector: draft.vector,
    damageScenarioId: draft.damageScenarioId || undefined,
    feasibility: draft.feasibility,
    feasibilityRationale: draft.feasibilityRationale.trim() || undefined,
  };
}

/**
 * `offeredPathIds`, when given, is the set of attack paths the modal actually showed
 * checkboxes for. The draft's link list is seeded from the link being edited, so a link
 * to a path deleted since the record was written would otherwise be saved straight back;
 * filtering here means a save can only ever record links the engineer could see.
 *
 * A control is a project-wide record now (`project.controls`); this builds the record
 * itself (spreading `initial` first, same as every other modal builder here, so a field
 * this modal doesn't show survives a save) and the attack-path ids for the *link* back to
 * the threat separately, since those two live in different places in the project.
 */
export function buildControlDraft(
  initial: Control | undefined,
  draft: { title: string; description: string; owner: string; attackPathIds: string[] },
  offeredPathIds?: readonly string[],
): { control: Control; attackPathIds: string[] | undefined } {
  const offered = offeredPathIds && new Set(offeredPathIds);
  const attackPathIds = offered ? draft.attackPathIds.filter((id) => offered.has(id)) : draft.attackPathIds;
  return {
    control: { ...(initial ?? newControl()), title: draft.title.trim(), description: draft.description.trim() || undefined, owner: draft.owner.trim() || undefined },
    attackPathIds: attackPathIds.length ? attackPathIds : undefined,
  };
}

/**
 * Registry controls the add-control input's suggestion list offers for `query`, excluding
 * whatever `threat` already links -- pulled out of the render body so the render itself stays
 * a plain `matchControls` call away from static (AssetEditor.test.tsx renders this component
 * under `renderToStaticMarkup`, which never opens the add-control input, so the suggestion
 * *list* is exercised here directly rather than through a render no static test can trigger).
 */
export function controlSuggestions(
  project: Pick<Project, "controls"> | null,
  threat: Pick<ThreatScenario, "controlLinks">,
  query: string,
  refOf: (id: string) => string | undefined,
): Control[] {
  if (!project) return [];
  return matchControls(project, query, (threat.controlLinks ?? []).map((l) => l.controlId), refOf);
}

function AsilPill({ asil }: { asil: Asil }) {
  const tone = asil === "D" ? "danger" : asil === "C" ? "warn" : asil === "B" ? "info" : asil === "A" ? "success" : "default";
  return <Pill tone={tone as "danger" | "warn" | "info" | "success" | "default"}>ASIL {asil}</Pill>;
}

function DamageModal({ focusRationale, focusImpact, onClose, initial, onSave, safetyGoals }: {
  focusRationale: boolean; onClose: () => void; initial?: DamageScenario; focusImpact: boolean; onSave: (d: DamageScenario) => void;
  safetyGoals: { value: string; label: string }[];
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [impact, setImpact] = useState<InitialImpactRating>(() => initial?.impact ?? unratedImpact());
  const [ratings, setRatings] = useState<Partial<HaraRating>>(initial?.hara ?? {});
  const [safetyGoalId, setSafetyGoalId] = useState(initial?.safetyGoalId ?? "");
  const [impactRationale, setImpactRationale] = useState(initial?.impactRationale ?? "");
  const firstInvalidImpact = firstInvalidImpactCategory(impact);
  const { severity, exposure, controllability } = ratings;
  const hara = severity !== undefined && exposure !== undefined && controllability !== undefined
    ? { severity, exposure, controllability } : undefined;
  const partialRatings = !hara && (severity !== undefined || exposure !== undefined || controllability !== undefined);
  const asil = hara && asilOf(hara.severity, hara.exposure, hara.controllability);
  const save = () => {
    if (!title.trim() || partialRatings) return;
    onSave(buildDamageRecord(initial, { title, description, impact, hara, safetyGoalId, impactRationale }));
    onClose();
  };
  return (
    <Modal open title={initial ? "Edit damage scenario" : "Add damage scenario"} onClose={onClose} width={600}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!title.trim() || partialRatings}>Save</Button></>}>
      <StepHelp topic="harm" />
      <Field label="Title"><TextInput autoFocus={!focusRationale && !focusImpact} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Loss of braking control" /></Field>
      <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="grid-2">
        {IMPACT_CATEGORY_LABELS.map((c) => (
          <Field key={c.key} label={<span>{c.label} <span className="muted-2">({c.hint})</span></span>}>
            <Select autoFocus={focusImpact && firstInvalidImpact?.key === c.key} aria-label={c.label + " impact"} value={impact[c.key] ?? ""}
              onChange={(event) => setImpact({ ...impact, [c.key]: event.target.value === "" ? null : Number(event.target.value) })}
              options={[{ value: "", label: "Unrated" }, ...[0, 1, 2, 3, 4].map((v) => ({ value: String(v), label: String(v) }))]} />
          </Field>
        ))}
      </div>
      <div className="muted small">Impact value: <b>{firstInvalidImpact ? "Needs assessment" : impactValue(impact)}</b>{firstInvalidImpact && " · You can save now and finish rating later."}</div>
      <Field label="Impact rationale" hint="Why these ratings? Reviewers read this."><TextArea autoFocus={focusRationale} value={impactRationale} onChange={(e) => setImpactRationale(e.target.value)} /></Field>

      <div className="section-title section-title-tight">Functional safety (ISO 26262)</div>
      <div className="grid-3">
        {([["severity", "Severity S"], ["exposure", "Exposure E"], ["controllability", "Controllability C"]] as const).map(([key, label]) => (
          <Field key={key} label={label}><Select value={ratings[key] ?? ""} onChange={(event) => {
            const value = event.target.value;
            setRatings((previous) => ({ ...previous, [key]: value === "" ? undefined : Number(value) }));
          }} options={[{ value: "", label: "Not rated" }, ...HARA_SCALE[key].map((rating) => ({ value: String(rating.value), label: rating.code }))]} /></Field>
        ))}
      </div>
      <div className="row row-wrap gap-10">
        <span className="small muted">Damage scenario ASIL</span>
        {asil ? <AsilPill asil={asil} /> : <Pill>Not rated</Pill>}
        {partialRatings && <small>Complete all three ratings or clear them to save.</small>}
        {(hara || partialRatings) && <Button variant="ghost" size="sm" onClick={() => setRatings({})}>Clear safety ratings</Button>}
      </div>
      <Field label="Safety goal">
        <Select value={safetyGoalId} onChange={(e) => setSafetyGoalId(e.target.value)}
          options={[{ value: "", label: "— none —" }, ...safetyGoals]} />
      </Field>
    </Modal>
  );
}

function ThreatModal({ open, onClose, initial, onSave }: {
  open: boolean; onClose: () => void; initial?: ThreatScenario; onSave: (t: ThreatScenario) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [stride, setStride] = useState<StrideCat>(initial?.stride ?? "tampering");
  React.useEffect(() => {
    if (open) {
      setTitle(initial?.title ?? "");
      setDescription(initial?.description ?? "");
      setStride(initial?.stride ?? "tampering");
    }
  }, [open, initial]);
  const save = () => {
    if (!title.trim()) return;
    onSave(buildThreatRecord(initial, { title, description, stride }));
    onClose();
  };
  return (
    <Modal open={open} title={initial ? "Edit threat scenario" : "Add threat scenario"} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!title.trim()}>Save</Button></>}>
      <StepHelp topic="threat" />
      <Field label="Title"><TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Arbitrary CAN frame injection" /></Field>
      <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="STRIDE category">
        <Select value={stride} onChange={(e) => setStride(e.target.value as StrideCat)}
          options={STRIDE.map((s) => ({ value: s, label: s }))} />
      </Field>
    </Modal>
  );
}

function PathModal({ focusRationale, focusDamageLink, onClose, initial, damageOptions, onSave }: {
  focusRationale: boolean; onClose: () => void; initial?: AttackPath; focusDamageLink: boolean;
  damageOptions: { value: string; label: string }[]; onSave: (p: AttackPath) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [vector, setVector] = useState(initial?.vector ?? "remote");
  const [damageScenarioId, setDamageScenarioId] = useState(initial?.damageScenarioId ?? "");
  const [feas, setFeas] = useState<InitialFeasibilityMetrics>(() => initial?.feasibility ?? unratedFeasibility());
  const [feasibilityRationale, setFeasibilityRationale] = useState(initial?.feasibilityRationale ?? "");
  const savedLink = initial?.damageScenarioId;
  const missingLink = savedLink && !damageOptions.some(option => option.value === savedLink);
  const save = () => {
    if (!title.trim()) return;
    onSave(buildPathRecord(initial, { title, description, vector, damageScenarioId, feasibility: feas, feasibilityRationale }));
    onClose();
  };
  return (
    <Modal open title={initial ? "Edit attack path" : "Add attack path"} onClose={onClose} width={620}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!title.trim()}>Save</Button></>}>
      <StepHelp topic="path" />
      <Field label="Title"><TextInput autoFocus={!focusRationale && !focusDamageLink} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. CAN injector on OBD-II" /></Field>
      <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="grid-2">
        <Field label="Attack vector">
          <Select value={vector} onChange={(e) => setVector(e.target.value)}
            options={["remote", "adjacent network", "local network", "local wireless", "physical"].map((v) => ({ value: v, label: v }))} />
        </Field>
        <Field label="Linked damage scenario (optional)">
          <Select autoFocus={focusDamageLink} value={damageScenarioId} onChange={(e) => setDamageScenarioId(e.target.value)}
            options={[
              ...(missingLink ? [{ value: savedLink, label: `Missing damage scenario · ${savedLink}` }] : []),
              { value: "", label: "Use highest impact on this asset" }, ...damageOptions,
            ]} />
        </Field>
      </div>
      <Field label="Attack feasibility (1 = very low — hard to execute … 5 = very high — easy to execute)" hint="You can save partial ratings. Risk is calculated once all five factors and the impact are assessed." group>
        <FeasGrid m={feas} editable onChange={setFeas} fullLabels />
      </Field>
      <Field label="Feasibility rationale" hint="Why these five ratings? Reviewers read this."><TextArea autoFocus={focusRationale} value={feasibilityRationale} onChange={(e) => setFeasibilityRationale(e.target.value)} /></Field>
    </Modal>
  );
}

function ControlModal({ onClose, initial, threat, refOf, onSave }: {
  onClose: () => void; initial: ResolvedControl; threat?: ThreatScenario;
  refOf: (id: string) => string | undefined; onSave: (control: Control, attackPathIds: string[] | undefined) => void;
}) {
  const [title, setTitle] = useState(initial.control.title);
  const [description, setDescription] = useState(initial.control.description ?? "");
  const [owner, setOwner] = useState(initial.control.owner ?? "");
  const [attackPathIds, setAttackPathIds] = useState<string[]>(initial.link.attackPathIds ?? []);
  const attackPaths = threat?.attackPaths ?? [];
  const linkExists = threat?.controlLinks?.some(link => link.controlId === initial.control.id);
  const livePathIds = new Set(attackPaths.map(path => path.id));
  const issue = !linkExists ? "This control is no longer linked to the threat."
    : attackPathIds.some(id => !livePathIds.has(id)) ? "A selected path was removed. Reopen the control to review its current scope." : "";
  const save = () => {
    if (!title.trim() || issue) return;
    const draft = buildControlDraft(initial.control, { title, description, owner, attackPathIds }, [...livePathIds]);
    onSave(draft.control, draft.attackPathIds);
    onClose();
  };
  return (
    <Modal open title="Edit control" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!title.trim() || !!issue}>Save</Button></>}>
      {issue && <p role="status">{issue}</p>}
      <Field label="Title"><TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Rotate session keys" /></Field>
      <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="Owner"><TextInput value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner" /></Field>
      <ControlPathFields paths={attackPaths} selected={attackPathIds} onChange={setAttackPathIds} refOf={refOf} />
    </Modal>
  );
}

// ---------------- record selection (Phase 4 Task 12) ----------------
//
// Damage scenarios, threat scenarios, attack paths and mitigations had no
// selection concept anywhere in the app before this -- a search result for
// one of these four kinds landed on the right asset (TARAView.tsx) but left
// the user to re-scan a list that, in a real TARA, is the largest by an
// order of magnitude. `assetRecordSelection` (a prop, threaded down from
// TARAView.tsx's own `recordSelection` state -- see store.tsx's
// `resolveAssetRecordSelection` for why TARAView has to be the one holding
// it) is that selection: which single record among the four kinds a search
// result named, so this component can highlight its row and make sure it's
// actually visible.
//
// The four functions below are every *decision* the resulting effect makes,
// extracted so they're directly unit-testable with no DOM (AssetEditor.test.tsx)
// the same way store.tsx's resolve*/assuranceTabFor* pair are -- the effect
// itself (expanding a Set, calling scrollIntoView) stays untestable under
// this repo's node-environment vitest config, same as every other Tier-1
// consuming effect this phase added (see store.tsx's own doc and the task
// reports on Task 11/its follow-up).

/** The DOM id a record's row renders with -- shared between the JSX below
 *  (so the row actually has this id) and the scroll-into-view effect (so it
 *  targets the same string), rather than two independently-typed template
 *  literals that could silently drift apart. */
export function recordDomId(kind: AssetRecordKind, id: string): string {
  return `asset-record-${kind}-${id}`;
}

/** Whether the row for `kind`+`id` is the one `selection` names -- the
 *  single source of truth every row's `className` and `id` below reads,
 *  so "is this row selected" is asserted once as a pure boolean, not
 *  re-derived inline at each of the four render sites where a typo (wrong
 *  field, wrong kind literal) could silently make one of them permanently
 *  false or permanently true. */
export function isRecordSelected(selection: AssetRecordSelection | null, kind: AssetRecordKind, id: string): boolean {
  return selection?.kind === kind && selection.id === id;
}

/** Appends the selected-state modifier class -- and only that, so a
 *  selected row differs from its own unselected state by exactly one
 *  class, never a whole separate class string that could drift from the
 *  base rules in views.css. */
export function recordRowClass(base: string, selected: boolean): string {
  return selected ? `${base} is-selected` : base;
}

/**
 * Which threat scenario (if any) must be in `expandedThreats` for
 * `selection`'s own content to actually be visible. A highlight inside a
 * collapsed section is invisible -- the same "mechanism works, user sees
 * nothing" failure this phase has hit three times before (per this task's
 * brief) -- so an attack path's *parent* threat must expand (its rows only
 * render at all when `expanded`, per the JSX below), and a threat scenario
 * itself must expand (its own head row is visible either way, but arriving
 * on a threat search result should show what was searched for -- the
 * threat's own description/status/controls -- not just its collapsed
 * head). A damage scenario is never nested under a threat, so it never
 * needs one expanded.
 */
export function threatIdToExpandFor(selection: AssetRecordSelection | null): string | null {
  if (!selection) return null;
  if (selection.kind === "threat") return selection.id;
  if (selection.kind === "attackPath") return selection.threatId ?? null;
  return null;
}

/**
 * What the record selection becomes when the user clicks a threat card's
 * head (`toggleThreat` below).
 *
 * This exists because the selection is not only a highlight: `TARAView.tsx`
 * derives the Assistant's `ctx.threatId` from it, and three of the Copilot's
 * quick actions ("Attack paths", "Mitigations", "Feasibility") *write into
 * that threat* -- `applyGeneratedItems` pushes generated records into it and
 * stamps an `aiEvidence` entry naming it. A target pinned to whatever a
 * search last selected, while the engineer has since scrolled to and opened a
 * different threat, would silently write AI-generated content into the wrong
 * threat of a document that gets OEM sign-off. So opening a threat retargets:
 * the write target follows the engineer's actual focus.
 *
 * Collapsing clears the selection, but only when the selection actually
 * belongs to the threat being collapsed (its own card, or an attack path
 * nested inside it) -- collapsing some *other* card must not drop
 * a target the engineer is still working with. Clearing rather than keeping
 * is deliberate: a collapsed card's contents aren't on screen, so a target
 * left pointing inside one would be invisible again, which is the exact
 * failure this whole change exists to remove.
 */
export function threatToggleSelection(
  current: AssetRecordSelection | null,
  threatId: string,
  willExpand: boolean,
): AssetRecordSelection | null {
  if (willExpand) return { kind: "threat", id: threatId, threatId };
  return current?.threatId === threatId ? null : current;
}

/**
 * `selection` if the row it names still exists in `asset`, otherwise null.
 *
 * The reconcile every other panel in the app already does (FunctionalSafety's
 * `events.some(...)` guard, Assurance's own equivalents): a selection is a
 * pointer into a list the engineer can edit underneath it, and a pointer at a
 * deleted record must not survive. It is not only a stale highlight -- for a
 * `threat` selection, TARAView.tsx derives the Assistant's `ctx.threatId` from
 * this exact value and three Copilot quick actions *write into* that threat, so
 * a selection outliving its record aims generated content at a record that is
 * no longer there.
 *
 * Deliberately an existence check and nothing cleverer: it does not try to
 * follow a record to a new position -- every one of the three kinds is
 * looked up by that id directly, so a sibling being added, removed or
 * reordered around it never moves what this selection names.
 *
 * A control selection is not one of the three: controls are project-wide
 * registry records now, not rows of this `asset`, and `AssetRecordKind` has
 * no member for one -- the fallback below exists for exhaustiveness, not
 * because any live selection kind reaches it today.
 */
export function reconcileRecordSelection(asset: Asset, selection: AssetRecordSelection | null): AssetRecordSelection | null {
  if (!selection) return null;
  if (selection.kind === "damage") {
    return asset.damageScenarios.some((d) => d.id === selection.id) ? selection : null;
  }
  if (selection.kind === "threat") {
    return asset.threatScenarios.some((t) => t.id === selection.id) ? selection : null;
  }
  if (selection.kind === "attackPath") {
    return asset.threatScenarios.some((t) => t.attackPaths.some((p) => p.id === selection.id)) ? selection : null;
  }
  // Unreachable with today's three-member `AssetRecordKind` (every member is handled above)
  // -- kept because TS still requires an ending return here (it does not narrow an if-chain
  // without an `else` to `never`), and it is the correct answer if a fourth kind is ever added.
  return null;
}

function emptyPathDraft(threatId: string): { path: AttackPath; threatId: string } {
  return { threatId, path: { id: "", title: "", description: "", vector: "remote", feasibility: unratedFeasibility() } };
}

// ---------------- main ----------------

export function AssetEditor({ itemId, asset, assetRecordSelection = null, onSelectRecord, guidedRequest, onGuidedRequestHandled }: {
  itemId: string; asset: Asset;
  guidedRequest?: GuidedEditorRequest | null; onGuidedRequestHandled?: () => void;
  assetRecordSelection?: AssetRecordSelection | null;
  /** Retargets the selection TARAView.tsx holds -- see `threatToggleSelection`. */
  onSelectRecord?: (selection: AssetRecordSelection | null) => void;
}) {
  const app = useApp();
  const projectId = app.current?.id;
  const refOf = (id: string) => recordRef(app.current, id);
  const project = app.current;
  const model = useMemo(() => riskModelOf(project), [project]);
  // Which threats link each registry control -- read once per project change (not once per
  // threat row) so "shared · N threats" on every row of every threat card is one lookup, not
  // one full-project walk per control per render.
  const usage = useMemo(() => (project ? controlUsage(project) : new Map()), [project]);
  const eventsByDamage = useMemo(() => {
    const links = new Map<string, HazardousEvent[]>();
    for (const event of project?.functionalSafety?.hazardousEvents ?? []) {
      if (event.itemId !== itemId || (event.assetId && event.assetId !== asset.id)) continue;
      for (const id of new Set(event.linkedDamageScenarioIds)) {
        const events = links.get(id);
        if (events) events.push(event);
        else links.set(id, [event]);
      }
    }
    return links;
  }, [project?.functionalSafety?.hazardousEvents, itemId, asset.id]);
  const [open, setOpen] = useState<"damage" | "damage-rationale" | "damage-impact" | "threat" | "path" | "path-link" | "path-rationale" | "control" | null>(null);
  const [editingDamage, setEditingDamage] = useState<DamageScenario | null>(null);
  const [editingThreat, setEditingThreat] = useState<ThreatScenario | null>(null);
  const [editingPath, setEditingPath] = useState<{ path: AttackPath; threatId: string } | null>(null);
  const [editingControl, setEditingControl] = useState<{ resolved: ResolvedControl; threatId: string } | null>(null);
  // Seeded from the incoming selection rather than always empty, so a search
  // hit that mounts this editor cold renders its target's parent threat
  // already open in the *first* commit -- the row is then in the markup for
  // the effect below to find, and there's no expanded-a-frame-later flash.
  // A lazy initializer runs on mount only, and this component stays mounted
  // when the selection changes while the user is already on this view (React
  // reconciles it in place -- TARAView.tsx renders it at a fixed position
  // with no `key`), which is precisely the case Task 11 existed to fix. So
  // this covers the mount path and the effect below still owns the update
  // path; neither one is redundant.
  const [expandedThreats, setExpandedThreats] = useState<Set<string>>(() => {
    const id = threatIdToExpandFor(assetRecordSelection);
    return id ? new Set([id]) : new Set();
  });
  const [controlDraft, setControlDraft] = useState<string>("");
  const [controlThreatId, setControlThreatId] = useState<string | null>(null);

  useEffect(() => {
    if (!guidedRequest || guidedRequest.projectId !== projectId || guidedRequest.target.itemId !== itemId || guidedRequest.target.assetId !== asset.id) return;
    const { action, target } = guidedRequest;
    const threat = asset.threatScenarios.find(t => t.id === target.threatId);
    if (action === "add-damage") { setEditingDamage(null); setOpen("damage"); }
    if (action === "edit-damage") {
      const damage = asset.damageScenarios.find(d => d.id === target.id);
      if (damage) { setEditingDamage(damage); setOpen(guidedRequest.focusRationale ? "damage-rationale" : validImpact(damage.impact) ? "damage" : "damage-impact"); }
    }
    if (action === "add-threat") { setEditingThreat(null); setOpen("threat"); }
    if (action === "add-path" && threat) { setEditingPath(emptyPathDraft(threat.id)); setOpen("path"); }
    if (action === "edit-path" && threat) {
      const path = threat.attackPaths.find(p => p.id === target.id);
      if (path) { setEditingPath({ path, threatId: threat.id }); setOpen(guidedRequest.focusRationale ? "path-rationale" : "path"); }
    }
    if ((action === "add-control" || action === "review-controls") && threat) {
      setExpandedThreats(prev => new Set(prev).add(threat.id));
      if (action === "add-control") { setControlThreatId(threat.id); setControlDraft(""); }
    }
    onGuidedRequestHandled?.();
  }, [guidedRequest, projectId, itemId, asset, onGuidedRequestHandled]);

  // The one selection value this editor produced itself (`toggleThreat`
  // below), held by identity so the reveal effect can skip it. A record the
  // engineer just clicked is by definition already on screen and under the
  // pointer; re-running the reveal for it would fight the click twice over --
  // `threatIdToExpandFor` returns a threat selection's own id, so collapsing
  // a card would immediately re-expand it, and every open would yank the row
  // it just hit to the centre of the pane. Only a selection that arrived
  // from elsewhere (a global-search hit, relayed down by TARAView.tsx) names
  // a row the engineer cannot currently see.
  const selfSelectedRef = useRef<AssetRecordSelection | null>(null);

  // `assetRecordSelection` only changes reference when TARAView.tsx's own
  // effect actually applies a fresh, genuine record hit (never on that
  // effect's own pendingSelection-clearing echo -- see store.tsx's
  // resolveAssetRecordSelection doc) -- so unlike every Tier-1 view's own
  // pendingSelection-keyed effect, this one needs no echo guard of its own:
  // the value handed down here is already echo-free by the time it gets
  // here. Runs on every mount (a fresh navigation into this exact asset)
  // and every time the prop changes while mounted (reselecting within the
  // asset that's already open), which is the same "arrives cold or arrives
  // while already here" pair Task 11's own consuming effects cover.
  useEffect(() => {
    if (!assetRecordSelection) return;
    if (selfSelectedRef.current === assetRecordSelection) return;
    const expandId = threatIdToExpandFor(assetRecordSelection);
    if (expandId) {
      setExpandedThreats((prev) => (prev.has(expandId) ? prev : new Set(prev).add(expandId)));
    }
    if (typeof document === "undefined" || typeof requestAnimationFrame === "undefined") return;
    // A cold navigation already rendered the expanded row. Only a newly
    // expanded threat needs another frame before its path exists in the DOM.
    const targetId = recordDomId(assetRecordSelection.kind, assetRecordSelection.id);
    const reveal = (row: HTMLElement) => {
      row.scrollIntoView({ block: "center" });
      if (assetRecordSelection.focusRecord) row.focus({ preventScroll: true });
      if (assetRecordSelection.focusAssessment) {
        if (assetRecordSelection.kind === "threat") {
          row.querySelector<HTMLButtonElement>(".add-attack-path")?.focus({ preventScroll: true });
          return;
        }
        const fields = row.querySelectorAll<HTMLSelectElement>(".feas-cell-select");
        const target = row.querySelector<HTMLButtonElement>(".repair-path-impact") ?? Array.from(fields).find(field => field.value === "") ?? row;
        target.focus({ preventScroll: true });
      }
    };
    const row = document.getElementById(targetId);
    if (row) { reveal(row); return; }
    const raf = requestAnimationFrame(() => {
      const expandedRow = document.getElementById(targetId);
      if (expandedRow) reveal(expandedRow);
    });
    return () => cancelAnimationFrame(raf);
  }, [assetRecordSelection]);

  // Drops a selection whose row no longer exists -- the engineer deleted the
  // record while it was selected. In an effect, never in the render body: a
  // render-path write into TARAView's state is the autosave-loop hazard this
  // phase has already paid for once. Re-runs whenever `asset` changes identity,
  // which `mutateProject` guarantees for every edit to it. Terminates in one
  // step: `reconcileRecordSelection(asset, null)` is null, so the follow-up
  // render finds nothing left to reconcile.
  useEffect(() => {
    const next = reconcileRecordSelection(asset, assetRecordSelection);
    if (next !== assetRecordSelection) onSelectRecord?.(next);
  }, [asset, assetRecordSelection, onSelectRecord]);

  const mutate = (fn: (a: Asset) => void, label: string) => {
    app.mutateProject((p) => {
      const item = p.items.find((i) => i.id === itemId);
      const a = item?.assets.find((x) => x.id === asset.id);
      if (a) fn(a);
    }, label);
  };

  const saveDamage = (d: DamageScenario) => {
    mutate((a) => {
      const idx = a.damageScenarios.findIndex((x) => x.id === d.id);
      if (idx >= 0) a.damageScenarios[idx] = d; else a.damageScenarios.push(d);
    }, editingDamage ? "Edit damage scenario" : "Add damage scenario");
  };
  const saveThreat = (t: ThreatScenario) => {
    mutate((a) => {
      const idx = a.threatScenarios.findIndex((x) => x.id === t.id);
      if (idx >= 0) a.threatScenarios[idx] = t; else a.threatScenarios.push(t);
    }, editingThreat ? "Edit threat scenario" : "Add threat scenario");
  };
  const savePath = (threatId: string, p: AttackPath) => {
    // `editingPath.path.id` is the sentinel "" set by the "Add attack path" button
    // (below) until PathModal's own Save assigns a real uid — so this is "" only when
    // the modal opened on a fresh path, never once a real path is being edited.
    const isNew = editingPath?.path.id === "";
    mutate((a) => {
      const t = a.threatScenarios.find((x) => x.id === threatId);
      if (!t) return;
      const idx = t.attackPaths.findIndex((x) => x.id === p.id);
      if (idx >= 0) t.attackPaths[idx] = p; else t.attackPaths.push(p);
    }, isNew ? "Add attack path" : "Edit attack path");
  };
  const removeDamage = (id: string) => mutate((a) => { a.damageScenarios = a.damageScenarios.filter((x) => x.id !== id); }, "Delete damage scenario");
  const removeThreat = (id: string) => mutate((a) => { a.threatScenarios = a.threatScenarios.filter((x) => x.id !== id); }, "Delete threat scenario");
  const removePath = (threatId: string, path: AttackPath) => {
    const label = refOf(path.id) ?? path.title;
    let deleted = false;
    let unlinked = 0;
    let nextPathId: string | undefined;
    mutate(a => {
      const threat = a.threatScenarios.find(entry => entry.id === threatId);
      if (!threat) return;
      const index = threat.attackPaths.findIndex(entry => entry.id === path.id);
      if (index < 0) return;
      threat.attackPaths.splice(index, 1);
      nextPathId = (threat.attackPaths[index] ?? threat.attackPaths[index - 1])?.id;
      const links = threat.controlLinks ?? [];
      threat.controlLinks = pruneControlLinks(threat);
      unlinked = links.length - threat.controlLinks.length;
      deleted = true;
    }, `Delete attack path ${label}`);
    if (!deleted) return;
    const scope = unlinked ? ` · ${unlinked} control${unlinked === 1 ? "" : "s"} unlinked from this threat` : "";
    app.toast(`Deleted ${label}${scope}`, "info");
    const next = nextPathId ? document.getElementById(recordDomId("attackPath", nextPathId))
      : document.getElementById(recordDomId("threat", threatId))?.querySelector<HTMLButtonElement>(".add-attack-path");
    next?.focus();
  };

  const toggleThreat = (id: string) => {
    const willExpand = !expandedThreats.has(id);
    setExpandedThreats((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    const next = threatToggleSelection(assetRecordSelection, id, willExpand);
    if (next === assetRecordSelection) return;
    // Recorded before handing it up so the reveal effect above -- which fires
    // on the very next commit, once this value lands back as a prop -- can
    // tell it apart from a search hit by identity.
    selfSelectedRef.current = next;
    onSelectRecord?.(next);
  };

  // Controls live on the project (`p.controls`), not on this asset, so every one of these
  // five handlers mutates through `app.mutateProject` directly rather than through `mutate`
  // above (which only ever reaches into this one asset). `threatIn` re-finds the threat
  // inside that project draft the same way `mutate` re-finds the asset -- never captured
  // from the render closure, which `mutateProject` (immer) would otherwise stale-write into.
  const threatIn = (p: Project, threatId: string) => p.items.find((i) => i.id === itemId)?.assets.find((x) => x.id === asset.id)?.threatScenarios.find((x) => x.id === threatId);
  const saveControl = (threatId: string, control: Control, attackPathIds: string[] | undefined) => app.mutateProject(p => {
    const link = threatIn(p, threatId)?.controlLinks?.find(entry => entry.controlId === control.id);
    const stored = p.controls?.find(entry => entry.id === control.id);
    if (!stored || !link) return;
    stored.title = control.title;
    stored.description = control.description;
    stored.owner = control.owner;
    link.attackPathIds = attackPathIds;
  }, "Edit control");
  const unlinkFromThreat = (threatId: string, controlId: string) => mutate((a) => {
    const t = a.threatScenarios.find((x) => x.id === threatId);
    if (t) t.controlLinks = (t.controlLinks ?? []).filter((l) => l.controlId !== controlId);
  }, "Unlink control");
  const linkExisting = (threatId: string, controlId: string) => mutate((a) => {
    const t = a.threatScenarios.find((x) => x.id === threatId);
    if (t) linkControlToThreat(t, controlId);
  }, "Link control");
  const addControl = (threatId: string) => {
    const title = controlDraft.trim();
    if (!title) return;
    app.mutateProject((p) => { const t = threatIn(p, threatId); if (t) linkControlsByTitle(p, t, [title]); }, "Add control");
    setControlDraft("");
    setControlThreatId(null);
  };
  const setControlStatus = (id: string, status: ControlStatus) => app.mutateProject((p) => { const c = p.controls?.find((x) => x.id === id); if (c) c.status = status; }, "Update control status");
  const setControlOwner = (id: string, owner: string) => app.mutateProject((p) => { const c = p.controls?.find((x) => x.id === id); if (c) c.owner = owner; }, "Update control owner");

  const safetyOrigin = assetRecordSelection?.safetyOrigin;
  const openEvent = (event: HazardousEvent, origin?: SafetyDamagePosition) => {
    const itemName = project?.items.find(item => item.id === event.itemId)?.name ?? "Unknown item";
    app.setPendingSelection({ ...hazardousEventSearchHit(event, itemName), intent: "inspect", safetyOrigin: origin });
    app.setView("safety");
  };
  const returnToSafety = (origin: SafetyDamagePosition) => {
    const event = project?.functionalSafety?.hazardousEvents.find(candidate => candidate.id === origin.eventId);
    if (event) return openEvent(event, origin);
    if (origin.tab === "interface") app.openSection("safetyInterface");
    else app.setView("safety");
    app.toast("The original hazardous event was removed from this analysis.");
  };
  const maxImpact = asset.damageScenarios.length && asset.damageScenarios.every((d) => validImpact(d.impact)) ? assetMaxImpact(asset) : "Needs assessment";
  const damageOptions = asset.damageScenarios.map((d) => ({ value: d.id, label: [refOf(d.id) ?? d.id, d.title].join(" · ") }));
  const itemSafetyGoals = app.current?.items.find((i) => i.id === itemId)?.safetyGoals ?? [];
  const safetyGoalOptions = itemSafetyGoals.map((g: SafetyGoal) => ({ value: g.id, label: `${g.title} (ASIL ${g.asil})` }));

  return (
    <div className="col">
      {/* header */}
      <Card>
        <div className="row justify-between">
          <div>
            <div className="card-title asset-title"><RecordRef value={refOf(asset.id)} /> {asset.name}</div>
            <div className="card-subtitle">{asset.description || "No description"}</div>
          </div>
          <Pill tone="accent">impact value {maxImpact}</Pill>
        </div>
        <div className="row row-wrap mt-10">
          {asset.securityProperties.map((sp) => (
            <Pill key={sp}>{SEC_PROP_LABELS[sp]}</Pill>
          ))}
        </div>
      </Card>

      {/* damage scenarios */}
      <div className="section-title">Damage scenarios</div>
      <Card>
        {asset.damageScenarios.length === 0 && (
          <div className="muted small mb-10">No damage scenarios yet — describe the harm if this asset is compromised.</div>
        )}
        {asset.damageScenarios.map((d) => (
          <div key={d.id} role="group" tabIndex={-1} aria-label={`Damage scenario ${d.title}`} id={recordDomId("damage", d.id)} className={recordRowClass("path-row", isRecordSelected(assetRecordSelection, "damage", d.id))}>
            <div className="col flex-1 gap-4">
              <div className="row row-wrap gap-8">
                <RecordRef value={refOf(d.id)} /><b className="fs-sm">{d.title}</b>
                {validImpact(d.impact) ? <>
                  <RiskPill value={impactValue(d.impact) as RiskValue} showLabel={false} />
                  <span className="muted-2 small">impact {impactValue(d.impact)}</span>
                </> : <Pill tone="warn">Impact needs review</Pill>}
                {damageAsil(d) && <AsilPill asil={damageAsil(d)!} />}
                {d.hara && <span className="muted-2 small">S{d.hara.severity} E{d.hara.exposure} C{d.hara.controllability}</span>}
              </div>
              <div className="muted small">{d.description}</div>
              <div className="row row-wrap gap-14">
                {IMPACT_CATEGORY_LABELS.map((c) => (
                  <span key={c.key} className="small"><span className="muted-2">{c.label[0]}</span> {d.impact[c.key] ?? "Unrated"}</span>
                ))}
              </div>
              {hasRationale(d.impactRationale)
                ? <div className="rationale-line small"><span className="muted-2">Rationale</span> {d.impactRationale}</div>
                : <Pill tone="warn" className="rationale-missing">No rationale</Pill>}
              {safetyOrigin && safetyOrigin.projectId === projectId && safetyOrigin.damageId === d.id &&
                <div><Button size="sm" variant="subtle" onClick={() => returnToSafety(safetyOrigin)}>
                  {safetyOrigin.tab === "interface" ? "Back to TARA interface" : "Back to hazardous event"}
                </Button></div>}
              {eventsByDamage.has(d.id) && <div className="row row-wrap gap-8">
                <span className="small muted">Hazardous events</span>
                {eventsByDamage.get(d.id)?.map((event) => <Button key={event.id} size="sm" variant="ghost"
                  ariaLabel={`Open hazardous event ${event.title}`} onClick={() => openEvent(event)}>{event.title}</Button>)}
              </div>}
            </div>
            <div className="row">
              <IconBtn icon={<IconEdit size={15} />} title="Edit" onClick={() => { setEditingDamage(d); setOpen("damage"); }} />
              <IconBtn danger icon={<IconTrash size={15} />} title="Delete" onClick={() => removeDamage(d.id)} />
            </div>
          </div>
        ))}
        <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => { setEditingDamage(null); setOpen("damage"); }}>Add damage scenario</Button>
      </Card>

      {/* threat scenarios */}
      <div className="section-title">Threat scenarios & attack paths</div>
      {asset.threatScenarios.length === 0 && (
        <Card><div className="muted small">No threat scenarios yet. Add one manually, or use the AI assistant to draft them.</div></Card>
      )}
      {asset.threatScenarios.map((t) => {
        const risk = threatRisk(asset, t, app.feasibilityMethod, model);
        const tAsil = threatAsil(asset, t);
        const expanded = expandedThreats.has(t.id);
        // Computed once per threat card, not once per read site (the empty-state check and
        // the row list below both used to call `controlsOf` separately).
        const linkedControls = controlsOf(app.current ?? { controls: [] }, t);
        // Recomputed on every render rather than memoized, since it's already gated behind
        // `controlThreatId === t.id` -- at most one threat's add-control input is ever open
        // at a time, so this is one `matchControls` call, not one per threat per render.
        const suggestions = controlThreatId === t.id ? controlSuggestions(app.current, t, controlDraft, refOf) : [];
        return (
          <div className={recordRowClass("threat-card", isRecordSelected(assetRecordSelection, "threat", t.id))} id={recordDomId("threat", t.id)} tabIndex={-1} key={t.id}>
            <div className="threat-card-head">
              <button
                type="button"
                className="threat-card-toggle"
                aria-expanded={expanded}
                aria-controls={expanded ? `${recordDomId("threat", t.id)}-content` : undefined}
                onClick={() => toggleThreat(t.id)}
              >
                {expanded ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                <span className="threat-body-flex">
                  <span className="row row-wrap gap-8">
                    <RecordRef value={refOf(t.id)} /><b className="fs-sm">{t.title}</b>
                    <StridePill stride={t.stride} />
                    <RiskPill value={risk} />
                    {isSafetyRelevant(tAsil) && <Pill tone="danger">ASIL {tAsil} safety-relevant</Pill>}
                    <Pill tone={t.status === "mitigated" ? "success" : t.status === "notApplicable" ? "default" : "warn"}>
                      {THREAT_STATUS_LABELS[t.status ?? "notStarted"]}
                    </Pill>
                  </span>
                </span>
              </button>
              <div className="row">
                <IconBtn icon={<IconEdit size={15} />} title="Edit" ariaLabel={`Edit threat ${t.title}`} onClick={() => { setEditingThreat(t); setOpen("threat"); }} />
                <IconBtn danger icon={<IconTrash size={15} />} title="Delete" ariaLabel={`Delete threat ${t.title}`} onClick={() => removeThreat(t.id)} />
              </div>
            </div>
            {expanded && (
              <div className="threat-card-body" id={`${recordDomId("threat", t.id)}-content`}>
                <div className="muted small mb-8">{t.description || "No description"}</div>
                {t.attackMethod && (
                  <div className="small mb-8"><span className="muted-2">Attack method:</span> {t.attackMethod}</div>
                )}
                <div className="grid-2 mb-8">
                  <Field label="Status">
                    <Select
                      value={t.status ?? "notStarted"}
                      onChange={(e) => mutate((a) => { const th = a.threatScenarios.find((x) => x.id === t.id); if (th) th.status = e.target.value as ThreatStatus; }, "Set threat status")}
                      options={Object.entries(THREAT_STATUS_LABELS).map(([v, l]) => ({ value: v, label: l }))}
                    />
                  </Field>
                  <Field label="Attack method">
                    <TextInput
                      value={t.attackMethod ?? ""}
                      placeholder="How an attacker could exploit this"
                      onChange={(e) => mutate((a) => { const th = a.threatScenarios.find((x) => x.id === t.id); if (th) th.attackMethod = e.target.value; }, "Edit attack method")}
                    />
                  </Field>
                </div>
                {t.status && t.status !== "notStarted" && (
                  <Field label="Justification for status change" className="mb">
                    <TextInput
                      value={t.justification ?? ""}
                      placeholder="Reason for this status"
                      onChange={(e) => mutate((a) => { const th = a.threatScenarios.find((x) => x.id === t.id); if (th) th.justification = e.target.value; }, "Edit status justification")}
                    />
                  </Field>
                )}

                {t.attackPaths.map((ap) => {
                  const af = attackFeasibility(ap.feasibility, app.feasibilityMethod);
                  const rv = attackPathRisk(asset, ap, app.feasibilityMethod, model);
                  const damageIssue = rv === null ? pathDamageIssue(asset, ap) : null;
                  return (
                    <div key={ap.id} id={recordDomId("attackPath", ap.id)} tabIndex={-1} className={recordRowClass("path-row", isRecordSelected(assetRecordSelection, "attackPath", ap.id))}>
                      <div className="col flex-1 gap-4">
                        <div className="row row-wrap gap-8">
                          <RecordRef value={refOf(ap.id)} /><b className="fs-sm">{ap.title}</b>
                          <Pill>{ap.vector}</Pill>
                          <RiskPill value={rv} showLabel={false} />
                          <span className="muted-2 small">{rv === null ? assessmentGap(asset, ap) : `AF ${af} · risk ${rv}`}</span>
                          {damageIssue && <Button className="repair-path-impact" variant="subtle" size="sm" onClick={() => {
                            if (damageIssue.kind === "missing-link") {
                              setEditingPath({ path: ap, threatId: t.id });
                              setOpen("path-link");
                            } else if (damageIssue.kind === "no-damage") {
                              setEditingDamage(null);
                              setOpen("damage");
                            } else {
                              setEditingDamage(damageIssue.damage);
                              setOpen("damage-impact");
                            }
                          }}>
                            {damageIssue.kind === "missing-link" ? "Repair damage link" : damageIssue.kind === "no-damage" ? "Add damage scenario" : `Review impact · ${refOf(damageIssue.damage.id) ?? damageIssue.damage.title}`}
                          </Button>}
                        </div>
                        <div className="muted small">{ap.description}</div>
                        <div className="muted-2 small">1 = very low feasibility · 5 = very high</div>
                        <div className="feas-grid-wrap">
                          <FeasGrid
                            m={ap.feasibility}
                            editable
                            ariaLabelPrefix={ap.title}
                            onChange={(next) => mutate((a) => {
                              const th = a.threatScenarios.find((x) => x.id === t.id);
                              const target = th?.attackPaths.find((x) => x.id === ap.id);
                              if (target) target.feasibility = next;
                            }, "Rate attack feasibility")}
                          />
                        </div>
                        {hasRationale(ap.feasibilityRationale)
                          ? <div className="rationale-line small"><span className="muted-2">Rationale</span> {ap.feasibilityRationale}</div>
                          : <Pill tone="warn" className="rationale-missing">No rationale</Pill>}
                      </div>
                      <div className="row">
                        <IconBtn icon={<IconEdit size={15} />} title="Edit" onClick={() => { setEditingPath({ path: ap, threatId: t.id }); setOpen("path"); }} />
                        <IconBtn danger icon={<IconTrash size={15} />} title={`Delete attack path ${refOf(ap.id) ?? ap.title}`} onClick={() => removePath(t.id, ap)} />
                      </div>
                    </div>
                  );
                })}
                <Button className="add-attack-path" variant="ghost" size="sm" icon={<IconPlus size={14} />} onClick={() => { setEditingPath(emptyPathDraft(t.id)); setOpen("path"); }}>
                  Add attack path
                </Button>

                {/* controls */}
                <div className="section-title section-title-sub">Controls</div>
                {linkedControls.length === 0 && <div className="muted small mb-6">None yet.</div>}
                <ul className="mitigation-list">
                  {linkedControls.map(({ control, link }) => {
                    const shared = usage.get(control.id)?.threatIds.length ?? 1;
                    const evidence = app.current ? controlEvidenceSummary(app.current, control.id) : { count: 0, passed: 0, failed: 0 };
                    return (
                      <li key={control.id} className="mitigation-item fs-sm">
                        <RecordRef value={refOf(control.id)} />
                        <span className="mitigation-title">
                          {control.title}{shared > 1 && <small className="muted"> · shared · {shared} threats</small>}
                          {app.current && evidence.latest && <span className="control-evidence-pill"><ControlEvidenceButton project={app.current} controlId={control.id} title={control.title} summary={evidence} /></span>}
                        </span>
                        <Select
                          className="mitigation-status"
                          aria-label={`Status of ${control.title}`}
                          value={control.status}
                          onChange={(e) => setControlStatus(control.id, e.target.value as ControlStatus)}
                          options={CONTROL_STATUSES.map((s) => ({ value: s, label: CONTROL_STATUS_LABELS[s] }))}
                        />
                        <TextInput
                          className="mitigation-owner"
                          aria-label={`Owner of ${control.title}`}
                          placeholder="Owner"
                          value={control.owner ?? ""}
                          onChange={(e) => setControlOwner(control.id, e.target.value)}
                        />
                        <IconBtn icon={<IconEdit size={13} />} title="Edit" onClick={() => { setEditingControl({ resolved: { control, link }, threatId: t.id }); setOpen("control"); }} />
                        <button className="icon-btn mitigation-remove-btn" title="Unlink" aria-label={`Unlink control: ${control.title}`} onClick={() => unlinkFromThreat(t.id, control.id)}>
                          <IconTrash size={12} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {controlThreatId === t.id ? (
                  <div className="control-add">
                    <div className="row">
                      <input className="input" autoFocus aria-label="Control title" value={controlDraft} onChange={(e) => setControlDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") addControl(t.id); if (e.key === "Escape") { setControlThreatId(null); setControlDraft(""); } }} placeholder="Add a control…" />
                      <Button size="sm" onClick={() => addControl(t.id)}>Add</Button>
                    </div>
                    {suggestions.length > 0 && (
                      <ul className="control-suggestions" aria-label="Existing controls">
                        {suggestions.map((c) => (
                          <li key={c.id}>
                            <button type="button" onClick={() => { linkExisting(t.id, c.id); setControlDraft(""); setControlThreatId(null); }}>
                              <RecordRef value={refOf(c.id)} /> {c.title} <small>{CONTROL_STATUS_LABELS[c.status]}</small>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <Button variant="ghost" size="sm" icon={<IconPlus size={13} />} onClick={() => { setControlThreatId(t.id); setControlDraft(""); }}>Add control</Button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => { setEditingThreat(null); setOpen("threat"); }}>Add threat scenario</Button>

      {app.saveState === "error" && <div className="small text-danger">⚠ Project failed to save — check the app data directory.</div>}

      {/* modals */}
      {(open === "damage" || open === "damage-rationale" || open === "damage-impact") && <DamageModal key={editingDamage?.id ?? "new"} focusImpact={open === "damage-impact"} focusRationale={open === "damage-rationale"} onClose={() => setOpen(null)} initial={editingDamage ?? undefined} onSave={saveDamage} safetyGoals={safetyGoalOptions} />}
      <ThreatModal open={open === "threat"} onClose={() => setOpen(null)} initial={editingThreat ?? undefined} onSave={saveThreat} />
      {(open === "path" || open === "path-rationale" || open === "path-link") && <PathModal key={editingPath?.path.id ?? "new"} focusDamageLink={open === "path-link"} focusRationale={open === "path-rationale"} onClose={() => setOpen(null)} initial={editingPath && editingPath.path.id ? editingPath.path : undefined} damageOptions={damageOptions}
        onSave={(p) => { if (editingPath) savePath(editingPath.threatId, p); }} />}
      {open === "control" && editingControl && <ControlModal onClose={() => setOpen(null)} initial={editingControl.resolved}
        threat={asset.threatScenarios.find(entry => entry.id === editingControl.threatId)} refOf={refOf}
        onSave={(control, attackPathIds) => saveControl(editingControl.threatId, control, attackPathIds)} />}
    </div>
  );
}
