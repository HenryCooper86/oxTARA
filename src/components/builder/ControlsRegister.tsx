import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../lib/store";
import { CONTROL_STATUSES, CONTROL_STATUS_LABELS, createControlByTitle, deleteControl, findControlByTitle, mergeControls, mergedStatus } from "../../lib/controls";
import { buildControlsRegister, controlLinkScope, controlsRegisterCsv, controlsRegisterXlsx, deleteControlConfirmText, filterControlsRegister, matchingControlTests, threatJumpHit, type ControlReviewPosition, type ControlsRow } from "../../lib/controls-register";
import { recordRef } from "../../lib/record-refs";
import { evidenceForControl } from "../../lib/control-evidence";
import { LinkControlDialog } from "./LinkControlDialog";
import { RegisterExportButtons } from "./RegisterExportButtons";
import { controlSearchHit, type SearchHit } from "../../lib/search";
import type { Control, ControlStatus, FeasibilityMethod, Project } from "../../lib/types";
import { Button, Field, Modal, Pill, RecordRef, RiskPill, Select, TextInput } from "../ui";
import { IconPlus, IconSearch } from "../icons";
import { ControlEvidenceButton } from "../assurance/TestEvidenceList";
import { TestEvidenceForm } from "../assurance/TestEvidenceForm";

/** The `TestEvidenceForm` props the "Record evidence…" modal opens with, for one row --
 *  pulled out pure because a static render can't seed `evidenceFor` (it's local state set
 *  by a click) to exercise the modal's own title/lock wiring, so this is the seam that
 *  actually pins it. */
export function evidenceModalProps(row: ControlsRow): { title: string; initialControlIds: string[]; lockedControlIds: string[] } {
  return { title: `Record evidence for ${row.ref} ${row.title}`, initialControlIds: [row.id], lockedControlIds: [row.id] };
}

function NewControlDialog({ project, onClose, onOpen }: {
  project: Project; onClose: () => void; onOpen: (control: Control) => void;
}) {
  const app = useApp();
  const [title, setTitle] = useState("");
  const existing = findControlByTitle(project, title);
  const submit = () => {
    if (existing) { onOpen(existing); return; }
    if (!title.trim()) return;
    let created: Control | undefined;
    app.mutateProject(p => { created = createControlByTitle(p, title) ?? undefined; }, "New control");
    if (created) {
      app.toast(`Added ${created.title}`, "success");
      onOpen(created);
    }
  };
  return <Modal open title="New control" onClose={onClose} footer={<>
    <Button variant="ghost" onClick={onClose}>Cancel</Button>
    <Button disabled={!title.trim()} onClick={submit}>{existing ? "Open existing control" : "Add control"}</Button>
  </>}>
    <Field label="New control title"><TextInput autoFocus value={title} onChange={event => setTitle(event.target.value)}
      onKeyDown={event => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
      }} /></Field>
    <p role="status">{existing ? `${[recordRef(project, existing.id), existing.title].filter(Boolean).join(" ")} already exists in this analysis.` : ""}</p>
  </Modal>;
}

function MergeControlDialog({ source, rows, onClose, onMerge }: {
  source: ControlsRow; rows: ControlsRow[]; onClose: () => void; onMerge: (target: ControlsRow) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const candidates = filterControlsRegister(rows, query, "all").filter(row => row.id !== source.id);
  const target = candidates.find(row => row.id === selectedId);
  return <Modal open title={`Merge ${source.ref} ${source.title}`} onClose={onClose} footer={<>
    <Button variant="ghost" onClick={onClose}>Cancel</Button>
    <Button disabled={!target} onClick={() => { if (target) onMerge(target); }}>Merge controls</Button>
  </>}>
    <Field label="Find a control"><TextInput autoFocus type="search" placeholder="Reference, title, or owner…"
      value={query} onChange={event => { setQuery(event.target.value); setSelectedId(""); }} /></Field>
    <Field label="Control to keep"><Select value={target?.id ?? ""} onChange={event => setSelectedId(event.target.value)}
      options={[{ value: "", label: candidates.length ? "Choose a control…" : "No matching controls" },
        ...candidates.map(row => ({ value: row.id, label: `${row.ref} ${row.title}` }))]} /></Field>
    {target && <p role="status">{target.ref} {target.title} will keep the links and test evidence from both controls.
      {" "}Its status after merging will be {CONTROL_STATUS_LABELS[mergedStatus([target.status, source.status])]}.</p>}
  </Modal>;
}

export function ControlsRegister({ project, method, onOpen, focus }: {
  project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit, origin?: ControlReviewPosition) => void;
  focus?: { id?: string; origin?: ControlReviewPosition };
}) {
  const app = useApp();
  const highlightId = focus?.id;
  const resume = focus?.origin?.projectId === project.id ? focus.origin : undefined;
  const handledFocus = useRef<typeof focus>(undefined);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(resume?.query ?? "");
  const [editingOwner, setEditingOwner] = useState<string | null>(null);
  const [status, setStatus] = useState<ControlStatus | "all">(resume?.status ?? "all");
  const [addingControl, setAddingControl] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);
  const [linkControlId, setLinkControlId] = useState<string | null>(null);
  const focusAfterEdit = useRef<{ controlId: string; threatId?: string } | null>(null);
  const [evidenceFor, setEvidenceFor] = useState<ControlsRow | null>(null);
  const rows = useMemo(() => buildControlsRegister(project, method), [project, method]);
  const visible = useMemo(() => filterControlsRegister(rows, query, status), [rows, query, status]);
  // Keep the active input mounted while its new owner stops matching the search.
  // Exports and totals continue to use the actual matches.
  const editingOutsideFilter = !!editingOwner && !visible.some(row => row.id === editingOwner);
  const displayed = useMemo(() => {
    if (!editingOutsideFilter) return visible;
    const matchingIds = new Set(visible.map(row => row.id));
    return rows.filter(row => row.id === editingOwner || matchingIds.has(row.id));
  }, [editingOutsideFilter, editingOwner, rows, visible]);
  const counts = rows.reduce((result, row) => { result[row.status]++; return result; },
    { proposed: 0, planned: 0, implemented: 0, verified: 0, rejected: 0 } as Record<ControlStatus, number>);

  // Status/owner are bookkeeping, not risk evidence -- edited in place here rather than
  // routing through the asset editor. Controls are project-wide records, so this reaches
  // straight into `p.controls` -- there is no per-threat list to search first.
  const editControl = (id: string, mutate: (control: Control) => void, label: string) =>
    app.mutateProject((p) => { const control = p.controls?.find((c) => c.id === id); if (control) mutate(control); }, label);

  const linkingControl = linkControlId ? rows.find(row => row.id === linkControlId) : undefined;
  const mergeSource = mergeSourceId ? rows.find(row => row.id === mergeSourceId) : undefined;
  const mergeInto = (target: ControlsRow) => {
    if (!mergeSource) return;
    let merged = false;
    app.mutateProject(p => { merged = mergeControls(p, mergeSource.id, target.id); }, "Merge control");
    if (merged) {
      focusAfterEdit.current = { controlId: target.id };
      app.toast(`Merged ${mergeSource.ref || mergeSource.title} into ${target.ref || target.title}`, "success");
    }
    setMergeSourceId(null);
  };
  useEffect(() => {
    const target = focusAfterEdit.current;
    if (!target) return;
    const row = document.getElementById(`control-row-${target.controlId}`);
    const link = target.threatId && Array.from(row?.querySelectorAll<HTMLButtonElement>("button[data-threat-id]") ?? [])
      .find(button => button.dataset.threatId === target.threatId);
    (link || row || searchRef.current)?.focus();
    focusAfterEdit.current = null;
  }, [rows, mergeSourceId, linkControlId]);
  const remove = (row: ControlsRow) => {
    const sealed = evidenceForControl(project, row.id).length;
    const confirmText = deleteControlConfirmText(row, sealed);
    if (confirmText && !window.confirm(confirmText)) return;
    app.mutateProject((p) => { deleteControl(p, row.id); }, "Delete control");
  };

  // A new project-search selection can arrive while this register is already filtered.
  // Clear only filters hiding the requested row, then focus it once it is mounted.
  useEffect(() => {
    if (!highlightId || handledFocus.current === focus) return;
    const target = rows.find(row => row.id === highlightId);
    if (!target) return;
    if (status !== "all" && target.status !== status) setStatus("all");
    if (!filterControlsRegister([target], query, "all").length) setQuery("");
    const row = document.getElementById(`control-row-${highlightId}`);
    if (row) {
      handledFocus.current = focus;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center" });
    }
  }, [focus, highlightId, query, rows, status]);

  useEffect(() => {
    if (!resume) return;
    const row = document.getElementById(`control-row-${resume.controlId}`);
    const link = Array.from(row?.querySelectorAll<HTMLButtonElement>("button[data-threat-id]") ?? [])
      .find(button => button.dataset.threatId === resume.threatId);
    (link ?? row ?? searchRef.current)?.focus();
  }, [resume]);

  const evidenceModal = evidenceFor ? evidenceModalProps(evidenceFor) : null;

  return (
    <section className="controls-register" aria-label="Controls register">
      <div className="controls-register-actions">
        <Button variant="subtle" size="sm" icon={<IconPlus size={15} />} onClick={() => setAddingControl(true)}>New control</Button>
        <RegisterExportButtons name="Controls register" projectName={project.name} hasRows={visible.length > 0}
          csv={() => controlsRegisterCsv(visible)} xlsx={() => controlsRegisterXlsx(visible)} />
      </div>
      <div className="register-summary" aria-label="Controls overview">
        {CONTROL_STATUSES.map((s) => <div key={s}><b>{counts[s]}</b><span>{CONTROL_STATUS_LABELS[s]}</span></div>)}
      </div>
      <div className="register-toolbar">
        <div className="register-search"><IconSearch size={16} /><input ref={searchRef} autoFocus={!!focus && !focus.id && !focus.origin} type="search" className="input" aria-label="Search controls register" placeholder="Control, owner, threat, path reference, evidence ID or tested build…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <Select aria-label="Filter control status" value={status} onChange={(event) => setStatus(event.target.value as ControlStatus | "all")} options={[{ value: "all", label: "All statuses" }, ...CONTROL_STATUSES.map((s) => ({ value: s, label: CONTROL_STATUS_LABELS[s] }))]} />
      </div>
      <div className="register-result-note"><span role="status">{visible.length} of {rows.length} rows{editingOutsideFilter && " · Editing owner outside filter"}</span><span>Ordered by status, then risk highest first</span></div>
      <div className="table-wrap register-table-wrap" tabIndex={0} role="region" aria-label="Controls register results">
        <table className="table register-table controls-table">
          <caption className="sr-only">Controls and their implementation status across {project.name}</caption>
          <thead><tr><th scope="col">Control</th><th scope="col">Threats</th><th scope="col">Highest threat risk</th><th scope="col">Status</th><th scope="col">Owner</th><th scope="col">Evidence</th><th scope="col">Actions</th></tr></thead>
          <tbody>
            {displayed.map((row) => (
              <tr key={row.id} id={`control-row-${row.id}`} className={row.id === highlightId ? "is-selected" : undefined} aria-current={row.id === highlightId ? "true" : undefined} tabIndex={-1}>
                <td><b><RecordRef value={row.ref} /> {row.title}</b>{row.linkedPaths > 0 && <small>{row.linkedPaths} linked attack path{row.linkedPaths === 1 ? "" : "s"}</small>}</td>
                <td>
                  {row.threats.length ? (
                    <div className="row row-wrap gap-8">
                      {row.threats.map((t) => (
                        <div key={t.id}><button className="table-row-action" data-threat-id={t.id}
                          onClick={() => onOpen(threatJumpHit(t), { action: "controlThreat", projectId: project.id, controlId: row.id, threatId: t.id, query, status })} aria-label={`Open ${t.ref} ${t.title}`}>
                          {t.ref ? <RecordRef value={t.ref} /> : t.title}
                        </button><small>{controlLinkScope(t)}</small></div>
                      ))}
                    </div>
                  ) : <Pill tone="warn">Unlinked</Pill>}
                  <Button variant="ghost" size="sm" ariaLabel={`Link threat to ${row.ref} ${row.title}`}
                    onClick={() => setLinkControlId(row.id)}>Link threat…</Button>
                </td>
                <td>{row.maxRisk === null ? <Pill tone="warn">Unassessed</Pill> : <RiskPill value={row.maxRisk} />}</td>
                <td><Select className="mitigation-status" aria-label={`Status of ${row.title}`} value={row.status}
                  onChange={(event) => editControl(row.id, (c) => { c.status = event.target.value as ControlStatus; }, "Update control status")}
                  options={CONTROL_STATUSES.map((s) => ({ value: s, label: CONTROL_STATUS_LABELS[s] }))} /></td>
                <td><TextInput className="mitigation-owner" aria-label={`Owner of ${row.title}`} placeholder="Owner" value={row.owner}
                  onFocus={() => setEditingOwner(row.id)}
                  onBlur={(event) => {
                    setEditingOwner(null);
                    if (editingOutsideFilter && event.currentTarget.closest("tr")?.contains(event.relatedTarget)) searchRef.current?.focus();
                  }}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) searchRef.current?.focus(); }}
                  onChange={(event) => editControl(row.id, (c) => { c.owner = event.target.value; }, "Update control owner")} /></td>
                <td><ControlEvidenceButton project={project} controlId={row.id} title={row.title} summary={row.evidence} matches={matchingControlTests(row, query)} />
                  {!row.evidence.invalid && row.evidence.latest?.testedBuild?.trim() && <small>Latest tested build · {row.evidence.latest.testedBuild}</small>}
                </td>
                <td className="row gap-8">
                  <Button variant="ghost" size="sm" ariaLabel={`Merge ${row.ref} ${row.title} into another control`}
                    disabled={rows.length < 2} onClick={() => setMergeSourceId(row.id)}>Merge into…</Button>
                  <Button variant="ghost" size="sm" ariaLabel={`Record evidence for ${row.ref} ${row.title}`} onClick={() => setEvidenceFor(row)}>Record evidence…</Button>
                  <Button variant="ghost" size="sm" ariaLabel={`Save control ${row.ref} ${row.title} to the device control library`} onClick={() => {
                    const updated = app.saveControlToLibrary({ title: row.title, description: row.description }, project.name);
                    app.toast(updated ? `"${row.title}" updated in the control library` : `"${row.title}" saved to the control library`, "success");
                  }}>Save to library</Button>
                  <Button variant="ghost" size="sm" ariaLabel={`Delete control ${row.ref} ${row.title}`} onClick={() => remove(row)}>Delete</Button>
                </td>
              </tr>
            ))}
            {!displayed.length && <tr className="table-empty-row"><td colSpan={7}><b>{rows.length ? "No matching controls" : "No controls recorded yet"}</b><p>{rows.length ? "Try another search or status." : "Choose New control to record a proposed control. You can link it to a threat scenario later."}</p>{rows.length > 0 && <Button variant="subtle" size="sm" onClick={() => { setQuery(""); setStatus("all"); }}>Clear filters</Button>}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="register-footnote">One row per control. Status and owner track implementation and are editable here; threat risk is read-only and comes from the assessed attack paths.</p>
      {addingControl && <NewControlDialog project={project} onClose={() => setAddingControl(false)}
        onOpen={control => { setAddingControl(false); onOpen(controlSearchHit(project, control)); }} />}
      {linkingControl && <LinkControlDialog project={project} control={linkingControl} onClose={() => setLinkControlId(null)}
        onLinked={threatId => { focusAfterEdit.current = { controlId: linkingControl.id, threatId }; setLinkControlId(null); }} />}
      {mergeSource && <MergeControlDialog key={mergeSource.id} source={mergeSource} rows={rows}
        onMerge={mergeInto} onClose={() => setMergeSourceId(null)} />}
      <Modal open={evidenceModal !== null} title={evidenceModal?.title ?? ""} onClose={() => setEvidenceFor(null)}>
        {evidenceModal && <TestEvidenceForm key={project.id} project={project} initialControlIds={evidenceModal.initialControlIds} lockedControlIds={evidenceModal.lockedControlIds} onSealed={() => setEvidenceFor(null)} />}
      </Modal>
    </section>
  );
}
