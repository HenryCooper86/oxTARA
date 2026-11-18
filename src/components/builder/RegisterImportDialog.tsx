import React, { useMemo, useState } from "react";
import { useApp } from "../../lib/store";
import { applyRegisterImport, hasRegisterHeader, parseRegisterGrid, planRegisterImport, type ImportRecordKind, type ImportSelections, type RegisterImportPlan } from "../../lib/register-import";
import type { WorkbookSheet } from "../../lib/xlsx-reader";
import type { Project } from "../../lib/types";
import { Button, Field, Select } from "../ui";
import { Modal } from "../ui/modal";
import { IconWarning } from "../icons";

const PREVIEW_ROWS = 25;
const recordLabels: Record<ImportRecordKind, string> = { item: "item", asset: "asset", threat: "threat", path: "attack path" };

/** The outcome column's per-row sentence — the preview's whole point: no surprises on apply. */
function outcomeOf(plan: RegisterImportPlan["rows"][number]): string {
  if (plan.alreadyInFile) return "Already included by an earlier row";
  if (plan.matchedKind) return `Matches ${plan.matchedRef ?? "existing record"} — nothing imported`;
  if (plan.choices.some(choice => !choice.selectedId)) return "Skipped until a match is chosen";
  return plan.creates.length ? `Creates ${plan.creates.map((level) => recordLabels[level]).join(", ")}` : "No change";
}

/**
 * The preview-and-apply step of register import (RiskRegister.tsx picks the file and parses
 * it to a grid; this dialog owns every judgement the import makes visible). Import is one
 * undo-able mutation; risk and treatment columns were already refused at parse time, and the
 * plan shown here is exactly what `applyRegisterImport` performs.
 */
export function RegisterImportDialog({ fileName, sheets, project, onClose, onImported }: {
  fileName: string;
  sheets: WorkbookSheet[];
  project: Project;
  onClose: () => void;
  onImported: (recordIds: string[]) => void;
}) {
  const app = useApp();
  const [sheetName, setSheetName] = useState(() => {
    if (sheets.length === 1) return sheets[0].name;
    const candidates = sheets.filter((sheet) => hasRegisterHeader(sheet.grid));
    return candidates.length === 1 ? candidates[0].name : "";
  });
  const [useGenericRationale, setUseGenericRationale] = useState(false);
  const [selections, setSelections] = useState<ImportSelections>({});
  const grid = sheets.find((sheet) => sheet.name === sheetName)?.grid;
  const parsed = useMemo(() => {
    if (!grid) return null;
    try {
      return { ok: true as const, value: parseRegisterGrid(grid, { useGenericRationale }) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  }, [grid, useGenericRationale]);
  const plan = useMemo(() => (parsed?.ok ? planRegisterImport(project, parsed.value.rows, selections) : null), [parsed, project, selections]);

  const repeated = plan?.rows.filter((row) => row.alreadyInFile).length ?? 0;
  const newRows = plan?.rows.filter((row) => row.creates.length).length ?? 0;
  const unresolved = plan?.rows.filter(row => row.choices.some(choice => !choice.selectedId)).length ?? 0;
  const chooseMatch = (rowIndex: number, kind: ImportRecordKind, id: string) => {
    setSelections(previous => {
      const parents = { ...previous[rowIndex] };
      const levels: ImportRecordKind[] = ["item", "asset", "threat", "path"];
      for (const child of levels.slice(levels.indexOf(kind) + 1)) delete parents[child];
      return { ...previous, [rowIndex]: { ...parents, [kind]: id } };
    });
  };
  const apply = () => {
    if (!parsed?.ok || !newRows) return;
    const rows = parsed.value.rows;
    let createdRowIds: string[] = [];
    app.updateProject((current) => {
      if (current !== project) return current;
      const next = structuredClone(current);
      createdRowIds = applyRegisterImport(next, rows, selections).createdRowIds;
      return createdRowIds.length ? next : current;
    }, "Import register rows", project.id);
    const added = createdRowIds.length;
    if (!added) {
      app.toast("The analysis changed. Check the current preview before importing.", "info");
      return;
    }
    app.toast(`Imported ${added} new row${added === 1 ? "" : "s"}`, "success");
    onImported(createdRowIds);
    onClose();
  };

  return (
    <Modal open title="Import register rows" onClose={onClose} width={720} footer={
      newRows > 0 ? (
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={apply}>Import {newRows} new row{newRows === 1 ? "" : "s"}</Button>
        </>
      ) : <Button variant="subtle" onClick={onClose}>Close</Button>
    }>
      {sheets.length > 1 && <Field label="Worksheet">
        <Select value={sheetName} onChange={(event) => { setSheetName(event.target.value); setUseGenericRationale(false); setSelections({}); }}
          options={[{ value: "", label: "Choose a worksheet…" }, ...sheets.map(({ name }) => ({ value: name, label: name }))]} />
      </Field>}
      {!parsed || !grid ? <p>Choose the worksheet from <b>{fileName}</b> that you want to preview.</p> : !parsed.ok ? (
        <p className="register-import-error" role="alert"><IconWarning size={16} /> {parsed.error}</p>
      ) : !plan ? null : (
        <div className="register-import">
          <p className="register-import-summary">
            <b>{fileName}</b> — {parsed.value.rows.length} row{parsed.value.rows.length === 1 ? "" : "s"} ·{" "}
            {plan.rows.length - newRows - repeated - unresolved} matched ·{" "}
            {repeated > 0 && <>{repeated} repeated ·{" "}</>}
            {plan.createCounts.item} item{plan.createCounts.item === 1 ? "" : "s"}, {plan.createCounts.asset} asset{plan.createCounts.asset === 1 ? "" : "s"},{" "}
            {plan.createCounts.threat} threat{plan.createCounts.threat === 1 ? "" : "s"}, {plan.createCounts.path} attack path{plan.createCounts.path === 1 ? "" : "s"} to create.
          </p>
          {unresolved > 0 && <p role="status">{unresolved} {unresolved === 1 ? "row has" : "rows have"} multiple matches. Choose a destination in the preview to include the row.</p>}
          {!unresolved && !newRows && <p role="status">No new records to import.</p>}
          {(parsed.value.warnings.length > 0 || plan.warnings.length > 0 || parsed.value.skipped.length > 0) && (
            <ul className="register-import-warnings">
              {[...parsed.value.warnings, ...plan.warnings].map((warning) => <li key={warning}><IconWarning size={14} /> {warning}</li>)}
              {parsed.value.skipped.length > 0 && <li><IconWarning size={14} /> {parsed.value.skipped.length} row{parsed.value.skipped.length === 1 ? "" : "s"} skipped (no threat column value).</li>}
            </ul>
          )}
          <p className="register-import-note">
            This import adds new records. Rate the five feasibility factors in Analysis to assess a new path. To adopt decisions from a returned project package, use Review response → Load review response.
          </p>
          {parsed.value.rationaleColumn?.generic && plan.createCounts.path > 0 && (
            <label className="register-check">
              <input type="checkbox" checked={useGenericRationale} onChange={(event) => setUseGenericRationale(event.target.checked)} />
              Use “{parsed.value.rationaleColumn.name}” as feasibility rationale for new paths
            </label>
          )}
          {parsed.value.unusedColumns.length > 0 && (
            <details className="register-import-columns">
              <summary>Unused column headers ({parsed.value.unusedColumns.length})</summary>
              <ul>{parsed.value.unusedColumns.map((column) => <li key={column}>{column}</li>)}</ul>
            </details>
          )}
          <ImportPreview onChoose={chooseMatch} key={sheetName} plan={plan} grid={grid} rationaleColumn={parsed.value.rationaleColumn} />
        </div>
      )}
    </Modal>
  );
}

function ImportPreview({ plan, grid, rationaleColumn, onChoose }: {
  onChoose: (rowIndex: number, kind: ImportRecordKind, id: string) => void;
  plan: RegisterImportPlan;
  grid: WorkbookSheet["grid"];
  rationaleColumn: ReturnType<typeof parseRegisterGrid>["rationaleColumn"];
}) {
  const [selectedPage, setPage] = useState(0);
  const pages = Math.ceil(plan.rows.length / PREVIEW_ROWS);
  const page = Math.min(selectedPage, Math.max(0, pages - 1));
  return (
    <div className="table-wrap register-import-table" tabIndex={0} role="region" aria-label="Import preview">
      <table className="table">
        <thead>
          <tr><th>Item</th><th>Asset</th><th>Threat</th><th>Attack path</th>{rationaleColumn && <th>{rationaleColumn.name} from file</th>}<th>Outcome</th></tr>
        </thead>
        <tbody>
          {plan.rows.slice(page * PREVIEW_ROWS, (page + 1) * PREVIEW_ROWS).map((row) => (
            <tr key={row.row.index}>
              <td>{row.row.item}</td>
              <td>{row.row.asset}</td>
              <td>{row.row.threat}</td>
              <td>{row.row.path ?? "—"}</td>
              {rationaleColumn && <td>{String(grid[row.row.index + 1][rationaleColumn.index] ?? "").trim() || "—"}</td>}
              <td>{row.choices.map(choice => <label className="register-import-match" key={choice.kind}>
                {recordLabels[choice.kind]} match
                {choice.options.length === 0 ? <Button variant="subtle" size="sm"
                  onClick={() => onChoose(row.row.index, choice.kind, "")}>Use worksheet name</Button> : <Select value={choice.selectedId} aria-label={`Choose ${recordLabels[choice.kind]} for data row ${row.row.index + 1}`}
                  options={[{ value: "", label: "Choose a match…" }, ...choice.options]}
                  onChange={event => onChoose(row.row.index, choice.kind, event.target.value)} />}
              </label>)}{outcomeOf(row)}{row.projectLocation && <small className="register-import-location">Project location · {row.projectLocation}</small>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pages > 1 && <div className="row gap-8">
        <Button variant="subtle" size="sm" onClick={() => setPage(page - 1)} disabled={!page}>Previous</Button>
        <span role="status">Page {page + 1} of {pages}</span>
        <Button variant="subtle" size="sm" onClick={() => setPage(page + 1)} disabled={page + 1 >= pages}>Next</Button>
      </div>}
    </div>
  );
}
