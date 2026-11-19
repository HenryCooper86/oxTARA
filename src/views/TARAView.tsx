// TARA Builder: item tree + detail editor + AI assistant
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { resolveAssetRecordSelection, resolveTaraSelectionOnEffect, useApp, type AssetRecordSelection } from "../lib/store";
import { newItem, projectReadiness, summarizeProject } from "../lib/engine";
import { buildRiskRegister, filterRiskRegister, type RegisterReviewPosition, type RegisterImportReview } from "../lib/risk-register";
import { buildGuidedJourney, type BoundaryExample, type BoundaryExampleId } from "../lib/guided-experience";
import { nextGuidedTask, type GuidedEditorRequest } from "../lib/guided-next-task";
import type { ReportSourceRef } from "../lib/types";
import type { SearchHit } from "../lib/search";
import { ItemEditor } from "../components/builder/ItemEditor";
import { ReviewResponseWorkspace } from "../components/builder/ReviewResponsePanel";
import { RiskRegister, type RegisterFocus } from "../components/builder/RiskRegister";
import { AssetEditor } from "../components/builder/AssetEditor";
import { FirstRunChecklist, GuidedStageBanner } from "../components/builder/GuidedJourney";
import { TreatmentPanel } from "../components/assurance/TreatmentPanel";
import { Assistant, type AssistantContext } from "../components/Assistant";
import { StepHelp } from "../components/StepHelp";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { Button, EmptyState, Modal, Field, TextInput, TextArea, Pill } from "../components/ui";
import { IconCar, IconPlus, IconShield, IconWarning } from "../components/icons";

/** The DOM id an item-tree row renders with -- shared between the row's own
 *  JSX below and the reveal effect that scrolls it into view, so the two are
 *  one string rather than two template literals that could drift apart. Same
 *  reason, and the same shape, as AssetEditor.tsx's `recordDomId`. The `kind`
 *  segment keeps an item and an asset that happened to share a raw id apart. */
export function treeRowDomId(kind: "item" | "asset", id: string): string {
  return `tara-tree-${kind}-${id}`;
}

function registerForSelection(hit: SearchHit | null): RegisterFocus | null {
  if (hit?.intent === "residual-review" || hit?.intent === "residual-above" || hit?.intent === "initial-above" || hit?.intent === "priority-scenarios") return { mode: "register", filter: hit.intent };
  if (hit?.kind === "control") return { mode: "controls", id: hit.id };
  return null;
}

export function TARAView({ reportRecord }: { reportRecord?: Pick<ReportSourceRef, "id" | "kind"> } = {}) {
  const reportPathId = reportRecord?.kind === "attackPath" ? reportRecord.id : undefined;
  const app = useApp();
  const project = app.current;
  const [lastImport, setLastImport] = useState<RegisterImportReview>();
  // Open the requested register tab or filtered queue on the first render.
  const [registerFocus, setRegisterFocus] = useState<RegisterFocus | null>(() => registerForSelection(app.pendingSelection)
    ?? (app.initialSection === "controls" ? { mode: "controls" } : null));
  const [showRegister, setShowRegister] = useState(!!registerFocus);
  const [treatmentFocus, setTreatmentFocus] = useState<{ projectId: string; pathId: string; origin?: RegisterReviewPosition } | null>(() =>
    project && app.pendingSelection?.kind === "attackPath" && app.pendingSelection.intent === "treatment"
      ? { projectId: project.id, pathId: app.pendingSelection.id } : null);
  const activeTreatment = treatmentFocus?.projectId === project?.id ? treatmentFocus : null;
  // Seeded at mount from the *unconsumed* pending hit. `app.pendingSelection`
  // is a plain field read -- the same one the effect's dependency array below
  // already performs every render -- never `consumePendingSelection`, which
  // clears the store and belongs in an effect, never on the render path.
  //
  // Without this, a search hit that navigates into this view renders the first
  // item (or, on the very first commit, the "no item selected" empty state) for
  // one frame and swaps to the real target a frame later. That flash is the
  // small version of the problem; the load-bearing version is that it left the
  // whole record-level highlight unreachable from any render-only test, since
  // the only path that ever set it ran inside an effect. Seeding the three
  // states from the same two pure functions the effect uses makes the first
  // commit already correct -- exactly the argument AssetEditor.tsx's own
  // `expandedThreats` initializer makes one layer down.
  //
  // `true` for `projectChanged` because mount *is* a project change as far as
  // this component is concerned: with nothing pending, that branch yields the
  // first-item fallback the effect's own first run would apply anyway, so this
  // changes when the value appears, not what it is. The effect below still owns
  // every update after mount and still performs the read-and-clear; re-applying
  // the same hit there sets the two id states to the values they already hold
  // (React bails out) and the record selection to a fresh, equal object.
  const [mountSelection] = useState(() => ({
    ids: resolveTaraSelectionOnEffect(app.pendingSelection, true, app.current?.items[0]?.id ?? null),
    record: resolveAssetRecordSelection(app.pendingSelection),
  }));
  const [selectedItemId, setSelectedItemId] = useState<string | null>(mountSelection.ids?.itemId ?? null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(mountSelection.ids?.assetId ?? null);
  // Phase 4 Task 12: the record-level counterpart to selectedItemId/
  // selectedAssetId above -- which single damage scenario, threat scenario,
  // attack path or mitigation (the four kinds AssetEditor.tsx renders, none
  // of which had a selection concept before this) a search result named.
  // Replaces the old `selectedThreatId`, which was dead code with a live
  // reader: it was declared, reset to null in every handler below, and
  // never once set to anything else -- only ever read to build the
  // Assistant's ctx.threatId/threatTitle/stride a few lines down, which were
  // therefore always undefined. This is real: set from an actual search
  // selection (resolveAssetRecordSelection, store.tsx) inside the effect
  // below, passed straight down to AssetEditor.tsx as `assetRecordSelection`
  // for it to highlight, and also the source `selectedThreatId` (below,
  // derived, not re-declared) reads for the Assistant -- so the Assistant's
  // threat context is now honest (sometimes populated, from a real search
  // selection) rather than permanently absent.
  const [assetRecordSelection, setAssetRecordSelection] = useState<AssetRecordSelection | null>(mountSelection.record);
  const [editorRequest, setEditorRequest] = useState<GuidedEditorRequest | null>(null);
  const consumeEditorRequest = useCallback(() => setEditorRequest(null), []);
  const [showNewItem, setShowNewItem] = useState(false);
  const [itemName, setItemName] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [selectedBoundaryExampleId, setSelectedBoundaryExampleId] = useState<BoundaryExampleId | null>(null);

  const selectedItem = project?.items.find((i) => i.id === selectedItemId) ?? null;
  const selectedAsset = selectedItem?.assets.find((a) => a.id === selectedAssetId) ?? null;

  const summary = useMemo(() => (project ? summarizeProject(project, app.feasibilityMethod) : null), [project, app.feasibilityMethod]);
  const readiness = useMemo(() => (project ? projectReadiness(project, app.feasibilityMethod) : null), [project, app.feasibilityMethod]);
  const journey = useMemo(() => (readiness ? buildGuidedJourney(readiness) : null), [readiness]);
  const nextTask = useMemo(() => (project ? nextGuidedTask(project, app.feasibilityMethod) : null), [project, app.feasibilityMethod]);
  const nextDecision = useMemo(() => {
    if (!project || !activeTreatment || registerFocus?.mode === "changes") return null;
    const rows = buildRiskRegister(project, app.feasibilityMethod);
    const current = rows.find((row) => row.target.id === activeTreatment.pathId);
    if (current?.status !== "recorded") return null;
    const origin = activeTreatment.origin;
    const visible = origin ? filterRiskRegister(rows, origin.query, origin.filter, origin.riskFilter, origin.needsRationale) : rows;
    const residualReview = origin?.filter === "residual-review";
    if (residualReview && current.residual === null) return null;
    const start = origin?.rowIndex ?? 0;
    let rowIndex = residualReview ? Math.min(start, visible.length - 1)
      : visible.findIndex((row, index) => index >= start && row.status === "treatment");
    if (rowIndex < 0 && start > 0 && !residualReview) rowIndex = visible.findIndex(row => row.status === "treatment");
    if (rowIndex < 0) return null;
    const row = visible[rowIndex];
    return { row, residualReview, origin: origin && { ...origin, rowId: row.id, rowIndex } };
  }, [project, activeTreatment, app.feasibilityMethod, registerFocus?.mode]);
  const editorRef = useRef<HTMLDivElement>(null);

  // Resets selection to the first item on mount/project-switch, the same as
  // before Task 11 -- also the one place a search result's pending selection
  // is read: a search hit that lands here (kind "item" or "asset";
  // damage/threat/attack-path/mitigation are Task 12's tier) always carries
  // `itemId`, and `assetId` too for an asset hit, so folding the read in
  // here means one pending value drives both selectedItemId and
  // selectedAssetId with no risk of a second, separately-declared effect
  // racing this one for which write lands last in the same commit -- see
  // this task's brief on why TARAView is the one view where that would be
  // awkward. `app` is deliberately not a dependency: it's a fresh object
  // every AppProvider render (see store.tsx), and consumePendingSelection
  // reads a ref internally, so a closure over an older `app` still reads
  // the live value -- adding it here would just make this effect refire on
  // every keystroke elsewhere in the app. `app.pendingSelection` (the field)
  // *is* a dependency, though: it's what lets a hit selected while already
  // sitting on TARAView reselect, not just one that arrives via a fresh
  // navigation.
  //
  // That extra dependency is exactly what the fold above makes non-trivial:
  // this effect also fires on every ordinary project switch, and its
  // fallback branch there always resets to the first item. If the
  // fallback ran unconditionally on *every* firing, the second firing this
  // task's fix produces -- once consumePendingSelection's own read-and-clear
  // flips `pendingSelection` from the hit back to null a moment after the
  // first firing already applied it -- would immediately clobber that
  // selection back to the first item, undoing the very thing this task
  // exists to fix. `projectKeyRef` is what tells the two apart: it's
  // compared each run against this run's own project identity (not read
  // reactively -- a ref survives across renders without itself being a
  // dependency), so `resolveTaraSelectionOnEffect` (store.tsx) can tell "the
  // project actually changed, fall back to the first item" apart from "nothing
  // about the project changed, this firing is just pendingSelection's own
  // clearing echo -- do nothing". See store.test.ts for that decision
  // covered directly with no DOM.
  //
  // Phase 4 Task 12 adds one more write to the same `if (resolved)` branch:
  // `setAssetRecordSelection(resolveAssetRecordSelection(pending))`. It has
  // to live inside that same guard, not run unconditionally every firing,
  // for exactly the reason `setSelectedThreatId(null)` used to run
  // unconditionally there and that was fine -- except it isn't fine here.
  // The echo firing (pending back to null, projectChanged false) leaves
  // `resolved` null, so this branch -- and the write inside it -- is
  // skipped entirely, which is what lets the record selection this task's
  // effect just applied survive the echo instead of being clobbered back to
  // null a moment later. `resolveAssetRecordSelection` on a null/irrelevant
  // `pending` already returns null on its own, so the *other* case this
  // branch covers -- a genuine project switch with nothing pending -- still
  // correctly drops any lingering record highlight from the project that
  // was just left, via the exact same call.
  const projectKey = project ? `${project.id}|${project.items[0]?.id ?? ""}` : null;
  const projectKeyRef = useRef(app.initialSection === "controls" ? projectKey : null);
  // Apply the new project selection before its register button can receive the first click.
  useLayoutEffect(() => {
    const projectChanged = projectKeyRef.current !== projectKey;
    projectKeyRef.current = projectKey;

    const pending = app.consumePendingSelection();
    if (projectChanged || pending) setEditorRequest(project && pending?.kind === "damage" && pending.intent === "assessment"
      ? { projectId: project.id, action: "edit-damage", target: pending } : null);
    if (projectChanged || pending) setTreatmentFocus(
      project && pending?.kind === "attackPath" && pending.intent === "treatment"
        ? { projectId: project.id, pathId: pending.id } : null);
    // Register destinations take precedence over the ordinary item-tree selection.
    const register = registerForSelection(pending);
    if (register) {
      setShowRegister(true);
      setRegisterFocus(register);
      return;
    }
    const resolved = resolveTaraSelectionOnEffect(pending, projectChanged, project?.items[0]?.id ?? null);
    if (resolved) {
      setRegisterFocus(null);
      setShowRegister(false);
      setSelectedItemId(resolved.itemId);
      setSelectedAssetId(resolved.assetId);
      setAssetRecordSelection(resolveAssetRecordSelection(pending));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, project?.items[0]?.id, app.pendingSelection]);

  // Scrolls the selected tree row into view. A search hit can name a row far
  // below the fold of a long item tree, and the tree is its own scroll
  // container: measured with 14 items, the row selected by search sat ~293px
  // below the visible area with the list still at scrollTop 0, permanently.
  // AssetEditor's four record kinds already reveal themselves this way; the
  // nav tree inherited nothing.
  //
  // `block: "nearest"` rather than "center" so an ordinary click -- on a row
  // that is by definition already visible -- scrolls nothing at all; only a
  // row genuinely off-screen moves, and only far enough to be on-screen.
  // Deferred one frame for the same reason AssetEditor's reveal is: the row may
  // have been committed in this very render. Guarded on `document` and
  // `requestAnimationFrame` because the test run has neither (vitest's "node"
  // environment) -- which is also why this effect's *imperative* half stays
  // unverified by the suite, and why the id it targets comes from the same
  // `treeRowDomId` the rows render with rather than a second literal.
  useEffect(() => {
    const targetId = selectedAssetId
      ? treeRowDomId("asset", selectedAssetId)
      : selectedItemId ? treeRowDomId("item", selectedItemId) : null;
    if (!targetId) return;
    if (typeof document === "undefined" || typeof requestAnimationFrame === "undefined") return;
    const raf = requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedItemId, selectedAssetId]);

  if (!project) {
    return (
      <EmptyState icon={<IconShield size={24} />} title="No project open" hint="Create or open a project from the dashboard." />
    );
  }

  const addItem = () => {
    if (!itemName.trim()) return;
    const it = newItem({ name: itemName.trim(), description: itemDesc.trim() });
    app.mutateProject((p) => { p.items.push(it); }, "Add item");
    setItemName(""); setItemDesc("");
    setSelectedBoundaryExampleId(null);
    setShowNewItem(false);
    setSelectedItemId(it.id);
    setSelectedAssetId(null);
    setAssetRecordSelection(null);
    app.toast("Boundary added", "success");
  };

  const openBoundary = (example?: BoundaryExample) => {
    setEditorRequest(null);
    setTreatmentFocus(null);
    setRegisterFocus(null);
    setShowRegister(false);
    setItemName(example?.name ?? "");
    setItemDesc(example?.description ?? "");
    setSelectedBoundaryExampleId(example?.id ?? null);
    setShowNewItem(true);
  };

  const selectAsset = (assetId: string) => {
    setTreatmentFocus(null);
    setRegisterFocus(null);
    setShowRegister(false);
    setSelectedAssetId(assetId);
    setAssetRecordSelection(null);
  };

  const openPathReview = (target: SearchHit, origin?: RegisterReviewPosition) => {
    const repair = target.intent === "assessment";
    setTreatmentFocus(repair ? null : { projectId: project.id, pathId: target.id, origin });
    setRegisterFocus(repair && origin ? { mode: "register", resume: { ...origin, action: "record" } } : null);
    setShowRegister(false);
    setSelectedItemId(target.itemId ?? null);
    setSelectedAssetId(target.assetId ?? null);
    setAssetRecordSelection(resolveAssetRecordSelection(target));
    editorRef.current?.scrollTo({ top: 0 });
    editorRef.current?.focus();
  };

  const fromReviewResponse = registerFocus?.mode === "response" && registerFocus.origin?.projectId === project.id;
  const fromComparison = registerFocus?.mode === "changes" && registerFocus.origin?.projectId === project.id;
  const fromReviewDraft = registerFocus?.mode === "review" && registerFocus.origin?.projectId === project.id;
  const fromControls = registerFocus?.mode === "controls" && registerFocus.origin?.projectId === project.id;
  const toggleRegister = () => {
    setTreatmentFocus(null);
    if (!showRegister && activeTreatment?.origin) setRegisterFocus({ mode: "register", resume: activeTreatment.origin });
    else if (showRegister || (registerFocus?.mode !== "register" && !fromReviewResponse && !fromControls && !fromComparison && !fromReviewDraft)) setRegisterFocus(null);
    setShowRegister(!showRegister);
  };

  const continueAnalysis = () => {
    if (!nextTask) return;
    if (nextTask.kind === "boundary") { openBoundary(); return; }
    if (nextTask.kind === "reports") { app.setView("reports"); return; }
    if (nextTask.kind === "treatment") { openPathReview(nextTask.target); return; }
    const target = nextTask.target;
    setTreatmentFocus(null);
    setEditorRequest(nextTask.action ? { projectId: project.id, action: nextTask.action, target } : null);
    if (target.view !== "tara") {
      app.setPendingSelection(target);
      app.setView(target.view);
      return;
    }
    setRegisterFocus(null);
    setShowRegister(false);
    setSelectedItemId(target.itemId ?? null);
    setSelectedAssetId(target.assetId ?? null);
    setAssetRecordSelection(resolveAssetRecordSelection(target));
    editorRef.current?.scrollTo({ top: 0 });
    if (!nextTask.action || nextTask.action === "review-controls") editorRef.current?.focus();
  };

  // The threat context the Assistant gets: derived from assetRecordSelection,
  // not a separately-tracked id -- see that state's own doc above for why a
  // second, independent "which threat" variable is exactly the ambiguity
  // this task exists to remove. Present for a "threat" selection (its own
  // id) and for "attackPath"/"mitigation" (their parent threatId); absent
  // for "damage" (never nested under a threat) and whenever nothing has
  // been selected in this asset yet.
  //
  // This is a *write* target, not just a label: the Copilot's "Attack paths",
  // "Mitigations" and "Feasibility" actions push generated records into this
  // exact threat and stamp an aiEvidence entry naming it (generation.ts's
  // applyGeneratedItems). That is why AssetEditor retargets it whenever the
  // engineer opens a threat card (`onSelectRecord`, above) instead of leaving
  // it pinned to whatever a search last selected, and why Assistant.tsx names
  // the target on screen rather than showing the asset alone.
  const selectedThreatId = assetRecordSelection?.threatId ?? null;
  const ctx: AssistantContext = {
    itemId: selectedItemId ?? undefined,
    itemName: selectedItem?.name,
    itemDescription: selectedItem?.description,
    assetId: selectedAssetId ?? undefined,
    assetName: selectedAsset?.name,
    assetDescription: selectedAsset?.description,
    threatId: selectedThreatId ?? undefined,
    threatTitle: selectedAsset?.threatScenarios.find((t) => t.id === selectedThreatId)?.title,
    stride: selectedAsset?.threatScenarios.find((t) => t.id === selectedThreatId)?.stride,
  };

  return (
    <div className="tara-layout">
      {/* left: tree */}
      <div className="tara-left">
        <div className="row tara-tree-head">
          <span className="section-title section-title-flush">Boundaries</span>
          <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => openBoundary()}>Add boundary</Button>
        </div>
        <button type="button" className={`btn btn-sm ${showRegister ? "btn-accent" : "btn-subtle"}`} aria-pressed={showRegister} onClick={toggleRegister}>Risk register</button>
        <div className="tara-tree-list">
          {project.items.length === 0 && (
            <div className="muted small tara-tree-empty">No system boundaries yet.</div>
          )}
          {project.items.map((it) => (
            <div key={it.id}>
              <button
                id={treeRowDomId("item", it.id)}
                className={`tree-item ${selectedItemId === it.id && !selectedAssetId && !showRegister ? "active" : ""}`}
                onClick={() => { setTreatmentFocus(null); setRegisterFocus(null); setShowRegister(false); setSelectedItemId(it.id); setSelectedAssetId(null); setAssetRecordSelection(null); }}
              >
                <IconCar size={15} />
                <span className="tree-item-label truncate">{it.name}</span>
              </button>
              {it.assets.map((a) => (
                <button
                  key={a.id}
                  id={treeRowDomId("asset", a.id)}
                  className={`tree-item tree-asset ${selectedAssetId === a.id && !showRegister ? "active" : ""}`}
                  onClick={() => { setSelectedItemId(it.id); selectAsset(a.id); }}
                >
                  <IconShield size={13} />
                  <span className="truncate">{a.name}</span>
                </button>
              ))}
            </div>
          ))}
        </div>

        {project.items.length > 0 && summary && readiness && (
          <div className="analysis-pulse-card">
            <div className="analysis-pulse-head"><span>Analysis checks</span><b>{readiness.score}%</b></div>
            <div className="progress-track"><span style={{ width: `${readiness.score}%` }} /></div>
            <div className="analysis-pulse-next">{readiness.nextAction}</div>
            <div className="analysis-pulse-stats">
              <span><b>{readiness.steps.filter((step) => step.complete).length}/{readiness.steps.length}</b> checks completed</span>
              {summary.unassessedThreatCount > 0 && <Pill tone="warn">{summary.unassessedThreatCount} need assessment</Pill>}
              {(summary.riskCounts[5] ?? 0) + (summary.riskCounts[4] ?? 0) > 0 ? (
                <Pill tone="danger"><IconWarning size={11} /> {(summary.riskCounts[5] ?? 0) + (summary.riskCounts[4] ?? 0)} priority</Pill>
              ) : (
                <Pill tone="accent"><IconShield size={11} /> In progress</Pill>
              )}
            </div>
          </div>
        )}
      </div>

      {/* center: editor */}
      <div className="tara-center" ref={editorRef} tabIndex={-1} role="region" aria-label="Analysis editor">
        <ReviewResponseWorkspace key={project.id}>
        {showRegister ? (
          <RiskRegister key={project.id} project={project} method={app.feasibilityMethod}
            lastImport={lastImport?.projectId === project.id ? lastImport : undefined} onImportReview={setLastImport}
            onReturnToList={setRegisterFocus}
            focus={registerFocus ?? undefined} onTreat={openPathReview} onOpen={(target, origin) => {
            const list = origin?.action === "comparison" ? { mode: "changes" as const, origin }
              : origin?.action === "reviewDraft" ? { mode: "review" as const, origin } : null;
            if (target.kind === "control") {
              const parent = list ?? (registerFocus?.mode === "controls" ? registerFocus.parent : undefined);
              setRegisterFocus({ mode: "controls", id: target.id, parent });
              return;
            }
            if (list && target.intent === "treatment") {
              openPathReview(target);
              setRegisterFocus(list);
              return;
            }
            setSelectedItemId(target.itemId ?? null);
            setSelectedAssetId(target.assetId ?? null);
            setAssetRecordSelection(resolveAssetRecordSelection(target));
            const reviewKind = origin?.action === "reviewDraft" ? origin.kind : undefined;
            const focusRationale = typeof origin?.action === "object" || reviewKind === "missingRationale";
            if (focusRationale || reviewKind === "incompleteImpact") setEditorRequest({
              projectId: project.id, action: target.kind === "damage" ? "edit-damage" : "edit-path", target, focusRationale,
            });
            if (origin?.action === "reviewResponse") setRegisterFocus({ mode: "response", origin });
            else if (origin?.action === "controlThreat") setRegisterFocus({ mode: "controls", origin, parent: registerFocus?.mode === "controls" ? registerFocus.parent : undefined });
            else if (origin?.action === "comparison" || origin?.action === "reviewDraft") setRegisterFocus(list);
            else setRegisterFocus(origin ? { mode: "register", resume: origin } : null);
            editorRef.current?.focus();
            setShowRegister(false);
          }} />
        ) : project.items.length === 0 ? (
          <FirstRunChecklist
            selectedExampleId={selectedBoundaryExampleId}
            onDefineBoundary={() => openBoundary()}
            onSelectExample={openBoundary}
            onBrowseExamples={() => app.setView("library")}
          />
        ) : (
          <div className="guided-editor-stack">
            {!activeTreatment && !registerFocus && !assetRecordSelection?.safetyOrigin && reportRecord && (
              (reportRecord.kind === "item" && !selectedAsset && selectedItem?.id === reportRecord.id) ||
              (reportRecord.kind === "asset" && selectedAsset?.id === reportRecord.id && !assetRecordSelection) ||
              (assetRecordSelection?.kind === reportRecord.kind && assetRecordSelection.id === reportRecord.id)) &&
              <div><Button variant="subtle" size="sm" onClick={() => app.setView("reports")}>Back to report</Button></div>}
            {fromComparison && !activeTreatment && <div><Button variant="subtle" size="sm" onClick={toggleRegister}>Back to comparison</Button></div>}
            {fromReviewDraft && !activeTreatment && <div><Button variant="subtle" size="sm" onClick={toggleRegister}>Back to review draft</Button></div>}
            {fromControls && <div><Button variant="subtle" size="sm" onClick={toggleRegister}>Back to controls register</Button></div>}
            {fromReviewResponse && <div><Button variant="subtle" size="sm" onClick={toggleRegister}>Back to review response</Button></div>}
            {registerFocus?.mode === "register" && registerFocus.resume?.projectId === project.id && (
              <div><Button variant="subtle" size="sm" onClick={toggleRegister}>Back to risk register</Button></div>
            )}
            {journey && nextTask && <GuidedStageBanner journey={journey} nextTask={activeTreatment ? undefined : nextTask} focusedStage={activeTreatment ? "treatment" : undefined} onContinue={activeTreatment ? undefined : continueAnalysis} />}
            {activeTreatment ? (
              <section className="analysis-treatment" aria-label="Record risk treatment">
                <div className="analysis-treatment-toolbar">
                  <Button variant="subtle" size="sm" onClick={() => {
                    if (activeTreatment.origin || fromComparison || fromReviewDraft) toggleRegister();
                    else if (activeTreatment.pathId === reportPathId) app.setView("reports");
                    else {
                      setTreatmentFocus(null);
                      editorRef.current?.focus();
                    }
                  }}>
                    {fromReviewDraft ? "Back to review draft" : fromComparison ? "Back to comparison" : activeTreatment.origin ? "Back to risk register" : activeTreatment.pathId === reportPathId ? "Back to report" : "Back to assessment"}
                  </Button>
                  {nextDecision && (
                    <Button variant="subtle" size="sm" onClick={() => openPathReview(nextDecision.row.status === "assessment"
                      ? { ...nextDecision.row.target, intent: "assessment" } : nextDecision.row.target, nextDecision.origin)}>
                      {nextDecision.residualReview ? "Next residual review" : "Next decision"} · {nextDecision.row.path}
                    </Button>
                  )}
                  <span className="muted small">Save the decision when ready. Unsaved edits stay available during this session.</span>
                </div>
                <StepHelp topic="treatment" />
                <TreatmentPanel key={project.id} project={project} focusPathId={activeTreatment.pathId} />
              </section>
            ) : !selectedItem ? (
              <EmptyState icon={<IconCar size={24} />} title="Select a system boundary" hint="Choose a boundary from the list to continue the analysis." />
            ) : selectedAsset ? (
              <AssetEditor itemId={selectedItem.id} asset={selectedAsset} guidedRequest={editorRequest} onGuidedRequestHandled={consumeEditorRequest} assetRecordSelection={assetRecordSelection} onSelectRecord={setAssetRecordSelection} />
            ) : (
              <ItemEditor item={selectedItem} onSelectAsset={selectAsset} guidedRequest={editorRequest} onGuidedRequestHandled={consumeEditorRequest} />
            )}
          </div>
        )}
        </ReviewResponseWorkspace>
      </div>

      {/* right: assistant */}
      {app.assistantOpen && (
        <div className="tara-right">
          {/* A model response is untrusted, arbitrarily-shaped output rendered into the UI
              (see the `it === null` case in Assistant.tsx, which reproduces a real crash a
              bad response caused). This boundary keeps a failure here -- including one
              thrown before Assistant's own JSX exists, e.g. during a hook update from a
              streaming response -- from taking the rest of the workspace down with it. */}
          <ErrorBoundary fallbackLabel="Assistant">
            <Assistant ctx={ctx} />
          </ErrorBoundary>
        </div>
      )}

      <Modal open={showNewItem} title={project.items.length === 0 ? "Define system boundary" : "Add boundary"} onClose={() => setShowNewItem(false)}
        footer={<><Button variant="ghost" onClick={() => setShowNewItem(false)}>Cancel</Button><Button variant="primary" onClick={addItem} disabled={!itemName.trim()}>{project.items.length === 0 ? "Save boundary" : "Add boundary"}</Button></>}>
        <StepHelp topic="boundary" />
        <Field label="What vehicle, platform, or component are you assessing?" hint="This becomes the first item in the professional analysis model.">
          <TextInput autoFocus value={itemName} onChange={(e) => setItemName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && itemName.trim() && addItem()} />
        </Field>
        <Field label="What does it do, and what is inside this boundary?"><TextArea value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}
