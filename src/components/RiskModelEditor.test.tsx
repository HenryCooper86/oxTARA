// Static render of the risk model editor (read mode, and edit mode via the
// `initialEditing`/`initialDraft` testing seams — renderToStaticMarkup can't click "Edit
// risk model" or drive a <select>), plus the pure applyRiskModel/editorValidation helpers.
// mutateProject and toast are exercised only inside handlers, which a static render never
// triggers, so they are vi.fn() spies here purely to assert Save's behaviour is wired, not
// to drive it.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RiskModelEditor } from "./RiskModelEditor";
import {
  applyRiskModel,
  editorValidation,
  RISK_MODEL_EDIT_LABEL,
  saveRiskModel,
} from "./risk-model-editor-helpers";
import { makeProject, STRICT_RISK_MODEL } from "../lib/__fixtures__/project";
import { DEFAULT_RISK_MODEL } from "../lib/risk-model";
import type { RiskModel } from "../lib/types";

const mutateProject = vi.fn();
const toast = vi.fn();

vi.mock("../lib/store-context", () => ({
  useApp: () => ({ mutateProject, toast, current: null }),
}));

function heatWithCell(feasibilityIndex: number, impactIndex: number, count: number): number[][] {
  const heat = Array.from({ length: 5 }, () => Array(5).fill(0));
  heat[feasibilityIndex][impactIndex] = count;
  return heat;
}

// A count that appears nowhere else in the grid (every other cell is 0, rendered "—"), so
// matching `<b>7</b><span ...>NAME</span>` pins the name to this exact cell rather than to
// "somewhere on the page" — a `[^>]*` allowance on the span covers a future class/attribute
// without weakening what's actually pinned (the count-name pairing).
function cellMarkup(count: number, name: string): RegExp {
  return new RegExp(`<b>${count}</b><span[^>]*>${name}</span>`);
}

// Feasibility 1 / impact 5: default matrix cell is 2 ("Low"), the strict fixture's is 5
// ("Critical") — same cell, same count, different name, so the assertion actually proves
// the label follows the project's own model rather than a fixed lookup.
const HEAT = heatWithCell(0, 4, 7);

describe("RiskModelEditor read mode", () => {
  it("renders the default summary, an Edit risk model button, and that cell's name from the default model", () => {
    const html = renderToStaticMarkup(<RiskModelEditor project={makeProject()} heat={HEAT} />);
    expect(html).toContain("oxTARA built-in matrix · acceptable up to low (2)");
    expect(html).toContain("Edit risk model");
    expect(html).toMatch(cellMarkup(7, "Low"));
  });

  it("renders Custom matrix and that same cell's name from the project's own model", () => {
    const html = renderToStaticMarkup(<RiskModelEditor project={makeProject({ riskModel: STRICT_RISK_MODEL })} heat={HEAT} />);
    expect(html).toContain("Custom matrix");
    expect(html).toMatch(cellMarkup(7, "Critical"));
  });
});

describe("RiskModelEditor edit mode", () => {
  it("renders a select per cell, the threshold select, and the re-rating warning", () => {
    const html = renderToStaticMarkup(<RiskModelEditor project={makeProject()} heat={HEAT} initialEditing />);
    for (let f = 1; f <= 5; f++) {
      for (let i = 1; i <= 5; i++) {
        expect(html).toContain(`aria-label="Feasibility ${f}, impact ${i}"`);
      }
    }
    expect(html).toContain('aria-label="Acceptable up to"');
    expect(html).toContain('<span class="field-label">Acceptable up to</span>');
    expect(html).toContain("Changing the model re-rates every attack path and demotes an approved report.");
    expect(html).toContain("Reset to oxTARA built-in matrix");
    expect(html).not.toContain('role="alert"');
  });

  it("renders the validation sentence with role=alert and disables Save for a seeded invalid draft", () => {
    const invalid: RiskModel = {
      matrix: DEFAULT_RISK_MODEL.matrix.map((row, i) => (i === 2 ? [1, 2, 1, 3, 3] : [...row])),
      acceptableMax: 2,
    };
    const html = renderToStaticMarkup(
      <RiskModelEditor project={makeProject()} heat={HEAT} initialEditing initialDraft={invalid} />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Row 3, column 3 is lower than the cell to its left.");
    const buttonChunks = html.split("<button").filter((chunk) => chunk.includes(">Save<") || chunk.includes(">Save "));
    expect(buttonChunks.length).toBeGreaterThan(0);
    expect(buttonChunks[0].slice(0, buttonChunks[0].indexOf(">") + 1)).toContain("disabled");
  });
});

describe("applyRiskModel", () => {
  it("deletes riskModel when the draft equals the default, even starting from a project with a custom one", () => {
    const project = makeProject({ riskModel: STRICT_RISK_MODEL });
    const draft: RiskModel = { matrix: DEFAULT_RISK_MODEL.matrix.map((row) => [...row]), acceptableMax: 2 };
    applyRiskModel(project, draft);
    expect(project.riskModel).toBeUndefined();
  });

  it("sets a fresh copy of a non-default draft, never the draft object itself", () => {
    const project = makeProject();
    const draft: RiskModel = { matrix: STRICT_RISK_MODEL.matrix.map((row) => [...row]), acceptableMax: 1 };
    applyRiskModel(project, draft);
    expect(project.riskModel).toEqual(draft);
    expect(project.riskModel).not.toBe(draft);
  });
});

describe("saveRiskModel", () => {
  it("mutates once under the exact undo label, with a mutator that stores the draft, and toasts the updated sentence", () => {
    const spyMutateProject = vi.fn();
    const spyToast = vi.fn();
    saveRiskModel({ mutateProject: spyMutateProject, toast: spyToast }, STRICT_RISK_MODEL);

    expect(spyMutateProject).toHaveBeenCalledTimes(1);
    const [mutator, label] = spyMutateProject.mock.calls[0];
    expect(label).toBe(RISK_MODEL_EDIT_LABEL);
    expect(RISK_MODEL_EDIT_LABEL).toBe("Update risk model");

    const project = makeProject();
    mutator(project);
    expect(project.riskModel).toEqual(STRICT_RISK_MODEL);

    expect(spyToast).toHaveBeenCalledWith("Risk model updated — every risk value now follows it");
  });

  it("deletes riskModel and toasts the reset sentence when the draft is the default, even starting from a custom model", () => {
    const spyMutateProject = vi.fn();
    const spyToast = vi.fn();
    const draft: RiskModel = { matrix: DEFAULT_RISK_MODEL.matrix.map((row) => [...row]), acceptableMax: 2 };
    saveRiskModel({ mutateProject: spyMutateProject, toast: spyToast }, draft);

    const [mutator] = spyMutateProject.mock.calls[0];
    const project = makeProject({ riskModel: STRICT_RISK_MODEL });
    mutator(project);
    expect(project.riskModel).toBeUndefined();

    expect(spyToast).toHaveBeenCalledWith("Risk model reset to the oxTARA built-in matrix");
  });
});

describe("editorValidation", () => {
  it("returns the exact violation sentence for a non-monotonic draft", () => {
    const invalid: RiskModel = {
      matrix: DEFAULT_RISK_MODEL.matrix.map((row, i) => (i === 2 ? [1, 2, 1, 3, 3] : [...row])),
      acceptableMax: 2,
    };
    expect(editorValidation(invalid)).toBe("Row 3, column 3 is lower than the cell to its left.");
  });

  it("returns null for the strict fixture", () => {
    expect(editorValidation(STRICT_RISK_MODEL)).toBeNull();
  });
});
