import React, { useMemo, useState } from "react";
import { useApp } from "../../lib/store-context";
import { applyRegisterImport, comparisonWorksheet, hasRegisterHeader, worksheetHeadings, parseRegisterGrid, planRegisterImport, type ImportRecordKind, type ImportSelections, type RegisterImportPlan, type RegisterImportFile } from "../../lib/register-import";
import { parseCsv, type ColumnSeparator } from "../../lib/csv";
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
 * The preview-and-apply step of register import (RiskRegister.tsx opens the source file;
 * this dialog previews the selected worksheet or text separator). Import is one
 * undo-able mutation; risk and treatment columns were already refused at parse time, and the
 * plan shown here is exactly what `applyRegisterImport` performs.
 */
export function RegisterImportDialog({ file, project, onClose, onImported, onOpenComparison }: {
  file: RegisterImportFile;
  project: Project;
  onClose: () => void;
  onImported: (recordIds: string[]) => void;
  onOpenComparison: (checkpointId: string) => void;
}) {
  const app = useApp();
  const fileName = file.name;
  const sheets = "sheets" in file ? file.sheets : [];
  const [separator, setSeparator] = useState<ColumnSeparator>("separator" in file ? file.separator : ",");
  const [sheetName, setSheetName] = useState(() => {
    if (sheets.length === 1) return sheets[0].name;
    const candidates = sheets.filter((sheet) => hasRegisterHeader(sheet.grid));
    return candidates.length === 1 ? candidates[0].name : "";
  });
  const [useGenericRationale, setUseGenericRationale] = useState(false);
  const [selections, setSelections] = useState<ImportSelections>({});
  const table = useMemo(() => {
    if ("sheets" in file) return { grid: file.sheets.find(sheet => sheet.name === sheetName)?.grid };
    try {
      return { grid: parseCsv(file.text, { keepBlankRows: true, separator }) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [file, sheetName, separator]);
  const grid = table.grid;
  const headings = useMemo(() => grid ? worksheetHeadings(grid) : null, [grid]);
  const [chosenHeader, setChosenHeader] = useState<number | null>(null);
  const headerIndex = chosenHeader ?? headings?.selected ?? null;
  const chooseHeader = headings?.selected === null && headings.candidates.length > 0;
  const comparison = useMemo(() => grid ? comparisonWorksheet(grid, headerIndex) : null, [grid, headerIndex]);
  const checkpoint = comparison?.checkpointId
    ? project.governance?.baselines.find(entry => entry.id === comparison.checkpointId && entry.snapshot.id === project.id)
    : undefined;
  function resetColumnChoices() {
    setChosenHeader(null);
    setUseGenericRationale(false);
    setSelections({});
  }
  const parsed = useMemo(() => {
    if (!grid || comparison) return null;
    try {
      return { ok: true as const, value: parseRegisterGrid(grid, { useGenericRationale, headerIndex }) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  }, [grid, useGenericRationale, comparison, headerIndex]);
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
      checkpoint ? <>
        <Button variant="ghost" onClick={onClose}>Close</Button>
        <Button variant="primary" onClick={() => onOpenComparison(checkpoint.id)}>Open full comparison</Button>
      </> : newRows > 0 ? (
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={apply}>Import {newRows} new row{newRows === 1 ? "" : "s"}</Button>
        </>
      ) : <Button variant="subtle" onClick={onClose}>Close</Button>
    }>
      {"text" in file && !comparison && <Field label="Column separator">
        <Select value={separator} onChange={event => {
          setSeparator(event.target.value as ColumnSeparator);
          resetColumnChoices();
        }} options={[{ value: ",", label: "Comma" }, { value: ";", label: "Semicolon" }, { value: "\t", label: "Tab" }]} />
      </Field>}
      {sheets.length > 1 && <Field label="Worksheet">
        <Select value={sheetName} onChange={(event) => { setSheetName(event.target.value); resetColumnChoices(); }}
          options={[{ value: "", label: "Choose a worksheet…" }, ...sheets.map(({ name }) => ({ value: name, label: name }))]} />
      </Field>}
      {grid && chooseHeader &&
        <Field label="Header row"><Select value={headerIndex ?? ""} onChange={event => {
          setChosenHeader(event.target.value === "" ? null : Number(event.target.value));
          setUseGenericRationale(false);
          setSelections({});
        }} options={[{ value: "", label: "Choose the column headings…" }, ...headings.candidates.map(index => ({
          value: String(index), label: `Row ${index + 1} · ${grid[index].filter(cell => String(cell ?? "").trim()).join(" · ")}`,
        }))]} /></Field>}
      {headerIndex !== null && headerIndex > 0 && !chooseHeader &&
        <p className="register-import-note">Column headings on row {headerIndex + 1}. Rows above the headings are skipped.</p>}
      {comparison ? <div className="register-import">
        <p><b>{fileName}</b> contains baseline comparison fields for review.</p>
        {checkpoint ? <p>Open <b>{checkpoint.name}</b> to compare this checkpoint with the current analysis. Spreadsheet edits stay in the file.</p>
          : <p>{comparison.checkpointId ? "This checkpoint is unavailable in the current analysis. Open the analysis that supplied the spreadsheet to review it." : "The rows do not identify a single checkpoint. Select a checkpoint in Changes since baseline to review it."}</p>}
      </div> : table.error ? <p className="register-import-error" role="alert"><IconWarning size={16} /> {table.error}</p> : !parsed || !grid ? <p>Choose the worksheet from <b>{fileName}</b> that you want to preview.</p> : headerIndex === null && chooseHeader ? <p>Choose the row containing the column headings to preview this worksheet.</p> : !parsed.ok ? (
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
          <ImportPreview onChoose={chooseMatch} key={`${sheetName}/${separator}/${headerIndex}`} plan={plan} grid={grid} headerIndex={parsed.value.headerIndex} rationaleColumn={parsed.value.rationaleColumn} />
        </div>
      )}
    </Modal>
  );
}

function ImportPreview({ plan, grid, headerIndex, rationaleColumn, onChoose }: {
  onChoose: (rowIndex: number, kind: ImportRecordKind, id: string) => void;
  plan: RegisterImportPlan;
  grid: WorkbookSheet["grid"];
  headerIndex: number;
  rationaleColumn: ReturnType<typeof parseRegisterGrid>["rationaleColumn"];
}) {
  const [selectedPage, setPage] = useState(0);
  const pages = Math.ceil(plan.rows.length / PREVIEW_ROWS);
  const page = Math.min(selectedPage, Math.max(0, pages - 1));
  return (
    <div className="table-wrap register-import-table" tabIndex={0} role="region" aria-label="Import preview">
      <table className="table">
        <thead>
          <tr><th>Source row</th><th>Item</th><th>Asset</th><th>Threat</th><th>Attack path</th>{rationaleColumn && <th>{rationaleColumn.name} from file</th>}<th>Outcome</th></tr>
        </thead>
        <tbody>
          {plan.rows.slice(page * PREVIEW_ROWS, (page + 1) * PREVIEW_ROWS).map((row) => (
            <tr key={row.row.index}>
              <th scope="row">{headerIndex + row.row.index + 2}</th>
              <td>{row.row.item}</td>
              <td>{row.row.asset}</td>
              <td>{row.row.threat}</td>
              <td>{row.row.path ?? "—"}</td>
              {rationaleColumn && <td>{String(grid[headerIndex + 1 + row.row.index][rationaleColumn.index] ?? "").trim() || "—"}</td>}
              <td>{row.choices.map(choice => <label className="register-import-match" key={choice.kind}>
                {recordLabels[choice.kind]} match
                {choice.options.length === 0 ? <Button variant="subtle" size="sm"
                  onClick={() => onChoose(row.row.index, choice.kind, "")}>Use worksheet name</Button> : <Select value={choice.selectedId} aria-label={`Choose ${recordLabels[choice.kind]} for source row ${headerIndex + row.row.index + 2}`}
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
