import { describe, expect, it } from "vitest";
import { FEAS, IMPACT, STRICT_RISK_MODEL, makeControl, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { applyReviewerDecisions, reviewResponseDiff } from "./review-exchange";
import { buildRiskRegister } from "./risk-register";
import { withRecordRefs } from "./record-refs";
import type { Project } from "./types";

function projectWithDecision(decided: boolean): Project {
  const damage = makeDamage({ impact: IMPACT(4) });
  const path = makeAttackPath({ title: "Spoof CAN", feasibility: FEAS(4), damageScenarioId: damage.id });
  if (decided) path.treatment = { option: "reduce", rationale: "Isolate the gateway." };
  const bare = makeAttackPath({ title: "Debug port", feasibility: FEAS(4), damageScenarioId: damage.id });
  const asset = makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Firmware tamper", attackPaths: [path, bare] })] });
  return withRecordRefs(makeProject({ items: [makeItem({ assets: [asset] })] }));
}

const pathIdOf = (project: Project, index = 0): string => project.items[0].assets[0].threatScenarios[0].attackPaths[index].id;

describe("reviewResponseDiff", () => {
  it("lists a decision the reviewer added, with plain-language before/after", () => {
    const mine = projectWithDecision(true);
    const returned = structuredClone(mine);
    // The reviewer decided the bare path too.
    returned.items[0].assets[0].threatScenarios[0].attackPaths[1].treatment = { option: "avoid", rationale: "Remove the port." };
    const diff = reviewResponseDiff(mine, returned);
    expect(diff.error).toBeNull();
    expect(diff.decisions).toHaveLength(1);
    expect(diff.decisions[0]).toMatchObject({ kind: "added", pathTitle: "Debug port" });
    expect(diff.decisions[0].after).toContain("Avoid — Remove the port.");
    expect(diff.decisions[0].before).toBeNull();
  });

  it("lists a changed decision and counts other assessment changes separately", () => {
    const mine = projectWithDecision(true);
    const returned = structuredClone(mine);
    const reviewerPath = returned.items[0].assets[0].threatScenarios[0].attackPaths[0];
    reviewerPath.treatment = { option: "share", rationale: "Supplier mitigation contract." };
    // Plus a scope-only edit the reviewer should not have made but did.
    returned.items[0].name = "Renamed by reviewer";
    const diff = reviewResponseDiff(mine, returned);
    expect(diff.decisions).toHaveLength(1);
    expect(diff.decisions[0].kind).toBe("changed");
    expect(diff.decisions[0].before).toContain("Reduce");
    expect(diff.decisions[0].after).toContain("Share");
    expect(diff.otherChanges).toBeGreaterThanOrEqual(1);
  });

  it("distinguishes returned decisions when control coverage changes for only one path", () => {
    const local = projectWithDecision(true);
    const [first, second] = local.items[0].assets[0].threatScenarios[0].attackPaths;
    local.controls.push(makeControl({ id: "review-control", title: "Bench review" }));
    local.items[0].assets[0].threatScenarios[0].controlLinks = [{ controlId: "review-control", attackPathIds: [first.id] }];
    const returned = structuredClone(local);
    const updated = returned.items[0].assets[0].threatScenarios[0];
    updated.controlLinks = [{ controlId: "review-control" }];
    for (const path of updated.attackPaths) path.treatment = { option: "retain", rationale: "Reviewer decision" };

    const { decisions } = reviewResponseDiff(local, returned);
    expect(decisions.find(change => change.pathId === first.id)?.basisChanged).toBe(false);
    expect(decisions.find(change => change.pathId === second.id)?.basisChanged).toBe(true);
  });

  it("refuses a file from a different analysis", () => {
    const mine = projectWithDecision(true);
    const other = projectWithDecision(true);
    other.id = "different-analysis";
    expect(reviewResponseDiff(mine, other).error).toContain("different analysis");
  });

  it("detects a rationale-only change as a changed decision", () => {
    const mine = projectWithDecision(true);
    const returned = structuredClone(mine);
    returned.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "reduce", rationale: "Tighter rationale." };
    const diff = reviewResponseDiff(mine, returned);
    expect(diff.decisions).toHaveLength(1);
    expect(diff.decisions[0].kind).toBe("changed");
  });
});

describe("applyReviewerDecisions", () => {
  it("adopts decisions verbatim — decisions only, never ratings — and is idempotent", () => {
    const mine = projectWithDecision(false);
    const returned = structuredClone(mine);
    returned.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "reduce", rationale: "Isolate the gateway." };
    const decidedPathId = pathIdOf(returned, 0);
    const adopted = applyReviewerDecisions(mine, returned, [decidedPathId, "missing-path"]);
    expect(adopted).toBe(1);
    const adoptedTreatment = mine.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment;
    expect(adoptedTreatment).toMatchObject({ option: "reduce", rationale: "Isolate the gateway." });
    // Ratings untouched: feasibility identical to the local record.
    expect(mine.items[0].assets[0].threatScenarios[0].attackPaths[0].feasibility).toEqual(FEAS(4));
    // Re-adopting the same decision changes nothing.
    expect(applyReviewerDecisions(mine, returned, [decidedPathId])).toBe(0);
    expect(mine.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment).toMatchObject({ option: "reduce" });
  });

  it("replaces the selected local treatment with the returned treatment", () => {
    const mine = projectWithDecision(true);
    const returned = structuredClone(mine);
    returned.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "retain", rationale: "Accepted residual." };
    applyReviewerDecisions(mine, returned, [pathIdOf(mine, 0)]);
    expect(mine.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment).toMatchObject({ option: "retain" });
  });
});

describe("reviewing the basis of a returned decision", () => {
  it("shows the exact local and returned feasibility and residual ratings on the decision", () => {
    const current = projectWithDecision(true);
    const path = current.items[0].assets[0].threatScenarios[0].attackPaths[0];
    path.treatment!.residualImpact = IMPACT(1);
    const returned = structuredClone(current);
    const other = returned.items[0].assets[0].threatScenarios[0].attackPaths[0];
    other.feasibility.equipment = 2;
    other.treatment!.residualImpact!.privacy = 3;
    const diff = reviewResponseDiff(current, returned);
    expect(diff.decisions).toHaveLength(1);
    expect(diff.decisions[0].details).toEqual(expect.arrayContaining([
      expect.objectContaining({ group: "Attack path", field: "Feasibility › Equipment", before: "4", after: "2" }),
      expect.objectContaining({ group: "Treatment decision", field: "Residual Impact › Privacy", before: "0", after: "3" }),
    ]));
    expect(diff.decisions[0].basisChanged).toBe(true);
    expect(diff.otherChanges).toBeGreaterThan(0);
  });

  it("detects method and authorship differences even when the option and rationale are identical", () => {
    const current = projectWithDecision(true);
    const returned = structuredClone(current);
    current.feasibilityMethod = "max";
    returned.feasibilityMethod = "average";
    returned.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment!.decidedBy = "Workshop reviewer";
    const change = reviewResponseDiff(current, returned).decisions[0];
    expect(change.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ before: "max", after: "average" }),
      expect.objectContaining({ field: "Decided by", after: "Workshop reviewer" }),
    ]));
    expect(change.basisChanged).toBe(true);
  });

  it("flags a returned decision that removes recorded residual ratings even when its summary is identical", () => {
    const current = projectWithDecision(true);
    const returned = structuredClone(current);
    current.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment!.residualFeasibility = FEAS(1);
    const change = reviewResponseDiff(current, returned).decisions[0];
    expect(change.before).toBe(change.after);
    expect(change.basisChanged).toBe(false);
    expect(change.replacesResidualRatings).toBe(true);
    expect(change.residual).toEqual({ current: 2, proposed: null, currentRated: true, proposedRated: false });
  });

  it("previews the result on local evidence and the local matrix, including an unfinished assessment", () => {
    const current = projectWithDecision(true);
    const returned = structuredClone(current);
    current.riskModel = STRICT_RISK_MODEL;
    returned.feasibilityMethod = "average";
    const proposed = returned.items[0].assets[0].threatScenarios[0].attackPaths[0];
    proposed.treatment!.residualFeasibility = FEAS(1);
    expect(buildRiskRegister(returned, "average").find(row => row.target.id === proposed.id)?.residual).toBe(2);
    const change = reviewResponseDiff(current, returned).decisions[0];
    expect(change.replacesResidualRatings).toBe(false);
    expect(change.returnedResidual?.risk).toBe(2);
    expect(change.residual).toEqual({ current: null, proposed: 5, currentRated: false, proposedRated: true });
    const adopted = structuredClone(current);
    applyReviewerDecisions(adopted, returned, [proposed.id]);
    expect(buildRiskRegister(adopted, "average").find(row => row.target.id === proposed.id)?.residual).toBe(change.residual?.proposed);
    current.items[0].assets[0].threatScenarios[0].attackPaths[0].feasibility.equipment = null;
    const reopened = reviewResponseDiff(current, returned).decisions[0];
    expect(reopened.residual?.proposed).toBeNull();
    expect(reopened.returnedResidual?.risk).toBe(2);
    delete returned.feasibilityMethod;
    expect(reviewResponseDiff(current, returned, "max").decisions[0].returnedResidual).toEqual({ risk: null, note: "Feasibility method not recorded" });
  });

  it("flags a change to a recorded zero even when the calculated risk stays the same", () => {
    const current = projectWithDecision(true);
    current.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment!.residualImpact = IMPACT(3);
    const returned = structuredClone(current);
    returned.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment!.residualImpact!.privacy = 1;
    const change = reviewResponseDiff(current, returned).decisions[0];
    expect(change.replacesResidualRatings).toBe(true);
    expect(change.residual?.current).toBe(change.residual?.proposed);
  });

  it("identifies non-adoptable differences in their own copies, even with identical path names", () => {
    const current = projectWithDecision(true);
    const paths = current.items[0].assets[0].threatScenarios[0].attackPaths;
    const localOnly = makeAttackPath({ title: "Display label", treatment: { option: "reduce", rationale: "Local bench result" } });
    paths.push(localOnly);
    const returned = structuredClone(current);
    const returnedPaths = returned.items[0].assets[0].threatScenarios[0].attackPaths;
    delete returnedPaths[0].treatment;
    returnedPaths[1].treatment = { option: "share", rationale: " ", decidedBy: "Bench reviewer" };
    const incomingOnly = makeAttackPath({ title: localOnly.title, treatment: { option: "retain", rationale: "Returned bench result" } });
    returnedPaths[2] = incomingOnly;
    const diff = reviewResponseDiff(withRecordRefs(current), withRecordRefs(returned));
    expect(diff.decisions).toEqual([]);
    expect(diff.followUp).toHaveLength(4);
    expect(diff.followUp).toEqual(expect.arrayContaining([
      expect.objectContaining({ pathId: paths[0].id, reason: "local-decision-only", returned: expect.objectContaining({ decision: null }) }),
      expect.objectContaining({ pathId: paths[1].id, reason: "missing-rationale", returned: expect.objectContaining({ decidedBy: "Bench reviewer" }) }),
      expect.objectContaining({ pathId: localOnly.id, reason: "missing-returned-path", local: expect.objectContaining({ target: expect.objectContaining({ id: localOnly.id, ref: "AP-003" }) }), returned: null }),
      expect.objectContaining({ pathId: incomingOnly.id, reason: "missing-local-path", local: null, returned: expect.objectContaining({ target: expect.objectContaining({ id: incomingOnly.id, ref: "AP-003" }) }) }),
    ]));
    expect(applyReviewerDecisions(current, returned, diff.followUp.map(row => row.pathId))).toBe(0);
    expect(reviewResponseDiff(current, current).followUp).toEqual([]);
  });

  it("never offers to erase a local decision or adopt a blank rationale or a different project's decision", () => {
    const current = projectWithDecision(true);
    const returned = structuredClone(current);
    const [path, second] = returned.items[0].assets[0].threatScenarios[0].attackPaths;
    delete path.treatment;
    second.treatment = { option: "avoid", rationale: " " };
    expect(reviewResponseDiff(current, returned).decisions).toHaveLength(0);
    expect(applyReviewerDecisions(current, returned, [path.id, second.id])).toBe(0);
    returned.id = "another-project";
    second.treatment.rationale = "Reviewed scope";
    expect(applyReviewerDecisions(current, returned, [second.id])).toBe(0);
  });
});
