// The rules behind TreatmentPanel's unsaved-draft flag. `treatmentDraftDiffers` decides
// whether an attack path is showing "Unsaved changes" in the list and in the editor — i.e.
// whether there is engineer-authored content that would be lost if the draft were dropped —
// so it has to notice a change in every field the editor can write, including one metric
// inside either optional residual rating.
import { describe, expect, it } from "vitest";
import { treatmentDraftDiffers, treatmentDraftFromPath, type TreatmentDraft } from "./TreatmentPanel";
import { FEAS, IMPACT, makeAttackPath } from "../../lib/__fixtures__/project";
import type { AttackPath } from "../../lib/types";

/** A path carrying a fully specified recorded decision, residual ratings included. */
function decidedPath(): AttackPath {
  return makeAttackPath({
    feasibility: FEAS(5),
    treatment: {
      option: "reduce",
      rationale: "Rollback-protected secure boot verified on bench hardware.",
      decidedBy: "K. Alvarez",
      residualFeasibility: FEAS(2),
      residualImpact: IMPACT(1),
    },
  });
}

describe("treatmentDraftFromPath", () => {
  it("opens an undecided path on the empty defaults", () => {
    expect(treatmentDraftFromPath(makeAttackPath())).toEqual({
      option: "reduce",
      rationale: "",
      decidedBy: "",
      residualFeasibility: undefined,
      residualImpact: undefined,
    });
  });

  it("opens a decided path on exactly what was recorded", () => {
    const path = decidedPath();
    expect(treatmentDraftFromPath(path)).toEqual({
      option: "reduce",
      rationale: "Rollback-protected secure boot verified on bench hardware.",
      decidedBy: "K. Alvarez",
      residualFeasibility: FEAS(2),
      residualImpact: IMPACT(1),
    });
  });
});

describe("treatmentDraftDiffers", () => {
  it("is false for a draft that still matches the recorded decision", () => {
    const path = decidedPath();
    expect(treatmentDraftDiffers(treatmentDraftFromPath(path), path)).toBe(false);
  });

  it("is false for an untouched draft on an undecided path", () => {
    const path = makeAttackPath();
    expect(treatmentDraftDiffers(treatmentDraftFromPath(path), path)).toBe(false);
  });

  it("is true once a rationale is typed on an undecided path", () => {
    // The case the whole draft-preservation change exists for: the rationale is the
    // content the panel's own header calls "what an auditor reads".
    const path = makeAttackPath();
    const draft: TreatmentDraft = { ...treatmentDraftFromPath(path), rationale: "Accepted by the OEM " };
    expect(treatmentDraftDiffers(draft, path)).toBe(true);
  });

  it("is true for a whitespace-only rationale, which cannot be saved but is still typed content", () => {
    const path = makeAttackPath();
    expect(treatmentDraftDiffers({ ...treatmentDraftFromPath(path), rationale: "  " }, path)).toBe(true);
  });

  it("is true when only the treatment option changed", () => {
    const path = decidedPath();
    expect(treatmentDraftDiffers({ ...treatmentDraftFromPath(path), option: "retain" }, path)).toBe(true);
  });

  it("is true when only the decided-by name changed", () => {
    const path = decidedPath();
    expect(treatmentDraftDiffers({ ...treatmentDraftFromPath(path), decidedBy: "R. Okafor" }, path)).toBe(true);
  });

  it("is true when a residual feasibility is added to a decision that had none", () => {
    const path = makeAttackPath({ treatment: { option: "reduce", rationale: "Recorded." } });
    expect(treatmentDraftDiffers({ ...treatmentDraftFromPath(path), residualFeasibility: FEAS(3) }, path)).toBe(true);
  });

  it("is true when a recorded residual feasibility is cleared", () => {
    const path = decidedPath();
    expect(treatmentDraftDiffers({ ...treatmentDraftFromPath(path), residualFeasibility: undefined }, path)).toBe(true);
  });

  it("is true when a single residual feasibility metric changed", () => {
    // A reference comparison, or one that only checked presence, would call this unchanged
    // and silently drop the re-rating.
    const path = decidedPath();
    const draft = treatmentDraftFromPath(path);
    const edited: TreatmentDraft = { ...draft, residualFeasibility: { ...FEAS(2), equipment: 4 } };
    expect(treatmentDraftDiffers(edited, path)).toBe(true);
  });

  it("is false when a residual feasibility is re-entered with the same five values", () => {
    // A fresh object holding identical values is not an unsaved change.
    const path = decidedPath();
    const draft: TreatmentDraft = { ...treatmentDraftFromPath(path), residualFeasibility: { ...FEAS(2) } };
    expect(treatmentDraftDiffers(draft, path)).toBe(false);
  });

  it("is true when a single residual impact category changed", () => {
    const path = decidedPath();
    const draft = treatmentDraftFromPath(path);
    const edited: TreatmentDraft = { ...draft, residualImpact: { ...IMPACT(1), privacy: 3 } };
    expect(treatmentDraftDiffers(edited, path)).toBe(true);
  });
});
