import { useMemo, useRef, useState } from "react";
import { useApp } from "../../lib/store";
import { buildControlsRegister, controlsRegisterCsv, filterControlsRegister, type ControlsRow } from "../../lib/controls-register";
import { MITIGATION_STATUSES, MITIGATION_STATUS_LABELS } from "../../lib/mitigations";
import { slugify } from "../../lib/download";
import { saveTextFile } from "../../lib/file-exchange";
import type { SearchHit } from "../../lib/search";
import type { FeasibilityMethod, MitigationStatus, Project } from "../../lib/types";
import { Button, Pill, RecordRef, RiskPill, Select, TextInput } from "../ui";
import { IconDownload, IconSearch } from "../icons";

export function ControlsRegister({ project, method, onOpen }: { project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit) => void }) {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<MitigationStatus | "all">("all");
  const [exporting, setExporting] = useState(false);
  const exportInFlight = useRef(false);
  const rows = useMemo(() => buildControlsRegister(project, method), [project, method]);
  const visible = useMemo(() => filterControlsRegister(rows, query, status), [rows, query, status]);
  const counts = rows.reduce((result, row) => { result[row.status]++; return result; },
    { proposed: 0, planned: 0, implemented: 0, verified: 0, rejected: 0 } as Record<MitigationStatus, number>);

  // Status/owner are bookkeeping, not risk evidence — edited in place here rather than
  // routing through the asset editor. `row.threatId` narrows the walk to one threat per
  // asset (not every threat in the project) before matching the mitigation by id.
  const editMitigation = (row: ControlsRow, mutate: (m: { status: MitigationStatus; owner?: string }) => void, label: string) => {
    app.mutateProject((p) => {
      for (const item of p.items) for (const asset of item.assets) {
        const threat = asset.threatScenarios.find((t) => t.id === row.threatId);
        const mitigation = threat?.mitigations.find((m) => m.id === row.id);
        if (mitigation) { mutate(mitigation); return; }
      }
    }, label);
  };

  const exportCsv = async () => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    const filename = `${slugify(project.name)}-controls-register.csv`;
    // Snapshot exactly the displayed rows before opening the asynchronous native dialog.
    const content = "\uFEFF" + controlsRegisterCsv(visible);
    try {
      const written = await saveTextFile(filename, content, "csv", "CSV");
      if (written) app.toast("Controls register exported", "success");
    } catch (error) {
      app.toast(`Export failed: ${String(error)}`, "error");
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  return (
    <section className="controls-register" aria-label="Controls register">
      <div className="controls-register-actions">
        <Button variant="subtle" size="sm" icon={<IconDownload size={15} />} disabled={!visible.length || exporting} onClick={() => void exportCsv()}>{exporting ? "Exporting…" : "Export visible CSV"}</Button>
      </div>
      <div className="register-summary" aria-label="Controls overview">
        {MITIGATION_STATUSES.map((s) => <div key={s}><b>{counts[s]}</b><span>{MITIGATION_STATUS_LABELS[s]}</span></div>)}
      </div>
      <div className="register-toolbar">
        <div className="register-search"><IconSearch size={16} /><input type="search" className="input" aria-label="Search controls register" placeholder="Find a control, owner, threat, or reference…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <Select aria-label="Filter mitigation status" value={status} onChange={(event) => setStatus(event.target.value as MitigationStatus | "all")} options={[{ value: "all", label: "All statuses" }, ...MITIGATION_STATUSES.map((s) => ({ value: s, label: MITIGATION_STATUS_LABELS[s] }))]} />
      </div>
      <div className="register-result-note"><span role="status">{visible.length} of {rows.length} rows</span><span>Ordered by status, then risk highest first</span></div>
      <div className="table-wrap register-table-wrap" tabIndex={0} role="region" aria-label="Controls register results">
        <table className="table register-table controls-table">
          <caption className="sr-only">Mitigations and their implementation status across {project.name}</caption>
          <thead><tr><th scope="col">Mitigation</th><th scope="col">Threat</th><th scope="col">Threat risk</th><th scope="col">Status</th><th scope="col">Owner</th></tr></thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td><button className="table-row-action register-record" onClick={() => onOpen(row.target)} aria-label={`Open ${row.ref ? row.ref + " " : ""}${row.title}`}><b><RecordRef value={row.ref} /> {row.title}</b><span>{row.assetName} · {row.itemName}</span></button>{row.linkedPaths > 0 && <small>{row.linkedPaths} linked attack path{row.linkedPaths === 1 ? "" : "s"}</small>}</td>
                <td><RecordRef value={row.threatRef} /> {row.threatTitle}</td>
                <td>{row.risk === null ? <Pill tone="warn">Unassessed</Pill> : <RiskPill value={row.risk} />}</td>
                <td><Select className="mitigation-status" aria-label={`Status of ${row.title}`} value={row.status}
                  onChange={(event) => editMitigation(row, (m) => { m.status = event.target.value as MitigationStatus; }, "Update mitigation status")}
                  options={MITIGATION_STATUSES.map((s) => ({ value: s, label: MITIGATION_STATUS_LABELS[s] }))} /></td>
                <td><TextInput className="mitigation-owner" aria-label={`Owner of ${row.title}`} placeholder="Owner" value={row.owner}
                  onChange={(event) => editMitigation(row, (m) => { m.owner = event.target.value; }, "Update mitigation owner")} /></td>
              </tr>
            ))}
            {!visible.length && <tr className="table-empty-row"><td colSpan={5}><b>{rows.length ? "No matching controls" : "No mitigations recorded yet"}</b><p>{rows.length ? "Try another search or status." : "Add mitigations to a threat scenario to build your controls register."}</p>{rows.length > 0 && <Button variant="subtle" size="sm" onClick={() => { setQuery(""); setStatus("all"); }}>Clear filters</Button>}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="register-footnote">One row per mitigation. Status and owner track implementation and are editable here; threat risk is read-only and comes from the assessed attack paths.</p>
    </section>
  );
}
