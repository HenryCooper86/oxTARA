import { describe, expect, it } from "vitest";
import { applyDefaultRiskModel, DEFAULT_RISK_MATRIX, DEFAULT_RISK_MODEL, isDefaultRiskModel, riskModelOf, riskModelSummary, validateRiskModel } from "./risk-model";
import { makeProject, STRICT_RISK_MODEL } from "./__fixtures__/project";
import type { RiskModel } from "./types";

const custom = (): RiskModel => ({ matrix: DEFAULT_RISK_MODEL.matrix.map((row) => [...row]), acceptableMax: 3 });

describe("riskModelOf", () => {
  it("returns the default when the project has none or an invalid one", () => {
    expect(riskModelOf(makeProject())).toBe(DEFAULT_RISK_MODEL);
    expect(riskModelOf(null)).toBe(DEFAULT_RISK_MODEL);
    expect(riskModelOf({ riskModel: { matrix: [[1]], acceptableMax: 2 } as RiskModel })).toBe(DEFAULT_RISK_MODEL);
  });
  it("returns the project's valid model", () => {
    const model = custom();
    expect(riskModelOf(makeProject({ riskModel: model }))).toBe(model);
  });
});

describe("validateRiskModel", () => {
  it("accepts the default and a valid custom model", () => {
    expect(validateRiskModel(DEFAULT_RISK_MODEL)).toBeNull();
    expect(validateRiskModel(custom())).toBeNull();
  });
  it("names the first violation", () => {
    expect(validateRiskModel(null)).toBe("The risk model must be an object.");
    expect(validateRiskModel({ matrix: [[1, 1, 1, 1, 1]], acceptableMax: 2 })).toBe("The matrix must have 5 rows.");
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 2 ? [1, 2, 2, 3] : [...r])), acceptableMax: 2 })).toBe("Row 3 must have 5 cells.");
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 0 ? [1, 1, 6, 2, 2] : [...r])), acceptableMax: 2 })).toBe("Row 1, column 3 must be a risk value from 1 to 5.");
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 2 ? [1, 2, 1, 3, 3] : [...r])), acceptableMax: 2 })).toBe("Row 3, column 3 is lower than the cell to its left.");
    // Row 4 flattened to all 1s. Column 1 is 1 above and 1 below, so the first cell that
    // actually drops below the row above it is column 2 (1 under the default row 3's 2).
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 3 ? [1, 1, 1, 1, 1] : [...r])), acceptableMax: 2 })).toBe("Row 4, column 2 is lower than the cell above it.");
    expect(validateRiskModel({ ...custom(), acceptableMax: 5 })).toBe("The acceptable maximum must be a risk value from 1 to 4.");
  });
});

describe("the default model is frozen", () => {
  it("cannot be edited in place by a caller that was handed it", () => {
    expect(Object.isFrozen(DEFAULT_RISK_MODEL)).toBe(true);
    expect(Object.isFrozen(DEFAULT_RISK_MODEL.matrix)).toBe(true);
    expect(Object.isFrozen(DEFAULT_RISK_MODEL.matrix[0])).toBe(true);
    // `riskModelOf` hands this object out by identity, so an in-place edit anywhere would
    // rewrite the ISO default for every other caller in the session.
    expect(() => { DEFAULT_RISK_MODEL.matrix[0][0] = 5; }).toThrow(TypeError);
    expect(DEFAULT_RISK_MODEL.matrix[0][0]).toBe(1);
  });

  it("still supports the copy every custom model starts from", () => {
    const copy = custom();
    copy.matrix[0][0] = 5;
    expect(copy.matrix[0][0]).toBe(5);
    expect(DEFAULT_RISK_MODEL.matrix[0][0]).toBe(1);
  });
});

describe("the shared strict fixture is frozen the same way", () => {
  it("cannot be edited in place by a test that forgot to copy it first", () => {
    expect(Object.isFrozen(STRICT_RISK_MODEL)).toBe(true);
    expect(Object.isFrozen(STRICT_RISK_MODEL.matrix)).toBe(true);
    expect(Object.isFrozen(STRICT_RISK_MODEL.matrix[0])).toBe(true);
  });
});

describe("summary and equality", () => {
  it("recognises the default by value and describes both cases", () => {
    expect(isDefaultRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r) => [...r]), acceptableMax: 2 })).toBe(true);
    expect(isDefaultRiskModel(custom())).toBe(false);
    expect(riskModelSummary(DEFAULT_RISK_MODEL)).toBe("oxTARA built-in matrix · acceptable up to low (2)");
    expect(riskModelSummary(custom())).toBe("Custom matrix · acceptable up to medium (3)");
  });
});

describe("applyDefaultRiskModel", () => {
  it("deep-copies a captured custom model onto a fresh project", () => {
    const model: RiskModel = { matrix: DEFAULT_RISK_MATRIX.map((row) => [...row]) as RiskModel["matrix"], acceptableMax: 1 };
    const project = applyDefaultRiskModel(makeProject(), model);
    expect(project.riskModel).toEqual(model);
    expect(project.riskModel).not.toBe(model);
    expect(project.riskModel!.matrix[0]).not.toBe(model.matrix[0]);
  });

  it("writes nothing when the default is absent or the ISO default", () => {
    const untouched = makeProject();
    expect(applyDefaultRiskModel(untouched, null).riskModel).toBeUndefined();
    expect(applyDefaultRiskModel(untouched, DEFAULT_RISK_MODEL).riskModel).toBeUndefined();
  });
});
