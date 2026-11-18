// oxTARA — the Risk matrix tab's heatmap and its editor.
//
// Read mode is the heatmap this tab has always shown (moved here verbatim from
// Reports.tsx) plus a one-line summary of the project's model and an "Edit risk
// model" button. Edit mode turns each cell into a 1-5 select and adds a threshold
// select, so an engineer can change the rating policy without leaving the tab.
import React, { useState } from "react";
import { IconCheck, IconRefresh, IconWarning } from "./icons";
import { Banner, Button, Card, Field, Select } from "./ui";
import type { AppContext } from "../lib/commands";
import { RISK_LABELS, RISK_NAMES } from "../lib/engine";
import {
  ACCEPTABLE_MAX_OPTIONS,
  DEFAULT_RISK_MODEL,
  isDefaultRiskModel,
  riskModelOf,
  riskModelSummary,
  validateRiskModel,
} from "../lib/risk-model";
import { useApp } from "../lib/store";
import type { AcceptableRiskMax, Project, RiskModel, RiskValue } from "../lib/types";

const RISK_VALUES: RiskValue[] = [1, 2, 3, 4, 5];

// Was a hardcoded rgba map (a leftover the Task 8 CSS-only migration couldn't
// reach — it lives in a .tsx file, not a .css file). Reuses the same themed
// risk-ramp tokens the rest of the app draws its risk color from, so this
// heatmap now follows the active theme instead of a fixed dark palette.
// Uses the "-heat-bg" variant, not the plain "-bg" chip token: Task 10 found
// the heatmap read too pale in light mode, but the plain -bg alpha is also
// what risk pills/badges use elsewhere and those were already legible — so
// the heatmap gets its own, more saturated, alpha instead of raising the
// shared one (see tokens.css).
function riskColor(risk: RiskValue): string {
  return `var(--risk-${RISK_LABELS[risk]}-heat-bg)`;
}

function cloneMatrix(matrix: RiskModel["matrix"]): RiskModel["matrix"] {
  return matrix.map((row) => [...row]) as RiskModel["matrix"];
}

function cloneModel(model: RiskModel): RiskModel {
  return { matrix: cloneMatrix(model.matrix), acceptableMax: model.acceptableMax };
}

function sameModel(a: RiskModel, b: RiskModel): boolean {
  return a.acceptableMax === b.acceptableMax && a.matrix.every((row, r) => row.every((cell, c) => cell === b.matrix[r][c]));
}

/** Pure validation seam for the editor — delegates to `validateRiskModel` so a test
 *  (or the component) has one place to ask "is this draft OK to save". */
export function editorValidation(draft: RiskModel): string | null {
  return validateRiskModel(draft);
}

/**
 * Applies a draft risk model to a project, in place. Deletes `riskModel` when the draft is
 * the oxTARA built-in matrix — so a reset project keeps the same fingerprint and baselines an
 * untouched project always had — and otherwise stores a fresh copy of the draft, never the
 * draft object itself (a later edit to the caller's draft state must not reach into the
 * project) and never a shared frozen object (the default, or a test fixture).
 */
export function applyRiskModel(p: Project, draft: RiskModel): void {
  if (isDefaultRiskModel(draft)) delete p.riskModel;
  else p.riskModel = cloneModel(draft);
}

/** The undo label Save records — one place so the editor and its test can't drift apart. */
export const RISK_MODEL_EDIT_LABEL = "Update risk model";

/**
 * Pure Save behaviour: applies the draft under one undo-able mutation, then toasts the
 * outcome. Takes only the two store functions it needs (not the whole app context) so a
 * test can drive it with plain `vi.fn()` spies and assert the exact label, the mutator's
 * effect on a project, and the exact toast sentence — none of which a static render of the
 * component (whose Save button a `renderToStaticMarkup` test can't click) can pin.
 */
export function saveRiskModel(app: Pick<AppContext, "mutateProject" | "toast">, draft: RiskModel): void {
  app.mutateProject((p) => applyRiskModel(p, draft), RISK_MODEL_EDIT_LABEL);
  app.toast(isDefaultRiskModel(draft) ? "Risk model reset to the oxTARA built-in matrix" : "Risk model updated — every risk value now follows it");
}

/** One heatmap grid: the axis header row plus a row per feasibility value. In read mode a
 *  cell is the count and the risk name; in edit mode it keeps the count and adds a select. */
function MatrixGrid({ heat, model, editing, onCellChange }: {
  heat: number[][];
  model: RiskModel;
  editing: boolean;
  onCellChange?: (feasibilityIndex: number, impactIndex: number, value: RiskValue) => void;
}) {
  return (
    <>
      <div className="report-matrix-row">
        <div className="report-matrix-axis">AF \ Impact</div>
        {RISK_VALUES.map((impact) => <div key={impact} className="report-matrix-label">{impact}</div>)}
      </div>
      {heat.map((row, feasibilityIndex) => (
        <div key={feasibilityIndex} className="report-matrix-row">
          <div className="report-matrix-axis">AF {feasibilityIndex + 1}</div>
          {row.map((count, impactIndex) => {
            const risk = model.matrix[feasibilityIndex][impactIndex];
            return (
              <div key={impactIndex} className={editing ? "report-matrix-cell risk-model-cell" : "report-matrix-cell"} style={{ background: riskColor(risk) }}>
                <b>{count || "—"}</b>
                {editing ? (
                  <Select
                    aria-label={`Feasibility ${feasibilityIndex + 1}, impact ${impactIndex + 1}`}
                    value={String(risk)}
                    options={RISK_VALUES.map((v) => ({ value: String(v), label: `${v} · ${RISK_NAMES[v]}` }))}
                    onChange={(e) => onCellChange?.(feasibilityIndex, impactIndex, Number(e.target.value) as RiskValue)}
                  />
                ) : (
                  <span>{RISK_NAMES[risk]}</span>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

export function RiskModelEditor({ project, heat, initialEditing = false, initialDraft }: {
  project: Project;
  heat: number[][];
  /**
   * Testing seam: `renderToStaticMarkup` cannot click "Edit risk model", so a test mounts
   * straight into edit mode with this prop.
   */
  initialEditing?: boolean;
  /** Testing seam: seeds edit mode with an already-invalid draft, to render the validation
   *  sentence and a disabled Save without simulating five separate select changes. */
  initialDraft?: RiskModel;
}) {
  const app = useApp();
  const model = riskModelOf(project);
  const [editing, setEditing] = useState(initialEditing);
  const [draft, setDraft] = useState<RiskModel>(() => cloneModel(initialDraft ?? model));

  function startEditing() {
    setDraft(cloneModel(model));
    setEditing(true);
  }

  function cancel() {
    setEditing(false);
  }

  function resetToDefault() {
    setDraft(cloneModel(DEFAULT_RISK_MODEL));
  }

  function changeCell(feasibilityIndex: number, impactIndex: number, value: RiskValue) {
    setDraft((prev) => {
      const matrix = cloneMatrix(prev.matrix);
      matrix[feasibilityIndex][impactIndex] = value;
      return { ...prev, matrix };
    });
  }

  function changeThreshold(value: AcceptableRiskMax) {
    setDraft((prev) => ({ ...prev, acceptableMax: value }));
  }

  function save() {
    saveRiskModel(app, draft);
    setEditing(false);
  }

  if (!editing) {
    return (
      <Card className="report-matrix-card">
        <div className="risk-model-toolbar">
          <span>{riskModelSummary(model)}</span>
          <Button variant="ghost" size="sm" onClick={startEditing}>Edit risk model</Button>
        </div>
        <MatrixGrid heat={heat} model={model} editing={false} />
      </Card>
    );
  }

  const validation = editorValidation(draft);
  const unchanged = sameModel(draft, model);

  return (
    <Card className="report-matrix-card">
      <div className="risk-model-toolbar">
        <Field label="Acceptable up to">
          <Select
            aria-label="Acceptable up to"
            value={String(draft.acceptableMax)}
            options={ACCEPTABLE_MAX_OPTIONS.map((v) => ({ value: String(v), label: `${RISK_NAMES[v]} (${v})` }))}
            onChange={(e) => changeThreshold(Number(e.target.value) as AcceptableRiskMax)}
          />
        </Field>
        <Button variant="ghost" size="sm" icon={<IconRefresh size={14} />} onClick={resetToDefault}>Reset to oxTARA built-in matrix</Button>
        <Button variant="primary" size="sm" icon={<IconCheck size={14} />} onClick={save} disabled={!!validation || unchanged}>Save</Button>
        <Button variant="ghost" size="sm" onClick={cancel}>Cancel</Button>
      </div>
      <p className="risk-model-warning"><IconWarning size={14} /> Changing the model re-rates every attack path and demotes an approved report.</p>
      {validation && <Banner tone="danger" icon={<IconWarning size={14} />}>{validation}</Banner>}
      <MatrixGrid heat={heat} model={draft} editing onCellChange={changeCell} />
    </Card>
  );
}
