// Pure validation, mutation, and save helpers for RiskModelEditor
import type { AppContext } from "../lib/commands";
import { isDefaultRiskModel, validateRiskModel } from "../lib/risk-model";
import type { Project, RiskModel } from "../lib/types";

export function cloneMatrix(matrix: RiskModel["matrix"]): RiskModel["matrix"] {
  return matrix.map((row) => [...row]) as RiskModel["matrix"];
}

export function cloneRiskModel(model: RiskModel): RiskModel {
  return { matrix: cloneMatrix(model.matrix), acceptableMax: model.acceptableMax };
}

/** Pure validation seam for the editor — delegates to `validateRiskModel` so a test
 *  (or the component) has one place to ask "is this draft OK to save". */
export function editorValidation(draft: RiskModel): string | null {
  return validateRiskModel(draft);
}

/** Applies a draft risk model to a project, in place. */
export function applyRiskModel(p: Project, draft: RiskModel): void {
  if (isDefaultRiskModel(draft)) delete p.riskModel;
  else p.riskModel = cloneRiskModel(draft);
}

/** The undo label Save records — one place so the editor and its test can't drift apart. */
export const RISK_MODEL_EDIT_LABEL = "Update risk model";

/** Pure Save behaviour: applies the draft under one undo-able mutation, then toasts the outcome. */
export function saveRiskModel(app: Pick<AppContext, "mutateProject" | "toast">, draft: RiskModel): void {
  app.mutateProject((p) => applyRiskModel(p, draft), RISK_MODEL_EDIT_LABEL);
  app.toast(isDefaultRiskModel(draft) ? "Risk model reset to the oxTARA built-in matrix" : "Risk model updated — every risk value now follows it");
}
