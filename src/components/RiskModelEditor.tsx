// oxTARA — the Risk matrix tab's heatmap and its editor.
//
// Read mode is the heatmap this tab has always shown (moved here verbatim from
// Reports.tsx) plus a one-line summary of the project's model and an "Edit risk
// model" button. Edit mode turns each cell into a 1-5 select and adds a threshold
// select, so an engineer can change the rating policy without leaving the tab.
import React, { useState } from "react";
import { IconCheck, IconRefresh, IconWarning } from "./icons";
import { Banner, Button, Card, Field, Select } from "./ui";
import { RISK_LABELS, RISK_NAMES } from "../lib/engine";
import {
  ACCEPTABLE_MAX_OPTIONS,
  DEFAULT_RISK_MODEL,
  riskModelOf,
  riskModelSummary,
} from "../lib/risk-model";
import { useApp } from "../lib/store-context";
import type { AcceptableRiskMax, Project, RiskModel, RiskValue } from "../lib/types";
import { cloneMatrix, cloneRiskModel, editorValidation, saveRiskModel } from "./risk-model-editor-helpers";

const RISK_VALUES: RiskValue[] = [1, 2, 3, 4, 5];

function riskColor(risk: RiskValue): string {
  return `var(--risk-${RISK_LABELS[risk]}-heat-bg)`;
}

function cloneModel(model: RiskModel): RiskModel {
  return cloneRiskModel(model);
}

function sameModel(a: RiskModel, b: RiskModel): boolean {
  return a.acceptableMax === b.acceptableMax && a.matrix.every((row, r) => row.every((cell, c) => cell === b.matrix[r][c]));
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
