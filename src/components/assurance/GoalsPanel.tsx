// GoalsPanel — ISO/SAE 21434 clause 9.4 cybersecurity goals.
//
// A goal is a required *property* of the item ("the gateway shall reject unsigned
// firmware"), never a mitigation and never a claim (clause 9.5, see ClaimsPanel). Each
// goal traces to the threat scenarios it covers, elsewhere in the same project.
//
// CAL (Cybersecurity Assurance Level) is the one field on this record that needs extra
// care. `calOf` (treatment.ts) can compute a *suggestion* from the goal's linked threats'
// impact and an engineer-chosen attack vector, but nothing here ever writes `goal.cal`
// except an explicit engineer action — either "Accept suggestion" or picking a value
// directly in the CAL field. `CAL_TABLE`'s cells follow ISO/SAE 21434:2021 Annex E, Table E.1,
// verified against the standard text (see treatment.ts); every CAL this panel shows — badge,
// suggestion, field hint — repeats that qualifier (Annex E is informative) rather than
// presenting the value as certified.
import React, { useEffect, useState } from "react";
import { GoalClaims } from "./GoalClaims";
import { useRecordHeading } from "./use-record-heading";
import { useApp } from "../../lib/store";
import { assuranceReadiness, assuranceState, consumeAssuranceSelection, goalsWithThreatTrace, newGoal } from "../../lib/assurance";
import { CAL_QUALIFIER, calOf } from "../../lib/treatment";
import { ATTACK_VECTOR_LABELS, SEC_PROP_LABELS, assetMaxImpact, impactValue, nowIso, threatRisk } from "../../lib/engine";
import { recordRef } from "../../lib/record-refs";
import { riskModelOf } from "../../lib/risk-model";
import type {
  Asset, AssuranceState, AttackVector, Cal, CybersecurityClaim, CybersecurityGoal, Item, Project, RiskValue, SecProp, FeasibilityMethod, ThreatScenario } from "../../lib/types";
import { Banner, Button, EmptyState, Field, IconBtn, Modal, Pill, RiskPill, Select, StridePill, TextArea, TextInput } from "../ui";
import { IconBadgeCheck, IconCheck, IconPlus, IconTrash, IconWarning } from "../icons";

const SEC_PROPS: SecProp[] = ["confidentiality", "integrity", "availability", "authenticity", "authorization", "nonRepudiation"];
const ATTACK_VECTORS: AttackVector[] = ["network", "adjacent", "local", "physical"];
const CAL_ORDER: Cal[] = ["CAL1", "CAL2", "CAL3", "CAL4"];

interface ThreatEntry { ref: string; item: Item; asset: Asset; threat: ThreatScenario; risk: RiskValue | null }

function collectThreatEntries(project: Project, method: FeasibilityMethod): ThreatEntry[] {
  const model = riskModelOf(project);
  const out: ThreatEntry[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        out.push({ ref: recordRef(project, threat.id) ?? threat.id, item, asset, threat, risk: threatRisk(asset, threat, method, model) });
      }
    }
  }
  return out;
}

/** Impact resolution mirrors `attackPathRisk`'s: a linked damage scenario wins over the
 * asset's max impact, maxed across every attack path the threat has (the asset's own max
 * impact when it has none). This is impact only — no feasibility folded in, since CAL is
 * impact x vector. */
function threatImpactValue(asset: Asset, threat: ThreatScenario): number {
  if (threat.attackPaths.length === 0) return assetMaxImpact(asset);
  return Math.max(...threat.attackPaths.map((path) => {
    const dmg = path.damageScenarioId ? asset.damageScenarios.find((d) => d.id === path.damageScenarioId) : undefined;
    return dmg ? impactValue(dmg.impact) : assetMaxImpact(asset);
  }));
}

/** DOM id of a goal's row in the nav list — the scroll-into-view effect's target.
 *  Exported so the test can read the rendered row back off its own id rather than
 *  trusting that the render site and the effect agree on the format. */
export function goalRowDomId(goalId: string): string {
  return `assurance-goal-row-${goalId}`;
}

function CalBadge({ cal }: { cal: Cal }) {
  return (
    <span className="cal-badge" title={CAL_QUALIFIER}>
      <b>{cal}</b>
      <small>Annex E</small>
    </span>
  );
}

function GoalCoverageDialog({ uncovered, initialThreatId, goals, onLink, onCreate, onClose }: {
  uncovered: ThreatEntry[];
  initialThreatId: string;
  goals: CybersecurityGoal[];
  onLink: (threatId: string, goalId: string) => void;
  onCreate: (threatId: string, statement: string) => void;
  onClose: () => void;
}) {
  const [threatId, setThreatId] = useState(initialThreatId);
  const [destination, setDestination] = useState(goals.length ? "" : "new");
  const [statement, setStatement] = useState("");
  const selectedThreat = uncovered.find(entry => entry.threat.id === threatId);
  const existing = goals.find(goal => destination === `goal:${goal.id}`);
  const creating = destination === "new";
  const link = () => {
    if (!selectedThreat) return;
    if (creating && statement.trim()) onCreate(threatId, statement.trim());
    else if (existing) onLink(threatId, existing.id);
  };

  return <Modal open title="Link cybersecurity goal" onClose={onClose} footer={<>
    <Button variant="ghost" onClick={onClose}>Cancel</Button>
    <Button onClick={link} disabled={!selectedThreat || (creating ? !statement.trim() : !existing)}>
      {creating ? "Create and link goal" : "Link goal"}
    </Button>
  </>}>
    <Field label="Uncovered threat scenario">
      <Select value={selectedThreat ? threatId : ""} onChange={event => setThreatId(event.target.value)} options={[
        ...(!selectedThreat ? [{ value: "", label: "Choose an uncovered scenario" }] : []),
        ...uncovered.map(entry => ({ value: entry.threat.id, label: `${entry.ref} · ${entry.threat.title} — ${entry.item.name} / ${entry.asset.name}` })),
      ]} />
    </Field>
    {goals.length > 0 && <Field label="Covering cybersecurity goal">
      <Select autoFocus value={destination} onChange={event => setDestination(event.target.value)} options={[
        { value: "", label: "Choose a goal" },
        ...goals.map(goal => ({ value: `goal:${goal.id}`, label: `${goal.statement.trim() || "Untitled goal"} · ${goal.id}` })),
        { value: "new", label: "Create a new goal" },
      ]} />
    </Field>}
    {creating && <Field label="New goal statement" hint="Describe the property the item must satisfy.">
      <TextArea autoFocus={!goals.length} value={statement} onChange={event => setStatement(event.target.value)} />
    </Field>}
  </Modal>;
}

export function GoalsPanel({ project }: { project: Project }) {
  const app = useApp();
  const state = assuranceState(project);
  const goals = goalsWithThreatTrace(project, state.goals);
  const readiness = assuranceReadiness(project, app.feasibilityMethod);
  const [coverageThreatId, setCoverageThreatId] = useState<string | null>(null);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const { heading, requestFocus } = useRecordHeading(selectedGoalId);

  const threatEntries = collectThreatEntries(project, app.feasibilityMethod);
  const uncoveredThreatIds = new Set(readiness.checks.find((c) => c.id === "goal-coverage")?.refIds ?? []);
  const uncoveredThreats = threatEntries.filter((entry) => uncoveredThreatIds.has(entry.threat.id));

  // Use the latest selection when mount effects replay after a report or search link opens.
  useEffect(() => {
    setSelectedGoalId(current => state.goals.some(entry => entry.id === current) ? current : state.goals[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.goals.map(entry => entry.id).join(",")]);

  // Applies a pending search hit of kind "goal". Declared after the reconcile
  // effect above so its setSelectedGoalId call -- if any -- is the one that
  // wins the same-commit race described on that effect's FunctionalSafety.tsx
  // counterpart. Keyed on `app.pendingSelection` (the field), not `[]`:
  // GoalsPanel mounts fresh each time `tab` becomes "goals" (a conditional
  // `&&`, same unmount/remount shape as a top-level view), so this still
  // fires once on a fresh mount the same as `[]` would -- but keying on the
  // field also fires it again when a goal hit is selected while the goals tab
  // is already showing (Assurance.tsx's own tab-switch effect has nothing to
  // do in that case, since the tab doesn't need to change), which `[]` could
  // never catch since GoalsPanel isn't remounting.
  //
  // `consumeAssuranceSelection` (assurance.ts) is the shared body, and it is
  // NOT an unconditional consume: an earlier version of this effect consumed
  // read-and-clear first and checked the kind afterwards, which silently ate
  // ClaimsPanel's hits whenever a claim was searched from the goals tab --
  // this panel is still mounted at that commit, and effects flush child-first,
  // so it cleared the hit before Assurance.tsx's parent effect could switch
  // tabs. See that function's doc for the full sequence; the guard is what
  // makes the losing panel leave the hit alone. The echo firing (this effect
  // re-running once its own consume clears the value back to null) stays a
  // stable no-op, not a loop: the guard returns null and nothing is set.
  useEffect(() => {
    const threatId = consumeAssuranceSelection(app.pendingSelection, "threat", app.consumePendingSelection);
    if (threatId && uncoveredThreatIds.has(threatId)) setCoverageThreatId(threatId);
    const id = consumeAssuranceSelection(app.pendingSelection, "goal", app.consumePendingSelection);
    if (id) {
      setSelectedGoalId(id);
      requestFocus(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.pendingSelection]);

  // Highlighting the selected row is not enough on its own: with a nav list
  // this long the row a search just selected can sit hundreds of pixels below
  // the fold, so the user sees an editor open on a record they cannot find in
  // the list. Same shape the four AssetEditor record kinds already use
  // (requestAnimationFrame, then `getElementById(...)?.scrollIntoView`): the
  // frame's delay is what lets React commit the row -- freshly mounted on the
  // tab switch a search hit arrives through -- before we look for it in the
  // DOM. `block: "nearest"` keeps a click on an already-visible row from
  // moving the list at all, which is why this can key on `selectedGoalId`
  // itself rather than only on search-driven selections.
  useEffect(() => {
    if (!selectedGoalId) return;
    if (typeof document === "undefined" || typeof requestAnimationFrame === "undefined") return;
    const raf = requestAnimationFrame(() => {
      document.getElementById(goalRowDomId(selectedGoalId))?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedGoalId]);

  const mutateAssurance = (mutate: (s: AssuranceState) => void, label: string) => {
    app.mutateProject((p) => {
      p.assurance = assuranceState(p);
      mutate(p.assurance);
      p.assurance.updatedAt = nowIso();
    }, label);
  };

  const addGoal = (threatId?: string, statement = "") => {
    const goal = newGoal({ statement, threatScenarioIds: threatId ? [threatId] : [] });
    mutateAssurance((s) => { s.goals.push(goal); }, "Add cybersecurity goal");
    setSelectedGoalId(goal.id);
    setCoverageThreatId(null);
  };

  const linkGoal = (threatId: string, goalId: string) => {
    mutateAssurance(s => {
      const target = s.goals.find(entry => entry.id === goalId);
      if (target && !target.threatScenarioIds.includes(threatId)) target.threatScenarioIds.push(threatId);
    }, "Link cybersecurity goal to threat scenario");
    setSelectedGoalId(goalId);
    setCoverageThreatId(null);
  };

  const removeGoal = (id: string) => {
    mutateAssurance((s) => { s.goals = s.goals.filter((g) => g.id !== id); }, "Delete cybersecurity goal");
  };

  const selected = goals.find((g) => g.id === selectedGoalId) ?? null;

  return (
    <>
      <aside className="assurance-nav">
        <div className="assurance-panel-head">
          <div><span>Cybersecurity goals</span><b>{state.goals.length} in analysis</b></div>
          <Button variant="ghost" size="sm" icon={<IconPlus size={13} />} onClick={() => addGoal()}>New</Button>
        </div>
        <div className="assurance-nav-body">
          {uncoveredThreats.length > 0 && (
            <Banner tone="danger" icon={<IconWarning size={14} />}>
              <b>{uncoveredThreats.length}</b> threat scenario{uncoveredThreats.length === 1 ? "" : "s"} above the acceptable risk threshold{" "}
              {uncoveredThreats.length === 1 ? "has" : "have"} no covering cybersecurity goal.
              <div className="mt-8"><Button size="sm" variant="subtle" onClick={() => setCoverageThreatId(uncoveredThreats[0].threat.id)}>
                Link cybersecurity goal
              </Button></div>
            </Banner>
          )}
          {state.goals.length === 0 ? (
            <EmptyState
              icon={<IconBadgeCheck size={24} />}
              title="No cybersecurity goals yet"
              hint="Define the required properties (clause 9.4) that address the threats above the acceptable risk threshold in this TARA."
              action={<Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => addGoal()}>Add goal</Button>}
            />
          ) : (
            <div className="assurance-record-list">
              {goals.map((goal) => {
                const complete = goal.trace.complete;
                return (
                  <button
                    key={goal.id}
                    id={goalRowDomId(goal.id)}
                    type="button"
                    className={`assurance-record-row ${selectedGoalId === goal.id ? "active" : ""}`}
                    onClick={() => setSelectedGoalId(goal.id)}
                  >
                    <span className="assurance-record-row-copy">
                      <b>{goal.statement.trim() || "Untitled goal"}</b>
                      <small>{goal.trace.summary}{goal.owner ? ` · ${goal.owner}` : ""}</small>
                    </span>
                    <span className="assurance-record-row-meta">
                      {goal.cal && <CalBadge cal={goal.cal} />}
                      <span className={`assurance-record-dot ${complete ? "dot-complete" : ""}`} title={complete ? "Statement and linked threats recorded" : "Goal needs attention"} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <main className="assurance-editor">
        {!selected ? (
          <EmptyState
            icon={<IconBadgeCheck size={24} />}
            title={state.goals.length ? "Select a goal" : "Build the first cybersecurity goal"}
            hint={state.goals.length
              ? "Choose a goal from the list to edit its statement, coverage and CAL."
              : "A goal is a required property of the item, not a mitigation — e.g. “the gateway shall reject unsigned firmware.”"}
            action={!state.goals.length && <Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => addGoal()}>Add goal</Button>}
          />
        ) : (
          <GoalEditor
            key={selected.id}
            headingRef={heading}
            goal={selected}
            claims={state.claims}
            threatEntries={threatEntries}
            uncoveredThreatIds={uncoveredThreatIds}
            onDelete={() => removeGoal(selected.id)}
            mutateAssurance={mutateAssurance}
          />
        )}
      </main>
      {coverageThreatId && <GoalCoverageDialog key={coverageThreatId} initialThreatId={coverageThreatId} uncovered={uncoveredThreats}
        goals={state.goals} onLink={linkGoal} onCreate={addGoal} onClose={() => setCoverageThreatId(null)} />}
    </>
  );
}

function GoalEditor({ headingRef, goal, claims, threatEntries, uncoveredThreatIds, onDelete, mutateAssurance }: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  goal: ReturnType<typeof goalsWithThreatTrace>[number];
  claims: CybersecurityClaim[];
  threatEntries: ThreatEntry[];
  uncoveredThreatIds: Set<string>;
  onDelete: () => void;
  mutateAssurance: (mutate: (s: AssuranceState) => void, label: string) => void;
}) {
  const referenceId = React.useId();
  const mutateGoal = (mutate: (g: CybersecurityGoal) => void, label: string) => {
    mutateAssurance((s) => {
      const target = s.goals.find((g) => g.id === goal.id);
      if (target) mutate(target);
    }, label);
  };

  const toggleProp = (sp: SecProp) => {
    mutateGoal((g) => {
      g.securityProperties = g.securityProperties.includes(sp)
        ? g.securityProperties.filter((x) => x !== sp)
        : [...g.securityProperties, sp];
    }, "Edit goal security properties");
  };

  const toggleThreat = (threatId: string) => {
    mutateGoal((g) => {
      g.threatScenarioIds = g.threatScenarioIds.includes(threatId)
        ? g.threatScenarioIds.filter((id) => id !== threatId)
        : [...g.threatScenarioIds, threatId];
    }, "Edit goal threat coverage");
  };

  const complete = goal.trace.complete;
  const linkedThreats = threatEntries.filter((entry) => goal.threatScenarioIds.includes(entry.threat.id));
  const maxImpact = !goal.trace.missingIds.length && linkedThreats.length && linkedThreats.every((entry) => entry.risk !== null) ? Math.max(...linkedThreats.map((entry) => threatImpactValue(entry.asset, entry.threat))) : null;
  const suggestedCal = maxImpact !== null && goal.attackVector ? calOf(maxImpact, goal.attackVector) : null;

  return (
    <div className="assurance-record-editor-scroll">
      <div className="assurance-record-heading">
        <span id={referenceId}>Cybersecurity goal · clause 9.4 · <code>{goal.id}</code></span>
        <h3 ref={headingRef} tabIndex={-1} aria-describedby={referenceId}>{goal.statement.trim() || "Untitled cybersecurity goal"}</h3>
        <div className="row justify-between">
          <div className="row-wrap">
            {goal.cal && <CalBadge cal={goal.cal} />}
            <Pill tone={complete ? "success" : "warn"}>{goal.trace.missingIds.length ? "Missing scenario link" : complete ? "Complete" : "Needs statement and a linked threat"}</Pill>
          </div>
          <IconBtn danger icon={<IconTrash size={15} />} title="Delete goal" onClick={onDelete} />
        </div>
      </div>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>01</span><div><b>Required property</b><small>What must be true of the item. Not a mitigation, not a claim.</small></div></div>
        <Field label="Statement">
          <TextArea rows={3} value={goal.statement} onChange={(e) => mutateGoal((g) => { g.statement = e.target.value; }, "Edit goal statement")}
            placeholder="e.g. The gateway shall reject unsigned firmware images." />
        </Field>
        <div className="grid-2 mt-10">
          <Field label="Owner (optional)">
            <TextInput value={goal.owner ?? ""} onChange={(e) => mutateGoal((g) => { g.owner = e.target.value || undefined; }, "Edit goal owner")}
              placeholder="Responsible engineer or team" />
          </Field>
          <Field label="Security properties" group>
            <div className="row-wrap">
              {SEC_PROPS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`goal-prop-btn ${goal.securityProperties.includes(sp) ? "active" : ""}`}
                  onClick={() => toggleProp(sp)}
                >
                  {SEC_PROP_LABELS[sp]}
                </button>
              ))}
            </div>
          </Field>
        </div>
      </section>

      <GoalClaims goal={goal} claims={claims} mutateAssurance={mutateAssurance} />

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>02</span><div><b>Linked threat scenarios</b><small>Every threat scenario above the acceptable risk threshold should be covered by at least one goal.</small></div></div>
        {goal.trace.missingIds.map(id => (
          <div className="row-wrap mb-8" key={id}>
            <span className="small">Missing scenario · <code>{id}</code></span>
            <Button size="sm" variant="subtle" ariaLabel={`Remove missing link ${id}`} onClick={() =>
              mutateGoal(g => { g.threatScenarioIds = g.threatScenarioIds.filter(link => link !== id); }, "Remove missing goal scenario link")
            }>Remove missing link</Button>
          </div>
        ))}
        {threatEntries.length === 0 ? (
          <p className="muted small">No threat scenarios exist yet — build the TARA first.</p>
        ) : (
          <div className="goal-threat-picker">
            {threatEntries.map((entry, index) => {
              const prev = threatEntries[index - 1];
              const newGroup = !prev || prev.asset.id !== entry.asset.id;
              const checked = goal.threatScenarioIds.includes(entry.threat.id);
              const priority = uncoveredThreatIds.has(entry.threat.id);
              return (
                <React.Fragment key={entry.threat.id}>
                  {newGroup && <div className="goal-threat-picker-group">{entry.item.name} / {entry.asset.name}</div>}
                  <label className={`goal-threat-row ${checked ? "selected" : ""}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleThreat(entry.threat.id)} />
                    <StridePill stride={entry.threat.stride} />
                    <span className="goal-threat-row-title">{entry.ref} · {entry.threat.title}</span>
                    <RiskPill value={entry.risk} showLabel={false} />
                    {priority && !checked && <Pill tone="danger">Uncovered</Pill>}
                  </label>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </section>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>03</span><div><b>Cybersecurity Assurance Level</b><small>Engineer-set. Never derived automatically — see the suggestion below.</small></div></div>
        <Field label="Attack vector (for CAL determination)" hint="Chosen by the engineer; feeds only the suggestion below, never written to CAL by itself.">
          <Select
            value={goal.attackVector ?? ""}
            onChange={(e) => mutateGoal((g) => { g.attackVector = (e.target.value || undefined) as AttackVector | undefined; }, "Set goal attack vector")}
            options={[{ value: "", label: "— not set —" }, ...ATTACK_VECTORS.map((v) => ({ value: v, label: ATTACK_VECTOR_LABELS[v] }))]}
          />
        </Field>

        {suggestedCal && (
          <div className="goal-cal-suggestion">
            <div>
              <span>Suggested CAL</span>
              <b>{suggestedCal}</b>
              <small>From linked threats&rsquo; max impact value ({maxImpact}) and attack vector &ldquo;{ATTACK_VECTOR_LABELS[goal.attackVector!]}&rdquo; — {CAL_QUALIFIER}</small>
            </div>
            <Button
              variant={goal.cal === suggestedCal ? "ghost" : "accent"}
              size="sm"
              disabled={goal.cal === suggestedCal}
              icon={<IconCheck size={14} />}
              onClick={() => mutateGoal((g) => { g.cal = suggestedCal; }, "Accept CAL suggestion")}
            >
              {goal.cal === suggestedCal ? "Suggestion accepted" : "Accept suggestion"}
            </Button>
          </div>
        )}

        <Field label="Cybersecurity Assurance Level (CAL)" className="mt-10" hint={`Set directly, or via the suggestion above — never inferred silently. ${CAL_QUALIFIER}`}>
          <Select
            value={goal.cal ?? ""}
            onChange={(e) => mutateGoal((g) => { g.cal = (e.target.value || undefined) as Cal | undefined; }, "Set goal CAL")}
            options={[{ value: "", label: "— not set —" }, ...CAL_ORDER.map((c) => ({ value: c, label: c }))]}
          />
        </Field>
      </section>
    </div>
  );
}
