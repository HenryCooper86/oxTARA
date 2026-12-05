// The rules behind TreatmentPanel's unsaved-draft flag. `treatmentDraftDiffers` decides
// whether an attack path is showing "Unsaved changes" in the list and in the editor — i.e.
// whether there is engineer-authored content that would be lost if the draft were dropped —
// so it has to notice a change in every field the editor can write, including one metric
// inside either optional residual rating.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TreatmentPanel } from "./TreatmentPanel";
import {
  draftKey, pruneDrafts, treatmentAttackFeasibility, treatmentDraftDiffers, treatmentDraftFromPath,
  type TreatmentDraft,
} from "./treatment-panel-helpers";
import { attackFeasibility, attackPathRisk } from "../../lib/engine";
import { FEAS, IMPACT, LENIENT_RISK_MODEL, STRICT_RISK_MODEL, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "../../lib/__fixtures__/project";
import type { AttackPath, Project } from "../../lib/types";

// A static render never reaches an effect (no attack paths need treatment below, so
// `TreatmentEditor` never mounts either), so this only needs the handful of `app` members
// TreatmentPanel's own render path touches: `feasibilityMethod` (folded into
// `collectTreatmentEntries`), and `pendingSelection` (read by a lazy `useState` initializer,
// which — unlike an effect — SSR does run).
vi.mock("../../lib/store-context", () => ({
  useApp: () => ({ feasibilityMethod: "max", pendingSelection: null, consumePendingSelection: () => {}, mutateProject: () => {}, toast: () => {}, current: null }),
}));

describe("TreatmentPanel inside Analysis", () => {
  function project() {
    return makeProject({ items: [makeItem({ assets: [makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(3) })],
      threatScenarios: [makeThreat({ attackPaths: [
        makeAttackPath({ id: "first", title: "First path", feasibility: FEAS(3) }),
        makeAttackPath({ id: "chosen", title: "Chosen path", feasibility: FEAS(3), treatment: { option: "reduce", rationale: "Preserve this recorded rationale" } }),
      ] })],
    })] })] });
  }

  it("renders the requested path and recorded rationale without the full treatment navigation", () => {
    const html = renderToStaticMarkup(<TreatmentPanel project={project()} focusPathId="chosen" />);
    expect(html).toContain("Chosen path");
    expect(html).toContain("Preserve this recorded rationale");
    expect(html).not.toContain("First path");
    expect(html).not.toContain('class="assurance-nav"');
  });

  it("does not substitute another path when the requested path is within threshold and has no decision", () => {
    const current = project();
    const chosen = current.items[0].assets[0].threatScenarios[0].attackPaths[1];
    chosen.feasibility = FEAS(1);
    delete chosen.treatment;
    const html = renderToStaticMarkup(<TreatmentPanel project={current} focusPathId="chosen" />);
    expect(html).not.toContain("Preserve this recorded rationale");
    expect(html).not.toContain("First path");
    expect(html).toContain("Review the attack path");
  });

  it("offers only the highest-impact scenarios as starting points when the initial impact is tied", () => {
    const current = project();
    const asset = current.items[0].assets[0];
    asset.damageScenarios = [
      makeDamage({ title: "Minor interruption", impact: IMPACT(1) }),
      makeDamage({ title: "Operating loss", impact: { ...IMPACT(0), operational: 4 } }),
      makeDamage({ title: "Safety loss", impact: IMPACT(4) }),
    ];
    const html = renderToStaticMarkup(<TreatmentPanel project={current} focusPathId="first" />);
    expect(html).toContain("Start residual impact from");
    const choices = html.slice(html.indexOf("Start residual impact from")).split("</select>")[0];
    expect(choices).toContain("Operating loss");
    expect(choices).toContain("Safety loss");
    expect(choices).not.toContain("Minor interruption");
    asset.threatScenarios[0].attackPaths[0].damageScenarioId = asset.damageScenarios[1].id;
    const linked = renderToStaticMarkup(<TreatmentPanel project={current} focusPathId="first" />);
    expect(linked).not.toContain("Start residual impact from");
    expect(linked).toContain("Rate residual impact");
  });
});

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

// Two changes Phase 3's review left correct-as-written but unguarded: reverting either
// one leaves the rest of the suite green. Each test below is written to fail the moment
// its specific reversion is made — verified by hand, not just asserted here.

describe("treatmentAttackFeasibility", () => {
  // This replaces a test that asserted the opposite -- "always uses the max method,
  // regardless of any average-vs-max setting" -- which pinned a deliberate hardcode from
  // when `attackPathRisk` hardcoded "max" too. The setting now drives risk, so that
  // premise is gone and pinning it would freeze the bug this change removes.
  //
  // The replacement is strictly stronger. The old test could be satisfied by hardcoding
  // "max"; this one fails on a hardcode of EITHER literal, because it asserts the real
  // property: the number the panel prints is computed the same way as the risk printed
  // beside it. That agreement is the reason this function exists.
  it("uses whichever method it is given, so it cannot contradict the risk beside it", () => {
    // Deliberately non-uniform: FEAS(n) makes max and average agree, so a uniform grid
    // cannot tell the two methods apart. Here max is 5 and average rounds to 2.
    const path = makeAttackPath({
      feasibility: { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 },
    });
    expect(treatmentAttackFeasibility(path, "max")).toBe(5);
    expect(treatmentAttackFeasibility(path, "average")).toBe(2);
    for (const method of ["max", "average"] as const) {
      expect(treatmentAttackFeasibility(path, method)).toBe(attackFeasibility(path.feasibility, method));
    }
  });
});

describe("draftKey", () => {
  it("scopes by project id, not just path id", () => {
    // The one property that matters: the same attack-path id under two different
    // projects (a duplicated or re-imported project can easily produce this) must not
    // collide on one draft. Dropping `projectId` from the key is exactly the
    // cross-project draft leak this pins.
    expect(draftKey("proj_a", "atk_1")).not.toBe(draftKey("proj_b", "atk_1"));
  });
});

describe("pruneDrafts", () => {
  /** One project, one attack path that still exists. */
  function projectWithPath(): { project: Project; pathId: string } {
    const path = makeAttackPath();
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({ threatScenarios: [makeThreat({ attackPaths: [path] })] })],
      })],
    });
    return { project, pathId: path.id };
  }

  it("keeps a draft whose attack path still exists in the project", () => {
    const { project, pathId } = projectWithPath();
    const drafts = { [draftKey(project.id, pathId)]: treatmentDraftFromPath(makeAttackPath()) };
    expect(pruneDrafts(drafts, project)).toEqual(drafts);
  });

  it("drops a draft whose attack path no longer exists in the project — deleted, or the draft was simply abandoned", () => {
    const { project } = projectWithPath();
    const drafts = { [draftKey(project.id, "atk_deleted_elsewhere")]: treatmentDraftFromPath(makeAttackPath()) };
    expect(pruneDrafts(drafts, project)).toEqual({});
  });

  it("never touches a draft scoped to a different project, even one with the same missing path id", () => {
    const { project } = projectWithPath();
    const drafts = { [draftKey("a_different_project", "atk_deleted_elsewhere")]: treatmentDraftFromPath(makeAttackPath()) };
    expect(pruneDrafts(drafts, project)).toEqual(drafts);
  });

  it("returns the same object reference when nothing needed dropping", () => {
    // TreatmentPanel prunes on every project change (not just its own edits), so a
    // no-op prune must not create a fresh object and trigger a needless re-render.
    const { project, pathId } = projectWithPath();
    const drafts = { [draftKey(project.id, pathId)]: treatmentDraftFromPath(makeAttackPath()) };
    expect(pruneDrafts(drafts, project)).toBe(drafts);
  });
});

describe("empty-state hints name the project's own acceptable threshold, not a hardcoded one", () => {
  const withinThreshold = () => makeProject({ items: [makeItem({ assets: [makeAsset({
    damageScenarios: [makeDamage({ impact: IMPACT(0) })], threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
  })] })] });
  it("reads 'risk value 2 or below' under the ISO/SAE 21434 default model", () => {
    const html = renderToStaticMarkup(<TreatmentPanel project={withinThreshold()} />);
    expect(html).toContain("risk value 2 or below");
  });

  it("reads 'risk value 1 or below' once the project carries the strict risk model", () => {
    const html = renderToStaticMarkup(<TreatmentPanel project={{ ...withinThreshold(), riskModel: STRICT_RISK_MODEL }} />);
    expect(html).toContain("risk value 1 or below");
  });

  it("directs a project without threats back to Analysis", () => {
    const html = renderToStaticMarkup(<TreatmentPanel project={makeProject()} />);
    expect(html).toContain("No threats recorded");
    expect(html).toContain("Open Analysis");
    expect(html).not.toContain("No treatment required");
  });

  it("offers an incomplete threat for review even alongside a genuinely low-risk path", () => {
    const project = withinThreshold();
    project.items[0].assets[0].threatScenarios.push(makeThreat({ title: "Workshop display", attackPaths: [] }));
    const html = renderToStaticMarkup(<TreatmentPanel project={project} />);
    expect(html).toContain("Assessment incomplete");
    expect(html).toContain("Review incomplete assessment");
    expect(html).not.toContain("No treatment required");
  });
});

describe("collectTreatmentEntries's threshold, via the nav list it feeds", () => {
  // AF 4 x impact 5 (IMPACT(4) => safety 4, impactValue 5): risk 4 under the default
  // matrix, which `LENIENT_RISK_MODEL` reuses -- and 4 is exactly its acceptableMax.
  // Pins `isRiskAcceptable(risk, model)` at `collectTreatmentEntries`'s own call site
  // (TreatmentPanel.tsx): dropping the `model` argument there would silently keep judging
  // against the default's threshold of 2 regardless of the project's own model, and the
  // strict-model case above (in the sibling describe block) only ever tightens the
  // threshold -- this one loosens it instead, the direction a dropped argument would get
  // backwards.
  function lenientProject() {
    const path = makeAttackPath({ title: "Update channel", feasibility: FEAS(4) });
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [makeThreat({ attackPaths: [path] })] });
    expect(attackPathRisk(asset, path, "max")).toBe(4);
    return makeProject({ items: [makeItem({ assets: [asset] })] });
  }

  it("lists the path and requires treatment by default", () => {
    const html = renderToStaticMarkup(<TreatmentPanel project={lenientProject()} />);
    expect(html).not.toContain("No treatment required");
    expect(html).toContain("Update channel");
  });

  it("opens a recorded decision after its initial risk falls within the threshold", () => {
    const project = { ...lenientProject(), riskModel: LENIENT_RISK_MODEL };
    const path = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
    path.treatment = { option: "reduce", rationale: "Verify the release sample." };
    const html = renderToStaticMarkup(<TreatmentPanel project={project} focusPathId={path.id} />);
    expect(html).toContain("Verify the release sample.");
    expect(html).toContain("Rate residual impact");
  });

  it("shows the empty-state hint and drops the path once the project raises its threshold to 4", () => {
    const project = lenientProject();
    const html = renderToStaticMarkup(<TreatmentPanel project={{ ...project, riskModel: LENIENT_RISK_MODEL }} />);
    expect(html).toContain("No treatment required");
    expect(html).not.toContain("Update channel");
  });
});
