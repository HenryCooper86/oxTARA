import React, { useMemo } from "react";
import { useApp } from "../../lib/store";
import { applyRegisterImport, parseRegisterGrid, planRegisterImport, type RegisterImportPlan } from "../../lib/register-import";
import type { SheetGrid } from "../../lib/xlsx-reader";
import type { Project } from "../../lib/types";
import { Button } from "../ui";
import { Modal } from "../ui/modal";
import { IconWarning } from "../icons";

const PREVIEW_ROWS = 25;

/** The outcome column's per-row sentence — the preview's whole point: no surprises on apply. */
function outcomeOf(plan: RegisterImportPlan["rows"][number]): string {
  if (plan.matchedKind) return `Matches ${plan.matchedRef ?? "existing record"} — nothing imported`;
  const labels: Record<string, string> = { item: "item", asset: "asset", threat: "threat", path: "attack path" };
  return plan.creates.length ? `Creates ${plan.creates.map((level) => labels[level]).join(", ")}` : "No change";
}

/**
 * The preview-and-apply step of register import (RiskRegister.tsx picks the file and parses
 * it to a grid; this dialog owns every judgement the import makes visible). Import is one
 * undo-able mutation; risk and treatment columns were already refused at parse time, and the
 * plan shown here is exactly what `applyRegisterImport` performs.
 */
export function RegisterImportDialog({ open, fileName, grid, project, onClose }: {
  open: boolean;
  fileName: string;
  grid: SheetGrid | null;
  project: Project;
  onClose: () => void;
}) {
  const app = useApp();
  const parsed = useMemo(() => {
    if (!grid) return null;
    try {
      return { ok: true as const, value: parseRegisterGrid(grid) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  }, [grid]);
  const plan = useMemo(() => (parsed?.ok ? planRegisterImport(project, parsed.value.rows) : null), [parsed, project]);

  const apply = () => {
    if (!parsed?.ok) return;
    const rows = parsed.value.rows;
    app.mutateProject((current) => {
      applyRegisterImport(current, rows);
    }, "Import register rows");
    app.toast(`Imported ${rows.length} register row${rows.length === 1 ? "" : "s"}`, "success");
    onClose();
  };

  return (
    <Modal open={open} title="Import register rows" onClose={onClose} width={720} footer={
      parsed?.ok && plan ? (
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={apply} disabled={!parsed.value.rows.length}>Import {parsed.value.rows.length} row{parsed.value.rows.length === 1 ? "" : "s"}</Button>
        </>
      ) : <Button variant="subtle" onClick={onClose}>Close</Button>
    }>
      {!parsed ? (
        <p>Reading file…</p>
      ) : !parsed.ok ? (
        <p className="register-import-error" role="alert"><IconWarning size={16} /> {parsed.error}</p>
      ) : !plan ? null : (
        <div className="register-import">
          <p className="register-import-summary">
            <b>{fileName}</b> — {parsed.value.rows.length} row{parsed.value.rows.length === 1 ? "" : "s"} ·{" "}
            {plan.rows.filter((row) => row.matchedKind !== null).length} matched ·{" "}
            {plan.createCounts.item} item{plan.createCounts.item === 1 ? "" : "s"}, {plan.createCounts.asset} asset{plan.createCounts.asset === 1 ? "" : "s"},{" "}
            {plan.createCounts.threat} threat{plan.createCounts.threat === 1 ? "" : "s"}, {plan.createCounts.path} attack path{plan.createCounts.path === 1 ? "" : "s"} to create.
          </p>
          {(parsed.value.warnings.length > 0 || parsed.value.skipped.length > 0) && (
            <ul className="register-import-warnings">
              {parsed.value.warnings.map((warning) => <li key={warning}><IconWarning size={14} /> {warning}</li>)}
              {parsed.value.skipped.length > 0 && <li><IconWarning size={14} /> {parsed.value.skipped.length} row{parsed.value.skipped.length === 1 ? "" : "s"} skipped (no threat column value).</li>}
            </ul>
          )}
          <p className="register-import-note">
            New records start unassessed — impact and attack-feasibility evidence is recorded in oxTARA, so risk values are never taken from the file.
          </p>
          <div className="table-wrap register-import-table" tabIndex={0} role="region" aria-label="Import preview">
            <table className="table register-table">
              <thead>
                <tr><th>Item</th><th>Asset</th><th>Threat</th><th>Attack path</th><th>Outcome</th></tr>
              </thead>
              <tbody>
                {plan.rows.slice(0, PREVIEW_ROWS).map((row) => (
                  <tr key={row.row.index}>
                    <td>{row.row.item}</td>
                    <td>{row.row.asset}</td>
                    <td>{row.row.threat}</td>
                    <td>{row.row.path ?? "—"}</td>
                    <td>{outcomeOf(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan.rows.length > PREVIEW_ROWS && <p>…and {plan.rows.length - PREVIEW_ROWS} more rows.</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}
