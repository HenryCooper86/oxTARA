import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../lib/store";
import { CONTROL_STATUSES, CONTROL_STATUS_LABELS, createControlByTitle, deleteControl, mergeControls } from "../../lib/controls";
import { buildControlsRegister, controlsRegisterCsv, controlsRegisterXlsx, deleteControlConfirmText, filterControlsRegister, matchingControlTests, threatJumpHit, type ControlReviewPosition, type ControlsRow } from "../../lib/controls-register";
import { evidenceForControl } from "../../lib/control-evidence";
import { RegisterExportButtons } from "./RegisterExportButtons";
import type { SearchHit } from "../../lib/search";
import type { Control, ControlStatus, FeasibilityMethod, Project } from "../../lib/types";
import { Button, Modal, Pill, RecordRef, RiskPill, Select, TextInput } from "../ui";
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

export function ControlsRegister({ project, method, onOpen, focus }: {
  project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit, origin: ControlReviewPosition) => void;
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
  const [newTitle, setNewTitle] = useState<string | null>(null);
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

  const createControl = () => {
    const title = (newTitle ?? "").trim();
    if (!title) return;
    // A plain `let` captured and reassigned only inside the `mutateProject` callback stays
    // narrowed to its initial `null` for TS's flow analysis at every read after the call
    // (closures are invisible to the enclosing scope's control-flow graph) -- a boxed
    // property sidesteps that: `box.value`'s type comes from the box's own declaration,
    // not from tracking assignments across the closure boundary.
    const box: { value: Control | null } = { value: null };
    app.mutateProject((p) => { box.value = createControlByTitle(p, title); }, "New control");
    if (box.value) {
      setNewTitle(null);
      app.toast(`Added ${box.value.title}`, "success");
    }
  };
  const mergeInto = (row: ControlsRow, targetId: string) => {
    if (!targetId) return;
    let merged = false;
    app.mutateProject((p) => { merged = mergeControls(p, row.id, targetId); }, "Merge control");
    if (merged) app.toast(`Merged ${row.ref || row.title} into ${rows.find((r) => r.id === targetId)?.ref ?? "the selected control"}`, "success");
  };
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
    (link ?? searchRef.current)?.focus();
  }, [resume]);

  const evidenceModal = evidenceFor ? evidenceModalProps(evidenceFor) : null;

  return (
    <section className="controls-register" aria-label="Controls register">
      <div className="controls-register-actions">
        {newTitle === null ? (
          <Button variant="subtle" size="sm" icon={<IconPlus size={15} />} onClick={() => setNewTitle("")}>New control</Button>
        ) : (
          <div className="row">
            <input className="input" autoFocus aria-label="New control title" value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") createControl(); if (e.key === "Escape") setNewTitle(null); }}
              placeholder="Control title…" />
            <Button size="sm" onClick={createControl}>Add</Button>
          </div>
        )}
        <RegisterExportButtons register="Controls" projectName={project.name} hasRows={visible.length > 0}
          csv={() => controlsRegisterCsv(visible)} xlsx={() => controlsRegisterXlsx(visible)} />
      </div>
      <div className="register-summary" aria-label="Controls overview">
        {CONTROL_STATUSES.map((s) => <div key={s}><b>{counts[s]}</b><span>{CONTROL_STATUS_LABELS[s]}</span></div>)}
      </div>
      <div className="register-toolbar">
        <div className="register-search"><IconSearch size={16} /><input ref={searchRef} type="search" className="input" aria-label="Search controls register" placeholder="Control, owner, threat, evidence ID or tested build…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <Select aria-label="Filter control status" value={status} onChange={(event) => setStatus(event.target.value as ControlStatus | "all")} options={[{ value: "all", label: "All statuses" }, ...CONTROL_STATUSES.map((s) => ({ value: s, label: CONTROL_STATUS_LABELS[s] }))]} />
      </div>
      <div className="register-result-note"><span role="status">{visible.length} of {rows.length} rows{editingOutsideFilter && " · Editing owner outside filter"}</span><span>Ordered by status, then risk highest first</span></div>
      <div className="table-wrap register-table-wrap" tabIndex={0} role="region" aria-label="Controls register results">
        <table className="table register-table controls-table">
          <caption className="sr-only">Controls and their implementation status across {project.name}</caption>
          <thead><tr><th scope="col">Control</th><th scope="col">Threats</th><th scope="col">Highest risk</th><th scope="col">Status</th><th scope="col">Owner</th><th scope="col">Evidence</th><th scope="col">Actions</th></tr></thead>
          <tbody>
            {displayed.map((row) => (
              <tr key={row.id} id={`control-row-${row.id}`} className={row.id === highlightId ? "is-selected" : undefined} aria-current={row.id === highlightId ? "true" : undefined} tabIndex={row.id === highlightId ? -1 : undefined}>
                <td><b><RecordRef value={row.ref} /> {row.title}</b>{row.linkedPaths > 0 && <small>{row.linkedPaths} linked attack path{row.linkedPaths === 1 ? "" : "s"}</small>}</td>
                <td>
                  {row.threats.length ? (
                    <div className="row row-wrap gap-8">
                      {row.threats.map((t) => (
                        <button key={t.id} className="table-row-action" data-threat-id={t.id}
                          onClick={() => onOpen(threatJumpHit(t), { action: "controlThreat", projectId: project.id, controlId: row.id, threatId: t.id, query, status })} aria-label={`Open ${t.ref} ${t.title}`}>
                          <RecordRef value={t.ref} />
                        </button>
                      ))}
                    </div>
                  ) : <Pill tone="warn">Unlinked</Pill>}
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
                  <Select aria-label={`Merge ${row.ref} ${row.title} into`} value="" onChange={(e) => mergeInto(row, e.target.value)}
                    options={[{ value: "", label: "Merge into…" }, ...rows.filter((r) => r.id !== row.id).map((r) => ({ value: r.id, label: `${r.ref} ${r.title}` }))]} />
                  <Button variant="ghost" size="sm" ariaLabel={`Record evidence for ${row.ref} ${row.title}`} onClick={() => setEvidenceFor(row)}>Record evidence…</Button>
                  <Button variant="ghost" size="sm" ariaLabel={`Save control ${row.ref} ${row.title} to the device control library`} onClick={() => {
                    const updated = app.saveControlToLibrary({ title: row.title, description: row.description }, project.name);
                    app.toast(updated ? `"${row.title}" updated in the control library` : `"${row.title}" saved to the control library`, "success");
                  }}>Save to library</Button>
                  <Button variant="ghost" size="sm" ariaLabel={`Delete control ${row.ref} ${row.title}`} onClick={() => remove(row)}>Delete</Button>
                </td>
              </tr>
            ))}
            {!displayed.length && <tr className="table-empty-row"><td colSpan={7}><b>{rows.length ? "No matching controls" : "No controls recorded yet"}</b><p>{rows.length ? "Try another search or status." : "Add controls to a threat scenario to build your controls register."}</p>{rows.length > 0 && <Button variant="subtle" size="sm" onClick={() => { setQuery(""); setStatus("all"); }}>Clear filters</Button>}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="register-footnote">One row per control. Status and owner track implementation and are editable here; threat risk is read-only and comes from the assessed attack paths.</p>
      <Modal open={evidenceModal !== null} title={evidenceModal?.title ?? ""} onClose={() => setEvidenceFor(null)}>
        {evidenceModal && <TestEvidenceForm key={project.id} project={project} initialControlIds={evidenceModal.initialControlIds} lockedControlIds={evidenceModal.lockedControlIds} onSealed={() => setEvidenceFor(null)} />}
      </Modal>
    </section>
  );
}
