import { describe, expect, it } from "vitest";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { compareAssessmentBaseline } from "./assessment-changes";
import { applyReviewerDecisions, reviewResponseBaseline, reviewResponseDiff } from "./review-exchange";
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

  it("refuses a file from a different analysis", () => {
    const mine = projectWithDecision(true);
    const other = projectWithDecision(true);
    other.id = "different-analysis";
    expect(reviewResponseDiff(mine, other).error).toContain("different analysis");
  });

  it("fails digest verification when the snapshot is hand-edited after sealing", () => {
    const mine = projectWithDecision(true);
    const returned = structuredClone(mine);
    const baseline = reviewResponseBaseline(returned);
    baseline.snapshot.items[0].name = "tampered";
    const comparison = compareAssessmentBaseline(mine, baseline);
    expect(comparison.valid).toBe(false);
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
    expect(applyReviewerDecisions(mine, returned, [decidedPathId])).toBe(1);
    expect(mine.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment).toMatchObject({ option: "reduce" });
  });

  it("clears a local decision only when the reviewer's copy also differs — adopt replaces wholesale", () => {
    const mine = projectWithDecision(true);
    const returned = structuredClone(mine);
    returned.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "retain", rationale: "Accepted residual." };
    applyReviewerDecisions(mine, returned, [pathIdOf(mine, 0)]);
    expect(mine.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment).toMatchObject({ option: "retain" });
  });
});
