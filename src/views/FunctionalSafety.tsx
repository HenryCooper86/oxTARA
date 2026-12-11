import { tabPanelProps } from "../lib/tab-navigation";
import React, { useId, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../lib/store-context";
import { ASIL_ORDER, asilOf, nowIso, uid } from "../lib/engine";
import {
  ASIL_META,
  HARA_SCALE,
  allSafetyGoals,
  classificationComplete,
  classificationRatingsComplete,
  effectiveAsil,
  eventSafetyGoal,
  safetyGoalDisplayLabel,
  eventDefinitionComplete,
  damageWithinEventScope,
  eventReferencesComplete,
  safetyDamageTrace,
  type EventDamageLink,
  functionalSafetyState,
  legacyHaraCandidates,
  newHazardousEvent,
  reviewerIsOwner,
  suggestedGoalTitle,
  safetyFingerprint,
  safetyGoalAlignment,
  safetyReadiness,
  safetySummary,
} from "../lib/safety";
import { recordRef } from "../lib/record-refs";
import { damageSearchHit, type SafetyDamagePosition } from "../lib/search";
import type { Asil, HazardousEvent, Project, SafetyGoal } from "../lib/types";
import { Button, EmptyState, Field, Modal, Pill, Select, Tabs, Term, TextArea, TextInput } from "../components/ui";
import {
  IconCheck,
  IconEdit,
  IconFlow,
  IconPlus,
  IconShield,
  IconSparkle,
  IconTrash,
  IconWarning,
  IconX,
} from "../components/icons";

type SafetyTab = "hara" | "goals" | "interface";

function asilTone(asil: Asil): "default" | "info" | "warn" | "danger" {
  if (asil === "D") return "danger";
  if (asil === "C") return "warn";
  if (asil === "A" || asil === "B") return "info";
  return "default";
}

function AsilPill({ asil }: { asil: Asil }) {
  return <Pill tone={asilTone(asil)}>{ASIL_META[asil].label}</Pill>;
}

/** Stable empty fallback so the reconcile effect's `events` dep keeps its
 *  identity while no project is open, instead of tripping every render. */
const EMPTY_HAZARDOUS_EVENTS: HazardousEvent[] = [];

const NO_ITEM_REASON = "An item (system boundary) is needed first. Add one in the item definition, then return to add hazardous events.";

function decisionLabel(event: HazardousEvent): string {
  if (event.classification.decision.status === "accepted") return "Accepted";
  if (event.classification.decision.status === "rejected") return "Rejected";
  return classificationComplete(event.classification) && eventDefinitionComplete(event) ? "Ready for review" : "Draft";
}

import { safetyEventRowDomId } from "./functional-safety-helpers";
import { confirmAction } from "../lib/confirm";

export function FunctionalSafety() {
  const tabPanelId = useId();
  const app = useApp();
  const project = app.current;
  const [tab, setTab] = useState<SafetyTab>(app.initialSection === "safetyInterface" ? "interface" : "hara");
  const linkToReveal = useRef<SafetyDamagePosition | null>(null);
  const damageEvidence = useRef<HTMLDivElement>(null);
  const [repairEventId, setRepairEventId] = useState<string | null>(null);
  const [goalToReveal, setGoalToReveal] = useState<string | null>(null);
  const focusEventId = useRef<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showNewEvent, setShowNewEvent] = useState(false);
  const [newEventItemId, setNewEventItemId] = useState("");
  const [newEventTitle, setNewEventTitle] = useState("");
  const [goalDialog, setGoalDialog] = useState<{ itemId: string; goal?: SafetyGoal; eventId?: string } | null>(null);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalDescription, setGoalDescription] = useState("");
  const [goalAsil, setGoalAsil] = useState<Asil | "">("");
  const [goalSafeState, setGoalSafeState] = useState("");
  const [goalFtti, setGoalFtti] = useState("");
  const [goalVerification, setGoalVerification] = useState("");
  const [goalOwner, setGoalOwner] = useState("");
  const [damageLinkDraft, setDamageLinkDraft] = useState("");

  const state = project ? functionalSafetyState(project) : null;
  const events = state?.hazardousEvents ?? EMPTY_HAZARDOUS_EVENTS;
  const eventsById = useMemo(() => new Map(events.map(event => [event.id, event])), [events]);
  const selectedEvent = selectedEventId ? eventsById.get(selectedEventId) : undefined;
  const selectedRatingsComplete = selectedEvent ? classificationRatingsComplete(selectedEvent.classification) : false;
  const readiness = useMemo(() => project ? safetyReadiness(project) : null, [project]);
  const trace = useMemo(() => project ? safetyDamageTrace(project) : null, [project]);
  const summary = useMemo(() => project && trace ? safetySummary(project, trace) : null, [project, trace]);
  const candidates = useMemo(() => project ? legacyHaraCandidates(project) : [], [project]);
  const damageRecords = useMemo(() => project ? project.items.flatMap((item) => item.assets.flatMap((asset) => asset.damageScenarios.map((damage) => ({
    ...damageSearchHit(project, item, asset, damage),
    title: damage.title,
    assetName: asset.name,
  })))) : [], [project]);
  const damageById = useMemo(() => new Map(damageRecords.map((damage) => [damage.id, damage])), [damageRecords]);
  const damageLink = (eventId: string, link: EventDamageLink, sourceTab: SafetyDamagePosition["tab"]) => {
    const damage = damageById.get(link.id);
    if (link.status !== "linked" || !damage || !project) return <small>{link.label}</small>;
    return <button type="button" className="safety-damage-link" data-damage-id={link.id} aria-label={`Open damage scenario ${link.label}`} onClick={() => {
      app.setPendingSelection({ ...damage, intent: "inspect",
        safetyOrigin: { projectId: project.id, eventId, damageId: damage.id, tab: sourceTab } });
      app.setView("tara");
    }}>{link.label}</button>;
  };
  const currentFingerprint = project ? safetyFingerprint(project) : "";
  const baselineChanged = state?.status === "approved" && state.baselineFingerprint !== currentFingerprint;
  const locked = state?.status === "approved";
  // Shown beside the disabled Approve button (a title alone is unreachable by keyboard).
  const approveBlockedReason = readiness && readiness.blockers > 0
    ? `${readiness.blockers} blocking readiness gate${readiness.blockers === 1 ? "" : "s"} to resolve first${state && reviewerIsOwner(state) ? ", including a reviewer other than the owner" : ""}.`
    : undefined;

  useEffect(() => {
    if (!events.some((event) => event.id === selectedEventId)) setSelectedEventId(events[0]?.id ?? null);
  }, [events, selectedEventId]);

  useEffect(() => { setDamageLinkDraft(""); }, [selectedEventId]);

  // A search hit of kind "hazardousEvent" lands here with `id` the event's
  // own id; jump to the tab that shows it and select it the same way
  // clicking its title in the interface tab already does (line ~489's
  // `setSelectedEventId(event.id); setTab("hara");` pair). Declared after
  // the reconcile effect above on purpose: both run in the same commit's
  // effect flush and both may call setSelectedEventId with a stale
  // `selectedEventId === null` closure, so whichever call happens last wins
  // for that render -- this one runs last, so a valid pending id survives.
  // The reconcile effect's own re-run once selectedEventId updates then
  // finds a real match (`events.some(...)` true) and does nothing further,
  // which is what "only fires when the id is missing" above means in
  // practice. Keyed on `app.pendingSelection` (the field), not `[]`: this
  // view fully unmounts/remounts on `app.view` switch (see App.tsx), so
  // this still fires once on a fresh navigation the same as mount-only `[]`
  // would -- but keying on the field also fires it again when a hit is
  // selected while already sitting on Functional Safety, which `[]` could
  // never catch since nothing remounts in that case. Not `[app]`, which
  // would refire on every store change since `app` is a fresh object every
  // AppProvider render (store.tsx). No extra guard needed for the no-op
  // branch (pending null or a different kind): it sets nothing, so the
  // second firing this produces once consumePendingSelection clears the
  // value back to null is a stable no-op, not a loop (see store.tsx's own
  // doc on consumePendingSelection's read-and-clear semantics).
  useEffect(() => {
    const pending = app.consumePendingSelection();
    if (pending?.kind === "hazardousEvent") {
      const origin = pending.safetyOrigin;
      linkToReveal.current = origin && origin.projectId === project?.id && origin.eventId === pending.id ? origin : null;
      focusEventId.current = pending.intent === "inspect" && !linkToReveal.current ? pending.id : null;
      setSelectedEventId(pending.id);
      setTab(linkToReveal.current?.tab ?? "hara");
    } else if (pending?.kind === "safetyGoal") {
      setGoalToReveal(pending.id);
      setTab("goals");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.pendingSelection]);

  // Resume at the evidence link, or its event if the link was removed during review.
  // Ordinary HARA navigation reveals the event row after the layout settles.
  useLayoutEffect(() => {
    if (!selectedEventId) return;
    const row = document.getElementById(safetyEventRowDomId(selectedEventId));
    const origin = linkToReveal.current;
    if (origin && origin.projectId === project?.id && origin.eventId === selectedEventId && origin.tab === tab) {
      const group = tab === "interface" ? row?.closest("tr") : damageEvidence.current;
      const link = Array.from(group?.querySelectorAll<HTMLButtonElement>("[data-damage-id]") ?? [])
        .find(button => button.dataset.damageId === origin.damageId);
      (link ?? row)?.focus();
      linkToReveal.current = null;
      return;
    }
    if (tab !== "hara" || typeof requestAnimationFrame === "undefined") return;
    const raf = requestAnimationFrame(() => {
      row?.scrollIntoView({ block: "nearest" });
      if (row && focusEventId.current === selectedEventId) {
        row.focus({ preventScroll: true });
        focusEventId.current = null;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [project?.id, selectedEventId, tab]);

  useEffect(() => {
    if (tab !== "goals" || !goalToReveal) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(`safety-goal-heading-${goalToReveal}`)?.focus();
      setGoalToReveal(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [goalToReveal, tab]);

  useEffect(() => {
    if (!repairEventId || selectedEventId !== repairEventId || tab !== "hara") return;
    const frame = requestAnimationFrame(() => {
      damageEvidence.current?.focus();
      setRepairEventId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [repairEventId, selectedEventId, tab]);

  if (!project || !state || !readiness || !summary || !trace) {
    return <EmptyState icon={<IconShield size={24} />} title="No project open" hint="Open a project before starting a functional-safety analysis." />;
  }

  const readinessTone: "success" | "warn" | "danger" = !readiness.started ? "warn" : readiness.blockers ? "danger" : readiness.warnings ? "warn" : "success";
  const readinessLabel = !readiness.started ? "Not started" : readiness.blockers ? `${readiness.blockers} blocked` : readiness.warnings ? "Needs attention" : "Ready";

  const mutateSafety = (mutate: (p: Project) => void, label: string) => {
    app.mutateProject((p) => {
      p.functionalSafety = functionalSafetyState(p);
      p.functionalSafety.updatedAt = nowIso();
      mutate(p);
    }, label);
  };

  const updateEvent = (eventId: string, mutate: (event: HazardousEvent) => void, label: string, resetDecision = true) => {
    // Read from the rendered state, not inside mutateProject, so the notice below fires once.
    const wasAccepted = eventsById.get(eventId)?.classification.decision.status === "accepted";
    mutateSafety((p) => {
      const event = p.functionalSafety!.hazardousEvents.find((candidate) => candidate.id === eventId);
      if (!event) return;
      mutate(event);
      event.updatedAt = nowIso();
      if (resetDecision) event.classification.decision = { status: "pending" };
    }, label);
    // Editing classified content silently revoking acceptance was easy to miss: say so.
    if (resetDecision && wasAccepted) app.toast("Acceptance was reset by this edit. Re-accept the classification when you have reviewed the change.", "info");
  };

  const importCandidates = () => {
    if (!candidates.length || locked) return;
    mutateSafety((p) => { p.functionalSafety!.hazardousEvents.push(...candidates); }, "Import HARA candidates");
    setSelectedEventId(candidates[0].id);
    setTab("hara");
    app.toast(`${candidates.length} HARA candidate${candidates.length === 1 ? "" : "s"} drafted from TARA evidence`, "success");
  };

  const addEvent = () => {
    const itemId = newEventItemId || project.items[0]?.id;
    if (!itemId || !newEventTitle.trim() || locked) return;
    const event = newHazardousEvent({ itemId, title: newEventTitle.trim() });
    mutateSafety((p) => { p.functionalSafety!.hazardousEvents.push(event); }, "Add hazardous event");
    setSelectedEventId(event.id);
    setNewEventTitle("");
    setShowNewEvent(false);
    setTab("hara");
    app.toast("Hazardous event added", "success");
  };

  const removeEvent = async (eventId: string) => {
    if (locked) return;
    // Always irreversible: the S/E/C classification, ASIL and rationales go
    // with the event, and goals lose it from their sourceHazardousEventIds.
    const event = events.find((candidate) => candidate.id === eventId);
    if (!await confirmAction({
      title: "Delete hazardous event?",
      message: `Delete hazardous event "${event?.title || "Untitled event"}"? Its S/E/C classification, ASIL and rationales are lost and it is removed from any referencing safety goals. This cannot be undone.`,
      confirmLabel: "Delete event",
    })) return;
    mutateSafety((p) => {
      p.functionalSafety!.hazardousEvents = p.functionalSafety!.hazardousEvents.filter((event) => event.id !== eventId);
      for (const item of p.items) for (const goal of item.safetyGoals ?? []) {
        goal.sourceHazardousEventIds = (goal.sourceHazardousEventIds ?? []).filter((id) => id !== eventId);
      }
    }, "Delete hazardous event");
    app.toast("Hazardous event removed", "info");
  };

  const setRating = (eventId: string, key: "severity" | "exposure" | "controllability", value: number | null) => {
    updateEvent(eventId, (event) => {
      event.classification[key] = value;
      event.classification.calculatedAsil = asilOf(
        event.classification.severity ?? 0,
        event.classification.exposure ?? 0,
        event.classification.controllability ?? 0,
      );
      event.classification.assignedAsil = undefined;
      event.classification.overrideReason = undefined;
      if (event.classification.source !== "model") event.classification.source = "engineer";
    }, `Rate event ${key}`);
  };

  const decideClassification = (event: HazardousEvent, status: "accepted" | "rejected") => {
    if (locked) return;
    if (status === "accepted" && (!classificationComplete(event.classification) || !eventDefinitionComplete(event) || !eventReferencesComplete(project, event))) {
      app.toast("Complete the event definition, S/E/C ratings and rationales, and resolve missing references before acceptance", "error");
      return;
    }
    updateEvent(event.id, (draft) => {
      draft.classification.decision = { status, decidedAt: nowIso() };
    }, status === "accepted" ? "Accept ASIL classification" : "Return classification for revision", false);
    app.toast(status === "accepted" ? "ASIL classification accepted" : "Classification returned for revision", status === "accepted" ? "success" : "info");
  };

  const openGoalDialog = (itemId: string, goal?: SafetyGoal, eventId?: string) => {
    const event = events.find((candidate) => candidate.id === eventId);
    setGoalDialog({ itemId, goal, eventId });
    setGoalTitle(goal?.title ?? (event ? suggestedGoalTitle(event) : ""));
    setGoalDescription(goal?.description ?? (event ? `Prevent or sufficiently mitigate ${event.malfunctioningBehavior || event.title} in the defined operational situation.` : ""));
    setGoalAsil(goal?.asil ?? (event && classificationRatingsComplete(event.classification) ? effectiveAsil(event) : ""));
    setGoalSafeState(goal?.safeState ?? "");
    setGoalFtti(goal?.faultTolerantTimeInterval ?? "");
    setGoalVerification(goal?.verificationCriteria ?? "");
    setGoalOwner(goal?.owner ?? "");
  };

  const goalSaveBlocker = !goalDialog?.itemId ? "Choose an item for this safety goal."
    : !goalTitle.trim() ? "Enter a safety goal statement to save."
    : !goalAsil ? "Select an ASIL to save." : "";

  const saveGoal = () => {
    if (!goalDialog?.itemId || !goalTitle.trim() || !goalAsil || locked) return;
    const goalId = goalDialog.goal?.id ?? uid("sg");
    mutateSafety((p) => {
      const item = p.items.find((candidate) => candidate.id === goalDialog.itemId);
      if (!item) return;
      item.safetyGoals = item.safetyGoals ?? [];
      const existing = item.safetyGoals.find((goal) => goal.id === goalId);
      const sourceIds = Array.from(new Set([...(existing?.sourceHazardousEventIds ?? []), ...(goalDialog.eventId ? [goalDialog.eventId] : [])]));
      const next: SafetyGoal = {
        id: goalId,
        title: goalTitle.trim(),
        description: goalDescription.trim(),
        asil: goalAsil,
        safeState: goalSafeState.trim(),
        faultTolerantTimeInterval: goalFtti.trim(),
        verificationCriteria: goalVerification.trim(),
        sourceHazardousEventIds: sourceIds,
        owner: goalOwner.trim(),
        status: "draft",
      };
      if (existing) Object.assign(existing, next);
      else item.safetyGoals.push(next);
      if (goalDialog.eventId) {
        const event = p.functionalSafety!.hazardousEvents.find((candidate) => candidate.id === goalDialog.eventId);
        if (event) {
          event.safetyGoalId = goalId;
          // Linking a goal does not change the classified content (S/E/C, rationales,
          // definition), so the engineer's acceptance stays valid.
          event.updatedAt = nowIso();
        }
      }
    }, goalDialog.goal ? "Edit safety goal" : "Add safety goal");
    setGoalDialog(null);
    app.toast(goalDialog.goal ? "Safety goal updated" : "Safety goal created", "success");
  };

  const removeGoal = async (itemId: string, goalId: string) => {
    if (locked) return;
    // Always irreversible: deletes the goal and clears safetyGoalId on every
    // hazardous event that references it.
    const goal = project?.items.find((item) => item.id === itemId)?.safetyGoals?.find((candidate) => candidate.id === goalId);
    if (!await confirmAction({
      title: "Delete safety goal?",
      message: `Delete safety goal "${goal?.title || "Untitled safety goal"}"? Hazardous events that reference it lose their safety-goal link. This cannot be undone.`,
      confirmLabel: "Delete goal",
    })) return;
    mutateSafety((p) => {
      const item = p.items.find((candidate) => candidate.id === itemId);
      if (item) item.safetyGoals = (item.safetyGoals ?? []).filter((goal) => goal.id !== goalId);
      for (const event of p.functionalSafety!.hazardousEvents) if (event.safetyGoalId === goalId) event.safetyGoalId = undefined;
    }, "Delete safety goal");
    app.toast("Safety goal removed", "info");
  };

  const linkDamageScenario = (eventId: string) => {
    if (!damageLinkDraft || locked) return;
    const event = events.find((candidate) => candidate.id === eventId);
    const damage = damageById.get(damageLinkDraft);
    if (!event || !damage || !damageWithinEventScope(event, damage)) {
      app.toast("Select damage evidence within this event's item and selected asset", "error");
      return;
    }
    updateEvent(eventId, (event) => {
      if (!event.linkedDamageScenarioIds.includes(damageLinkDraft)) event.linkedDamageScenarioIds.push(damageLinkDraft);
    }, "Link cybersecurity damage evidence");
    setDamageLinkDraft("");
    app.toast("Cybersecurity damage evidence linked", "success");
  };

  const unlinkDamageScenario = (eventId: string, damageId: string) => {
    if (locked) return;
    updateEvent(eventId, (event) => {
      event.linkedDamageScenarioIds = event.linkedDamageScenarioIds.filter((id) => id !== damageId);
    }, "Unlink cybersecurity damage evidence");
    app.toast("Cybersecurity evidence link removed", "info");
  };

  const sendForReview = () => {
    if (!events.length) { app.toast("Add at least one hazardous event before review", "error"); return; }
    mutateSafety((p) => { p.functionalSafety!.status = "inReview"; }, "Send functional-safety baseline for review");
    app.toast("Functional-safety baseline sent for review", "success");
  };

  const approve = () => {
    if (reviewerIsOwner(state)) { app.toast("The reviewer must be a different person from the analysis owner. Assign an independent reviewer before approval.", "error"); return; }
    if (readiness.blockers) { app.toast(`Resolve ${readiness.blockers} blocking readiness gate${readiness.blockers === 1 ? "" : "s"} before approval`, "error"); return; }
    mutateSafety((p) => {
      p.functionalSafety!.status = "approved";
      p.functionalSafety!.baselineFingerprint = safetyFingerprint(p);
      p.functionalSafety!.approvedAt = nowIso();
    }, "Approve functional-safety baseline");
    app.toast("Functional-safety baseline approved", "success");
  };

  const nextRevision = () => {
    mutateSafety((p) => {
      p.functionalSafety!.status = "draft";
      p.functionalSafety!.revision += 1;
      p.functionalSafety!.baselineFingerprint = undefined;
      p.functionalSafety!.approvalNote = undefined;
      p.functionalSafety!.approvedAt = undefined;
    }, "Open new functional-safety revision");
    app.toast("New functional-safety revision opened", "success");
  };

  const openSafetyGoal = (id: string) => {
    setGoalToReveal(id);
    setTab("goals");
  };

  const openHazardousEvent = (id: string) => {
    focusEventId.current = id;
    setSelectedEventId(id);
    setTab("hara");
  };

  const inspectReferences = (eventId: string) => {
    if (trace.byEvent.get(eventId)?.some(link => link.status !== "linked")) {
      setSelectedEventId(eventId);
      setRepairEventId(eventId);
    } else {
      openHazardousEvent(eventId);
    }
  };

  const goals = allSafetyGoals(project);
  const goalTrace = selectedEvent ? eventSafetyGoal(project, selectedEvent) : undefined;

  return (
    <div className="safety-page">
      <header className="safety-titlebar">
        <div>
          <span className="eyebrow">ISO 26262 concept phase</span>
          <h1>Functional Safety Workbench</h1>
          <p>Describe hazardous events, justify their safety classification, and link safety goals to cybersecurity evidence. Review the remaining checks before approval.</p>
        </div>
        <div className="safety-title-meta">
          <div><span>Standard</span><b>{state.standardVersion}</b></div>
          <div><span>Revision</span><b>R{state.revision}</b></div>
          <div><span>Status</span><b className={`safety-status status-${baselineChanged ? "changed" : state.status}`}>{baselineChanged ? "Baseline changed" : state.status === "inReview" ? "In review" : state.status}</b></div>
        </div>
      </header>

      <div className="safety-toolbar">
        <Tabs
          panelId={tabPanelId} label="Functional safety sections" focusOnMount={app.initialSection === "safetyInterface"}
          tabs={[
            { id: "hara", label: <>Hazardous events <span className="tab-count">{summary.eventCount}</span></> },
            { id: "goals", label: <>Safety goals <span className="tab-count">{summary.goalCount}</span></> },
            { id: "interface", label: <>TARA interface <span className="tab-count">{summary.linkedCyberDamageCount}</span></> },
          ]}
          active={tab}
          onChange={(value) => setTab(value as SafetyTab)}
        />
        <div className="safety-toolbar-actions">
          {candidates.length > 0 && !locked && (
            <Button variant="accent" size="sm" icon={<IconSparkle size={14} />} onClick={importCandidates}>
              Draft {candidates.length} from TARA
            </Button>
          )}
          {!locked && <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => { setNewEventItemId(project.items[0]?.id ?? ""); setShowNewEvent(true); }}>Hazardous event</Button>}
          {locked && <Button variant="accent" size="sm" onClick={nextRevision}>Create next revision</Button>}
        </div>
      </div>

      <div className="safety-metric-strip">
        <div><span>Readiness</span><b>{readiness.score}%</b><i><em style={{ width: `${readiness.score}%` }} /></i></div>
        <div><span>Accepted</span><b>{summary.acceptedCount}/{summary.eventCount}</b><small>classifications</small></div>
        {ASIL_ORDER.map((asil) => <div key={asil} className={`safety-asil-metric asil-${asil.toLowerCase()}`}><span>{asil === "QM" ? <Term k="qm" /> : ASIL_META[asil].label}</span><b>{summary.asilCounts[asil]}</b><small>events</small></div>)}
      </div>

      {tab === "hara" && (
        <div className="safety-workbench" {...tabPanelProps(tabPanelId, tab)}>
          <aside className="safety-event-nav">
            <div className="safety-panel-head"><div><span>Hazardous events</span><b>{events.length} in analysis</b></div></div>
            <div className="safety-event-list">
              {events.map((event, index) => {
                const item = project.items.find((candidate) => candidate.id === event.itemId);
                return (
                  <button key={event.id} id={safetyEventRowDomId(event.id)} className={selectedEventId === event.id ? "active" : ""} onClick={() => setSelectedEventId(event.id)}>
                    <span className="safety-event-index">HE-{String(index + 1).padStart(2, "0")}</span>
                    <span className="safety-event-copy"><b>{event.title}</b><small>{item?.name ?? "Unknown item"}</small></span>
                    {classificationRatingsComplete(event.classification) ? <AsilPill asil={effectiveAsil(event)} /> : <Pill>Not rated</Pill>}
                    <span className={`safety-decision-dot decision-${event.classification.decision.status}`} title={decisionLabel(event)} />
                  </button>
                );
              })}
              {!events.length && <div className="safety-nav-empty">No hazardous events yet.</div>}
            </div>
            {!locked && <Button variant="ghost" size="sm" icon={<IconPlus size={13} />} onClick={() => { setNewEventItemId(project.items[0]?.id ?? ""); setShowNewEvent(true); }}>Add event</Button>}
          </aside>

          <main className="safety-editor">
            {!selectedEvent ? (
              <EmptyState
                icon={<IconWarning size={24} />}
                title="Build the first hazardous event"
                hint="Start manually or let oxTARA derive reviewable candidates from existing damage scenarios. Derived content remains pending until a safety engineer accepts it."
                action={!locked && <div className="row row-wrap justify-center">
                  {candidates.length > 0 && <Button variant="accent" icon={<IconSparkle size={14} />} onClick={importCandidates}>Draft from TARA</Button>}
                  <Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => { setNewEventItemId(project.items[0]?.id ?? ""); setShowNewEvent(true); }}>Add manually</Button>
                </div>}
              />
            ) : (
              <div className="safety-editor-scroll">
                <div className="safety-editor-heading">
                  <div>
                    <span>{project.items.find((item) => item.id === selectedEvent.itemId)?.name ?? "Unknown item"}</span>
                    <TextInput disabled={locked} value={selectedEvent.title} aria-label="Hazardous event title" onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.title = e.target.value; }, "Edit event title")} />
                  </div>
                  <div className="safety-editor-badges">{selectedRatingsComplete ? <AsilPill asil={effectiveAsil(selectedEvent)} /> : <Pill>Not rated</Pill>}<Pill tone={selectedEvent.classification.decision.status === "accepted" ? "success" : selectedEvent.classification.decision.status === "rejected" ? "danger" : "warn"}>{decisionLabel(selectedEvent)}</Pill></div>
                </div>

                {locked && <div className="safety-lock-banner"><IconShield size={15} /><span>This approved revision is locked. Create the next revision to change the analysis.</span></div>}

                <section className="safety-editor-section">
                  <div className="safety-section-title"><span>01</span><div><b>Hazardous-event definition</b><small>Describe the malfunction, situation and potential harm independently of cybersecurity causes.</small></div></div>
                  <div className="safety-form-grid">
                    <Field label="Malfunctioning behaviour"><TextArea disabled={locked} rows={3} value={selectedEvent.malfunctioningBehavior} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.malfunctioningBehavior = e.target.value; }, "Edit malfunctioning behaviour")} /></Field>
                    <Field label="Operational situation"><TextArea disabled={locked} rows={3} value={selectedEvent.operationalSituation} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.operationalSituation = e.target.value; }, "Edit operational situation")} /></Field>
                    <Field label="Hazard"><TextArea disabled={locked} rows={3} value={selectedEvent.hazard} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.hazard = e.target.value; }, "Edit event hazard")} /></Field>
                    <Field label="Potential harm"><TextArea disabled={locked} rows={3} value={selectedEvent.harm} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.harm = e.target.value; }, "Edit potential harm")} /></Field>
                    <Field label="Affected persons" className="safety-form-wide"><TextInput disabled={locked} value={selectedEvent.affectedPersons} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.affectedPersons = e.target.value; }, "Edit affected persons")} /></Field>
                  </div>
                </section>

                <section className="safety-editor-section">
                  <div className="safety-section-title"><span>02</span><div><b><Term k="sec" /> classification</b><small>oxTARA calculates the <Term k="asil" /> deterministically; the engineering rationale and final acceptance remain human decisions.</small></div></div>
                  <div className="safety-rating-grid">
                    {(["severity", "exposure", "controllability"] as const).map((key) => {
                      const title = key === "severity" ? "Severity" : key === "exposure" ? "Exposure" : "Controllability";
                      const rationaleKey = `${key}Rationale` as "severityRationale" | "exposureRationale" | "controllabilityRationale";
                      return (
                        <div className="safety-rating-card" key={key}>
                          <div><span>{title}</span><b>{HARA_SCALE[key].find((option) => option.value === selectedEvent.classification[key])?.code ?? "Not selected"}</b></div>
                          <Select aria-label={title} disabled={locked} value={selectedEvent.classification[key] === null ? "" : String(selectedEvent.classification[key])} onChange={(e) => setRating(selectedEvent.id, key, e.target.value === "" ? null : Number(e.target.value))} options={[{ value: "", label: "Select a rating" }, ...HARA_SCALE[key].map((option) => ({ value: String(option.value), label: `${option.code} — ${option.label}` }))]} />
                          <TextArea disabled={locked} rows={3} placeholder={`${title} rationale (required for acceptance)`} value={selectedEvent.classification[rationaleKey]} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.classification[rationaleKey] = e.target.value; if (event.classification.source !== "model") event.classification.source = "engineer"; }, `Edit ${title.toLowerCase()} rationale`)} />
                        </div>
                      );
                    })}
                  </div>
                  <div className="safety-asil-decision">
                    <div className="safety-calculated-asil"><span>Calculated classification</span>{selectedRatingsComplete ? <><AsilPill asil={selectedEvent.classification.calculatedAsil} /><small>{ASIL_META[selectedEvent.classification.calculatedAsil].meaning}</small></> : <><Pill>Not rated</Pill><small>Select all three S/E/C ratings.</small></>}</div>
                    <Field label="Assigned classification" hint="Selecting a different result requires an explicit override rationale.">
                      <Select disabled={locked || !selectedRatingsComplete} value={selectedEvent.classification.assignedAsil ?? ""} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.classification.assignedAsil = (e.target.value || undefined) as Asil | undefined; }, e.target.value ? "Override ASIL classification" : "Clear ASIL override")} options={[{ value: "", label: selectedRatingsComplete ? `Use calculated (${ASIL_META[selectedEvent.classification.calculatedAsil].label})` : "Select S/E/C ratings first" }, ...ASIL_ORDER.map((asil) => ({ value: asil, label: ASIL_META[asil].label }))]} />
                    </Field>
                    {selectedEvent.classification.assignedAsil && selectedEvent.classification.assignedAsil !== selectedEvent.classification.calculatedAsil && (
                      <Field label="Override rationale" className="safety-override-rationale"><TextArea disabled={locked} rows={2} value={selectedEvent.classification.overrideReason ?? ""} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.classification.overrideReason = e.target.value; }, "Edit ASIL override rationale")} /></Field>
                    )}
                  </div>
                </section>

                <section className="safety-editor-section">
                  <div className="safety-section-title"><span>03</span><div><b>Safety goal and TARA trace</b><small>ASIL events require a safety goal; cybersecurity damage scenarios remain linked evidence, not ASIL inputs.</small></div></div>
                  <div className="safety-trace-grid">
                    <Field label="Safety goal">
                      <Select disabled={locked} value={selectedEvent.safetyGoalId ?? ""} onChange={(e) => updateEvent(selectedEvent.id, (event) => { event.safetyGoalId = e.target.value || undefined; }, "Link safety goal to event", false)} options={[
                        { value: "", label: !selectedRatingsComplete ? "No goal linked" : effectiveAsil(selectedEvent) === "QM" ? "No safety goal required for QM" : "Select or create a safety goal" },
                        ...(selectedEvent.safetyGoalId && goalTrace && !goalTrace.goal ? [{ value: selectedEvent.safetyGoalId, label: "Goal missing from this item" }] : []),
                        ...goals.filter(goal => goal.itemId === selectedEvent.itemId).map(goal => ({ value: goal.id, label: safetyGoalDisplayLabel(goal) })),
                      ]} />
                    </Field>
                    <div className="safety-trace-action">
                      {!selectedEvent.safetyGoalId && !locked && <Button variant="subtle" size="sm" icon={<IconPlus size={13} />} onClick={() => openGoalDialog(selectedEvent.itemId, undefined, selectedEvent.id)}>Create goal from event</Button>}
                      {goalTrace?.goal && <Button variant="subtle" size="sm" onClick={() => openSafetyGoal(goalTrace.goal.id)}>Open linked safety goal</Button>}
                      {goalTrace?.alignment === "pending" && <Pill>Alignment pending</Pill>}
                      {goalTrace?.alignment === "conflict" && <Pill tone="danger">ASIL conflict</Pill>}
                    </div>
                    <div className="safety-linked-evidence" role="group" aria-label="TARA damage evidence" ref={damageEvidence} tabIndex={-1}>
                      <span>TARA damage scenarios</span>
                      <div className="safety-linked-chip-list">{selectedEvent.linkedDamageScenarioIds.length ? trace.byEvent.get(selectedEvent.id)?.map(link => (
                        <span className="safety-linked-chip" key={link.id}>{damageLink(selectedEvent.id, link, "hara")}{!locked && <button type="button" title="Remove evidence link" aria-label={`Remove evidence link to ${link.label}`} onClick={() => unlinkDamageScenario(selectedEvent.id, link.id)}><IconX size={11} /></button>}</span>
                      )) : <small>No cybersecurity damage scenario linked.</small>}</div>
                      {!locked && (
                        <div className="safety-link-picker">
                          <Select aria-label="TARA damage scenario" value={damageLinkDraft} onChange={(e) => setDamageLinkDraft(e.target.value)} options={[
                            { value: "", label: "Select a TARA damage scenario" },
                            ...damageRecords.filter((damage) => damageWithinEventScope(selectedEvent, damage) && !selectedEvent.linkedDamageScenarioIds.includes(damage.id)).map((damage) => ({ value: damage.id, label: `${damage.ref ?? damage.id} · ${damage.title} — ${damage.assetName}` })),
                          ]} />
                          <Button variant="ghost" size="sm" disabled={!damageLinkDraft} onClick={() => linkDamageScenario(selectedEvent.id)}>Link evidence</Button>
                        </div>
                      )}
                    </div>
                  </div>
                </section>

                <div className="safety-editor-actions">
                  {!locked && <Button variant="danger" size="sm" icon={<IconTrash size={13} />} onClick={() => removeEvent(selectedEvent.id)}>Delete event</Button>}
                  <span />
                  {!locked && selectedEvent.classification.decision.status === "accepted" && <Button variant="subtle" size="sm" onClick={() => decideClassification(selectedEvent, "rejected")}>Return for revision</Button>}
                  {!locked && selectedEvent.classification.decision.status !== "accepted" && <Button variant="accent" size="sm" icon={<IconCheck size={14} />} onClick={() => decideClassification(selectedEvent, "accepted")}>Accept classification</Button>}
                </div>
              </div>
            )}
          </main>

          <aside className="safety-inspector">
            <div className="safety-panel-head"><div><span>Assurance</span><b>Publication gates</b></div><Pill tone={readinessTone}>{readinessLabel}</Pill></div>
            <div className="safety-inspector-scroll">
              <div className="safety-readiness-ring"><b>{readiness.score}%</b><span>concept readiness</span><div><i style={{ width: `${readiness.score}%` }} /></div></div>
              <div className="safety-check-list">
                {readiness.checks.map((check) => (
                  <React.Fragment key={check.id}>
                    <button className={check.state} onClick={() => {
                      const first = check.eventIds[0];
                      if (first && check.id === "event-references") inspectReferences(first);
                      else if (first) openHazardousEvent(first);
                    }}>
                      {check.state === "passed" ? <IconCheck size={13} /> : <IconWarning size={13} />}
                      <span><b>{check.label}</b><small>{check.detail}</small></span>
                    </button>
                    {check.id === "event-references" && check.eventIds.length > 1 && <details className="safety-reference-choices">
                      <summary>Choose an affected event ({check.eventIds.length})</summary>
                      <ul className="report-assessment-list">
                        {check.eventIds.map(id => <li key={id}><button type="button" onClick={() => inspectReferences(id)}>
                          {eventsById.get(id)?.title || "Untitled event"}
                        </button></li>)}
                      </ul>
                    </details>}
                  </React.Fragment>
                ))}
              </div>
              <div className="safety-document-control">
                <span>Document control</span>
                <Field label="Analysis owner"><TextInput disabled={locked} value={state.owner ?? ""} placeholder="Functional safety owner" onChange={(e) => mutateSafety((p) => { p.functionalSafety!.owner = e.target.value; }, "Edit functional-safety owner")} /></Field>
                <Field label="Independent reviewer"><TextInput disabled={locked} value={state.reviewer ?? ""} placeholder="Required for approval" onChange={(e) => mutateSafety((p) => { p.functionalSafety!.reviewer = e.target.value; }, "Edit functional-safety reviewer")} /></Field>
                <Field label="Review note"><TextArea disabled={locked} rows={3} value={state.approvalNote ?? ""} placeholder="Decision, assumptions or release constraints" onChange={(e) => mutateSafety((p) => { p.functionalSafety!.approvalNote = e.target.value; }, "Edit functional-safety review note")} /></Field>
                {state.status === "draft" && <Button variant="subtle" size="sm" onClick={sendForReview}>Send for review</Button>}
                {state.status === "inReview" && <Button variant="accent" size="sm" disabled={readiness.blockers > 0} title={approveBlockedReason} ariaDescribedBy={approveBlockedReason ? "safety-approve-reason" : undefined} onClick={approve}>Approve baseline</Button>}
                {state.status === "inReview" && approveBlockedReason && <p id="safety-approve-reason" className="safety-form-reason">{approveBlockedReason}</p>}
                {state.status === "approved" && state.approvedAt && !Number.isNaN(Date.parse(state.approvedAt)) && <p className="safety-form-reason">Approved {new Date(state.approvedAt).toLocaleString()}{state.reviewer?.trim() ? ` · reviewer ${state.reviewer.trim()}` : ""}</p>}
                {state.status === "approved" && <Button variant="accent" size="sm" onClick={nextRevision}>Create next revision</Button>}
              </div>
              <div className="safety-standard-note"><IconShield size={14} /><p><b>Human authority retained.</b> oxTARA assists with structure, consistency and traceability. It does not certify the item or replace the responsible safety engineer.</p></div>
            </div>
          </aside>
        </div>
      )}

      {tab === "goals" && (
        <div className="safety-goals-view" {...tabPanelProps(tabPanelId, tab)}>
          <div className="safety-view-intro"><div><span>Functional safety concept</span><h2>Safety goals</h2><p>Review safety requirements, their safe states and the hazardous events they cover.</p></div>{!locked && <Button variant="accent" icon={<IconPlus size={14} />} disabled={!project.items.length} onClick={() => openGoalDialog(project.items.length === 1 ? project.items[0].id : "")}>New safety goal</Button>}</div>
          <div className="safety-goal-grid">
            {goals.map((goal) => {
              const linkedEvents = events.filter((event) => event.itemId === goal.itemId && event.safetyGoalId === goal.id);
              const alignments = linkedEvents.map((event) => safetyGoalAlignment(goal, event));
              const conflict = alignments.includes("conflict");
              const pending = alignments.includes("pending");
              return (
                <article className="safety-goal-card" key={goal.id}>
                  <header><div><span id={`safety-goal-reference-${goal.id}`}>{goal.itemName}</span><h3 id={`safety-goal-heading-${goal.id}`} aria-describedby={`safety-goal-reference-${goal.id}`} tabIndex={-1}>{goal.title.trim() || "Untitled safety goal"}</h3></div><AsilPill asil={goal.asil} /></header>
                  <p>{goal.description || "No safety-goal description recorded."}</p>
                  <dl><div><dt><Term k="safeState" /></dt><dd>{goal.safeState || "Not defined"}</dd></div><div><dt><Term k="ftti" /></dt><dd>{goal.faultTolerantTimeInterval || "Not recorded"}</dd></div><div><dt>Verification</dt><dd>{goal.verificationCriteria || "Not defined"}</dd></div><div><dt>Owner</dt><dd>{goal.owner || "Unassigned"}</dd></div></dl>
                  <div className="safety-goal-trace"><span>{linkedEvents.length} linked event{linkedEvents.length === 1 ? "" : "s"}</span><Pill tone={conflict ? "danger" : pending || !linkedEvents.length ? "default" : "success"}>{conflict ? "ASIL conflict" : pending ? "Assessment required" : linkedEvents.length ? "ASIL aligned" : "No event linked"}</Pill></div>
                  {linkedEvents.length > 0 && <ul className="report-assessment-list" aria-label="Linked hazardous events">
                    {linkedEvents.map(event => <li key={event.id}><button type="button" onClick={() => openHazardousEvent(event.id)}>
                      {event.title || "Untitled event"}
                    </button></li>)}
                  </ul>}
                  {!locked && <footer><Button variant="ghost" size="sm" icon={<IconEdit size={13} />} onClick={() => openGoalDialog(goal.itemId, goal)}>Edit</Button><Button variant="ghost" size="sm" icon={<IconTrash size={13} />} onClick={() => removeGoal(goal.itemId, goal.id)}>Delete</Button></footer>}
                </article>
              );
            })}
            {!goals.length && <EmptyState icon={<IconShield size={24} />} title="No safety goals yet" hint={project.items.length ? "Create a goal for an item or from a hazardous event." : "Add an item to the analysis before creating a safety goal."} />}
          </div>
        </div>
      )}

      {tab === "interface" && (
        <div className="safety-interface-view" {...tabPanelProps(tabPanelId, tab)}>
          <div className="safety-view-intro"><div><span>Cross-domain traceability</span><h2>TARA ↔ <Term k="hara" /> interface</h2><p>Cybersecurity damage scenarios can contribute causes; ASIL remains determined solely by the functional-safety hazardous event.</p></div></div>
          <div className="safety-interface-flow"><div><IconFlow size={18} /><span>Cybersecurity evidence</span><b>Damage scenario</b></div><i /><div><IconWarning size={18} /><span>Functional safety</span><b>Hazardous event</b></div><i /><div><IconShield size={18} /><span>Safety concept</span><b>Safety goal</b></div></div>
          <div className="safety-interface-table-wrap">
            <table className="safety-interface-table"><thead><tr><th>Cybersecurity damage scenario</th><th>Hazardous event</th><th>S / E / C</th><th>ASIL</th><th>Safety goal</th><th>Decision</th></tr></thead><tbody>
              {events.map((event) => {
                const rated = classificationRatingsComplete(event.classification);
                const traceGoal = eventSafetyGoal(project, event);
                const decision = event.classification.decision.status;
                return <tr key={event.id}>
                  <td>{event.linkedDamageScenarioIds.length ? trace.byEvent.get(event.id)?.map(link => <span key={link.id}>{damageLink(event.id, link, "interface")}</span>) : <small>Not linked</small>}</td>
                  <td><button id={safetyEventRowDomId(event.id)} onClick={() => openHazardousEvent(event.id)}>{event.title}</button><small>{event.hazard || "Hazard not defined"}</small></td>
                  <td><code>S{event.classification.severity ?? "—"} · E{event.classification.exposure ?? "—"} · C{event.classification.controllability ?? "—"}</code></td>
                  <td>{rated ? <AsilPill asil={effectiveAsil(event)} /> : <Pill>Not rated</Pill>}</td>
                  <td>{traceGoal.goal ? <button onClick={() => openSafetyGoal(traceGoal.goal.id)}>{traceGoal.label.replace(` · ${traceGoal.goal.id}`, "")}</button> : <small>{traceGoal.label}</small>}</td>
                  <td><Pill tone={decision === "accepted" ? "success" : decision === "rejected" ? "danger" : "warn"}>{decision}</Pill></td>
                </tr>;
              })}
              {!events.length && <tr><td colSpan={6}>No hazardous events are available for interface analysis.</td></tr>}
            </tbody></table>
          </div>
        </div>
      )}

      <Modal open={showNewEvent} title="Add hazardous event" onClose={() => setShowNewEvent(false)} footer={<><Button variant="ghost" onClick={() => setShowNewEvent(false)}>Cancel</Button><Button variant="accent" disabled={!newEventTitle.trim() || !project.items.length} title={!project.items.length ? NO_ITEM_REASON : !newEventTitle.trim() ? "Enter a hazardous-event title first." : undefined} onClick={addEvent}>Add event</Button></>}>
        {!project.items.length && <p className="safety-form-reason" role="status">{NO_ITEM_REASON}</p>}
        <Field label="Item"><Select value={newEventItemId} onChange={(e) => setNewEventItemId(e.target.value)} options={project.items.map((item) => ({ value: item.id, label: item.name }))} /></Field>
        <Field label="Hazardous-event title" hint="Use a concise description of the hazard in an operational situation."><TextInput autoFocus value={newEventTitle} onChange={(e) => setNewEventTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addEvent()} /></Field>
      </Modal>

      <Modal open={!!goalDialog} width={680} title={goalDialog?.goal ? "Edit safety goal" : "Create safety goal"} onClose={() => setGoalDialog(null)} footer={<><Button variant="ghost" onClick={() => setGoalDialog(null)}>Cancel</Button><Button variant="accent" disabled={!!goalSaveBlocker} title={goalSaveBlocker || undefined} onClick={saveGoal}>Save safety goal</Button></>}>
        <div className="safety-goal-form">
          {goalSaveBlocker && <p className="safety-form-reason safety-form-wide" role="status">{goalSaveBlocker}</p>}
          {goalDialog && <Field label="Item" className="safety-form-wide">
            <Select value={goalDialog.itemId} disabled={!!goalDialog.goal || !!goalDialog.eventId || project.items.length === 1}
              onChange={e => setGoalDialog({ ...goalDialog, itemId: e.target.value })} options={[
                ...(!goalDialog.itemId ? [{ value: "", label: "Choose an item" }] : []),
                ...project.items.map(item => ({ value: item.id, label: `${recordRef(project, item.id) ?? item.id} · ${item.name}` })),
              ]} />
          </Field>}
          <Field label="Safety goal"><TextInput autoFocus value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} /></Field>
          <Field label="ASIL"><Select value={goalAsil} onChange={(e) => setGoalAsil(e.target.value as Asil | "")} options={[{ value: "", label: "Select ASIL" }, ...ASIL_ORDER.map((asil) => ({ value: asil, label: ASIL_META[asil].label }))]} /></Field>
          <Field label="Description" className="safety-form-wide"><TextArea rows={3} value={goalDescription} onChange={(e) => setGoalDescription(e.target.value)} /></Field>
          <Field label="Safe state"><TextArea rows={2} value={goalSafeState} onChange={(e) => setGoalSafeState(e.target.value)} /></Field>
          <Field label="Fault-tolerant time interval"><TextInput placeholder="e.g. 100 ms, or TBD with rationale" value={goalFtti} onChange={(e) => setGoalFtti(e.target.value)} /></Field>
          <Field label="Verification criteria"><TextArea rows={2} value={goalVerification} onChange={(e) => setGoalVerification(e.target.value)} /></Field>
          <Field label="Owner"><TextInput value={goalOwner} onChange={(e) => setGoalOwner(e.target.value)} /></Field>
        </div>
      </Modal>
    </div>
  );
}
