import { describe, expect, it } from "vitest";
import {
  newAttackPath, newDamage, asilOf, asilRank, assetMaxImpact, attackFeasibility, attackPathRisk, clamp, countByStride, damageAsil,
  generateReport, impactValue, isRiskAcceptable, isSafetyRelevant, projectReadiness, riskValue, summarizeProject,
  threatAsil, threatRisk, impactOptionLabel,
} from "./engine";
import { withRecordRefs } from "./record-refs";
import { functionalSafetyState, newHazardousEvent, safetyFingerprint } from "./safety";
import {
  FEAS, IMPACT, LENIENT_RISK_MODEL, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat, sealTestEvidence,
} from "./__fixtures__/project";
import type { FeasibilityMetrics, RiskModel } from "./types";

// Literal duplicate of DEFAULT_RISK_MATRIX in risk-model.ts. Rows = attack feasibility 1..5,
// columns = impact value 1..5. A change to the source must fail here.
const EXPECTED_RISK: number[][] = [
  [1, 1, 1, 2, 2],
  [1, 1, 2, 2, 3],
  [1, 2, 2, 3, 3],
  [2, 2, 3, 3, 4],
  [2, 3, 3, 4, 5],
];

describe("riskValue — the 5x5 ISO/SAE 21434 matrix", () => {
  for (let af = 1; af <= 5; af++) {
    for (let impact = 1; impact <= 5; impact++) {
      it(`AF ${af} x impact ${impact} = ${EXPECTED_RISK[af - 1][impact - 1]}`, () => {
        expect(riskValue(af, impact)).toBe(EXPECTED_RISK[af - 1][impact - 1]);
      });
    }
  }

  it("clamps inputs below 1 up to 1", () => {
    expect(riskValue(0, 0)).toBe(EXPECTED_RISK[0][0]);
    expect(riskValue(-4, -9)).toBe(EXPECTED_RISK[0][0]);
  });

  it("clamps inputs above 5 down to 5", () => {
    expect(riskValue(9, 9)).toBe(EXPECTED_RISK[4][4]);
  });

  it("rounds fractional inputs before indexing", () => {
    expect(riskValue(4.4, 5)).toBe(EXPECTED_RISK[3][4]);
    expect(riskValue(4.6, 5)).toBe(EXPECTED_RISK[4][4]);
  });
});

describe("clamp", () => {
  it("rounds to the nearest integer inside the bounds", () => {
    expect(clamp(2.4, 1, 5)).toBe(2);
    expect(clamp(2.5, 1, 5)).toBe(3);
  });

  it("respects the lower and upper bound", () => {
    expect(clamp(-10, 1, 5)).toBe(1);
    expect(clamp(10, 1, 5)).toBe(5);
  });
});

describe("impactValue", () => {
  it("waits for each initial rating and preserves an explicitly rated zero", () => {
    const draft = newDamage();
    expect(Object.values(draft.impact)).toEqual([null, null, null, null]);
    draft.impact = { safety: 0, financial: 0, operational: 0, privacy: null };
    const assessed = makeDamage({ id: "rated", impact: IMPACT(2) });
    const asset = makeAsset({ damageScenarios: [assessed, draft] });
    const path = makeAttackPath({ feasibility: FEAS(4) });
    expect(impactValue(draft.impact)).toBeNull();
    expect(attackPathRisk(asset, path, "max")).toBeNull();
    expect(attackPathRisk(asset, { ...path, damageScenarioId: draft.id }, "max")).toBeNull();
    expect(attackPathRisk(asset, { ...path, damageScenarioId: assessed.id }, "max")).toBe(3);
    draft.impact.privacy = 0;
    expect(impactValue(draft.impact)).toBe(1);
    expect(attackPathRisk(asset, { ...path, damageScenarioId: draft.id }, "max")).toBe(2);
  });

  it("is the highest category plus one, so 0..4 maps to 1..5", () => {
    expect(impactValue({ safety: 0, financial: 0, operational: 0, privacy: 0 })).toBe(1);
    expect(impactValue({ safety: 4, financial: 0, operational: 0, privacy: 0 })).toBe(5);
  });

  it("takes the maximum across all four categories, not the sum", () => {
    expect(impactValue({ safety: 0, financial: 3, operational: 1, privacy: 2 })).toBe(4);
    expect(impactValue({ safety: 3, financial: 3, operational: 3, privacy: 3 })).toBe(4);
  });

  it("clamps a category above 4", () => {
    expect(impactValue({ safety: 9, financial: 0, operational: 0, privacy: 0 })).toBe(5);
  });
});

describe("attackFeasibility", () => {
  it("leaves a new path unrated until the engineer supplies all five factors", () => {
    const path = newAttackPath();
    expect(Object.values(path.feasibility)).toEqual([null, null, null, null, null]);
    expect(attackFeasibility(path.feasibility, "max")).toBeNull();
    expect(attackFeasibility({ ...FEAS(5), equipment: null }, "average")).toBeNull();
  });

  it("max method returns the highest metric", () => {
    expect(attackFeasibility({ ...FEAS(1), equipment: 5 }, "max")).toBe(5);
  });

  it("average method returns the rounded mean", () => {
    expect(attackFeasibility(FEAS(3), "average")).toBe(3);
    // (1+1+1+1+5)/5 = 1.8 -> 2
    expect(attackFeasibility({ ...FEAS(1), equipment: 5 }, "average")).toBe(2);
    // (4+4+4+4+5)/5 = 4.2 -> 4
    expect(attackFeasibility({ ...FEAS(4), equipment: 5 }, "average")).toBe(4);
  });

  it("average clamps into 1..5", () => {
    expect(attackFeasibility(FEAS(0), "average")).toBe(1);
    expect(attackFeasibility(FEAS(9), "average")).toBe(5);
  });

  it("max clamps into 1..5 the same way average does", () => {
    // A stored out-of-range metric must not leak into report/UI display through the max
    // method: both branches clamp, riskValue's own clamp stays as the downstream backstop.
    expect(attackFeasibility(FEAS(9), "max")).toBe(5);
    expect(attackFeasibility(FEAS(0), "max")).toBe(1);
    expect(riskValue(attackFeasibility(FEAS(9), "max"), 5)).toBe(EXPECTED_RISK[4][4]);
  });
});

describe("isRiskAcceptable", () => {
  it("accepts 1 and 2, rejects 3 and above", () => {
    expect(isRiskAcceptable(1)).toBe(true);
    expect(isRiskAcceptable(2)).toBe(true);
    expect(isRiskAcceptable(3)).toBe(false);
    expect(isRiskAcceptable(5)).toBe(false);
  });
});

describe("assetMaxImpact", () => {
  it("returns 1 when the asset has no damage scenarios", () => {
    expect(assetMaxImpact(makeAsset({ damageScenarios: [] }))).toBe(1);
  });

  it("returns the highest impact value across damage scenarios", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(1) }), makeDamage({ impact: IMPACT(3) })],
    });
    expect(assetMaxImpact(asset)).toBe(4);
  });
});

describe("attackPathRisk", () => {
  it("uses the linked damage scenario's impact when the path declares one", () => {
    const low = makeDamage({ impact: IMPACT(0) });
    const high = makeDamage({ impact: IMPACT(4) });
    const asset = makeAsset({ damageScenarios: [low, high] });
    const path = makeAttackPath({ feasibility: FEAS(5), damageScenarioId: low.id });
    // AF 5, impact 1 -> EXPECTED_RISK[4][0]
    expect(attackPathRisk(asset, path, "max")).toBe(EXPECTED_RISK[4][0]);
  });

  it("falls back to the asset's worst impact when no damage scenario is linked", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(0) }), makeDamage({ impact: IMPACT(4) })],
    });
    const path = makeAttackPath({ feasibility: FEAS(5) });
    expect(attackPathRisk(asset, path, "max")).toBe(EXPECTED_RISK[4][4]);
  });

  it("uses the equipment column when max is the chosen method", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({ feasibility: { ...FEAS(1), equipment: 5 } });
    expect(attackPathRisk(asset, path, "max")).toBe(EXPECTED_RISK[4][4]);
  });
});

describe("threatRisk", () => {
  it("returns unassessed for a threat with no attack paths", () => {
    expect(threatRisk(makeAsset(), makeThreat({ attackPaths: [] }), "max")).toBeNull();
  });

  it("returns the worst risk across the threat's attack paths", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const threat = makeThreat({
      attackPaths: [makeAttackPath({ feasibility: FEAS(1) }), makeAttackPath({ feasibility: FEAS(5) })],
    });
    expect(threatRisk(asset, threat, "max")).toBe(EXPECTED_RISK[4][4]);
  });
});

// Literal duplicate of ASIL_TABLE in engine.ts, indexed [S-1][C-1][E-1].
const EXPECTED_ASIL: string[][][] = [
  [["QM", "QM", "QM", "QM"], ["QM", "QM", "QM", "A"], ["QM", "QM", "A", "B"]],
  [["QM", "QM", "QM", "A"], ["QM", "QM", "A", "B"], ["QM", "A", "B", "C"]],
  [["QM", "QM", "A", "B"], ["QM", "A", "B", "C"], ["A", "B", "C", "D"]],
];

describe("asilOf — the ISO 26262 ASIL determination table", () => {
  for (let s = 1; s <= 3; s++) {
    for (let c = 1; c <= 3; c++) {
      for (let e = 1; e <= 4; e++) {
        const expected = EXPECTED_ASIL[s - 1][c - 1][e - 1];
        it(`S${s} E${e} C${c} = ${expected}`, () => {
          expect(asilOf(s, e, c)).toBe(expected);
        });
      }
    }
  }

  it("returns QM when severity, exposure or controllability is zero", () => {
    expect(asilOf(0, 4, 3)).toBe("QM");
    expect(asilOf(3, 0, 3)).toBe("QM");
    expect(asilOf(3, 4, 0)).toBe("QM");
  });

  it("clamps out-of-range inputs into the table", () => {
    expect(asilOf(9, 9, 9)).toBe("D");
  });

  it("gives ASIL D only for S3 E4 C3", () => {
    const combos: string[] = [];
    for (let s = 1; s <= 3; s++)
      for (let e = 1; e <= 4; e++)
        for (let c = 1; c <= 3; c++)
          if (asilOf(s, e, c) === "D") combos.push(`S${s}E${e}C${c}`);
    expect(combos).toEqual(["S3E4C3"]);
  });
});

describe("asilRank", () => {
  it("orders QM below A below B below C below D", () => {
    const ranks = (["QM", "A", "B", "C", "D"] as const).map((a) => asilRank(a));
    expect(ranks).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("damageAsil", () => {
  it("is undefined when the damage scenario carries no HARA rating", () => {
    expect(damageAsil(makeDamage())).toBeUndefined();
  });

  it("derives the ASIL from the HARA rating", () => {
    const damage = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    expect(damageAsil(damage)).toBe("D");
  });
});

describe("threatAsil", () => {
  it("is undefined when no damage scenario has a HARA rating", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage()] });
    expect(threatAsil(asset, makeThreat())).toBeUndefined();
  });

  it("uses only the damage scenarios its attack paths link to", () => {
    const lowDamage = makeDamage({ hara: { severity: 1, exposure: 1, controllability: 1 } });
    const highDamage = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    const asset = makeAsset({ damageScenarios: [lowDamage, highDamage] });
    const threat = makeThreat({ attackPaths: [makeAttackPath({ damageScenarioId: lowDamage.id })] });
    expect(threatAsil(asset, threat)).toBe("QM");
  });

  it("falls back to every asset damage scenario when no path declares a link", () => {
    const lowDamage = makeDamage({ hara: { severity: 1, exposure: 1, controllability: 1 } });
    const highDamage = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    const asset = makeAsset({ damageScenarios: [lowDamage, highDamage] });
    const threat = makeThreat({ attackPaths: [makeAttackPath()] });
    expect(threatAsil(asset, threat)).toBe("D");
  });

  it("picks the highest ASIL among the linked scenarios", () => {
    const b = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 1 } });
    const d = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    const asset = makeAsset({ damageScenarios: [b, d] });
    const threat = makeThreat({
      attackPaths: [makeAttackPath({ damageScenarioId: b.id }), makeAttackPath({ damageScenarioId: d.id })],
    });
    expect(threatAsil(asset, threat)).toBe("D");
  });
});

describe("isSafetyRelevant", () => {
  it("is true only for ASIL C and D", () => {
    expect(isSafetyRelevant("QM")).toBe(false);
    expect(isSafetyRelevant("A")).toBe(false);
    expect(isSafetyRelevant("B")).toBe(false);
    expect(isSafetyRelevant("C")).toBe(true);
    expect(isSafetyRelevant("D")).toBe(true);
  });

  it("is false when the ASIL is undefined", () => {
    expect(isSafetyRelevant(undefined)).toBe(false);
  });
});

describe("summarizeProject", () => {
  it("counts an empty project as all zeroes", () => {
    const summary = summarizeProject(makeProject({ items: [] }), "max");
    expect(summary.itemCount).toBe(0);
    expect(summary.assetCount).toBe(0);
    expect(summary.threatCount).toBe(0);
    expect(summary.attackPathCount).toBe(0);
  });

  it("counts distinct registry controls across the tree, not the links pointing at them", () => {
    const project = makeProject({
      controls: [makeControl({ id: "c1", status: "implemented" }), makeControl({ id: "c2" })],
      items: [
        makeItem({
          assets: [
            makeAsset({
              damageScenarios: [makeDamage({ impact: IMPACT(4) })],
              threatScenarios: [
                makeThreat({ attackPaths: [makeAttackPath(), makeAttackPath()], controlLinks: [makeControlLink({ controlId: "c1" })] }),
                makeThreat({ controlLinks: [makeControlLink({ controlId: "c1" }), makeControlLink({ controlId: "c2" })] }),
              ],
            }),
            makeAsset(),
          ],
        }),
      ],
    });
    const summary = summarizeProject(project, "max");
    expect(summary.itemCount).toBe(1);
    expect(summary.assetCount).toBe(2);
    expect(summary.threatCount).toBe(2);
    expect(summary.attackPathCount).toBe(2);
    // Two threats both link c1 (three links total across the tree), but only two distinct
    // registry controls exist -- the count must not double-count a control shared this way.
    expect(summary.controlCount).toBe(2);
    expect(summary.implementedControlCount).toBe(1);
  });

  it("buckets threats into riskCounts by their computed risk value", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
        })],
      })],
    });
    // AF 5, impact 5 -> risk 5
    expect(summarizeProject(project, "max").riskCounts[5]).toBe(1);
  });

  it("rates under the project's stored method even when the caller passes a different fallback", () => {
    // The per-project contract: a stored `feasibilityMethod` is the
    // analysis's own choice, and the `method` argument is only a fallback for
    // projects that predate the field. Lopsided grid (5,1,1,1,1): max -> AF 5
    // -> risk 5; average -> AF 2 -> risk 3. A device passing its own default
    // must not re-rate an analysis that stores the other method.
    const lopsided = { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    const project = makeProject({
      feasibilityMethod: "max",
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: lopsided })] })],
        })],
      })],
    });
    expect(summarizeProject(project, "average").riskCounts[5]).toBe(1);
    expect(summarizeProject({ ...project, feasibilityMethod: "average" }, "max").riskCounts[5] ?? 0).toBe(0);
  });

  it("surfaces the worst threats with their asset name", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          name: "Central Gateway",
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            title: "Firmware tampering",
            attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
          })],
        })],
      })],
    });
    const worst = summarizeProject(project, "max").worst;
    expect(worst.length).toBeGreaterThan(0);
    expect(worst[0].assetName).toBe("Central Gateway");
    expect(worst[0].threatTitle).toBe("Firmware tampering");
    expect(worst[0].risk).toBe(5);
  });
});

describe("projectReadiness", () => {
  it("scores an empty project at zero and reports every step incomplete", () => {
    const readiness = projectReadiness(makeProject({ items: [] }), "max");
    expect(readiness.score).toBe(0);
    // ReadinessStep has `complete`, not `done` — see task-3 brief correction 1.
    expect(readiness.steps.every((step) => !step.complete)).toBe(true);
  });

  it("counts unmitigated high and critical threats as open treatment gaps", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
        })],
      })],
    });
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(1);
  });

  it("closes the treatment gap once a control exists", () => {
    const project = makeProject({
      controls: [makeControl({ id: "c1", title: "Secure boot with rollback protection" })],
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
            controlLinks: [makeControlLink({ controlId: "c1" })],
          })],
        })],
      })],
    });
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(0);
  });

  it("produces a score between 0 and 100", () => {
    const score = projectReadiness(makeProject(), "max").score;
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("does not change the pre-existing controls-coverage 'treatment' step's semantics or values", () => {
    // Guard against Task 2 accidentally repurposing the existing gate instead of adding
    // a new one: same project as "closes the treatment gap once a mitigation exists"
    // above, checked against the exact pre-task-2 step values.
    const project = makeProject({
      controls: [makeControl({ id: "c1", title: "Secure boot with rollback protection" })],
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
            controlLinks: [makeControlLink({ controlId: "c1" })],
          })],
        })],
      })],
    });
    const step = projectReadiness(project, "max").steps.find((s) => s.id === "treatment");
    expect(step?.progress).toBe(1);
    expect(step?.complete).toBe(true);
  });

  // MINOR 4: the treatment gate's population is `!isRiskAcceptable(...)`, not a
  // re-derived `> 2`. Every test above uses risk 1 or risk 5 -- never 2 or 3 --
  // so the threshold itself was never pinned here: moving isRiskAcceptable to
  // `r <= 3` left this step selecting the old population with the entire suite
  // green (11 tests failed, none of them a readiness treatment-gate test).
  // These two straddle the boundary, so the gate now moves with the function
  // the rest of the same gate family (treatmentSummary, treatmentDecisionRows,
  // reportReadiness.highWithoutTreatment, TreatmentPanel) already calls.
  it("counts a threat exactly one above the acceptable threshold as an open gap", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })], // impactValue = 5
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(2) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    // AF 2, impact 5 -> RISK_MATRIX[1][4] = 3, the first value isRiskAcceptable rejects.
    expect(threatRisk(asset, asset.threatScenarios[0], "max")).toBe(3);
    expect(isRiskAcceptable(3)).toBe(false);

    const readiness = projectReadiness(project, "max");
    expect(readiness.openTreatmentCount).toBe(1);
    expect(readiness.steps.find((s) => s.id === "treatment")?.complete).toBe(false);
  });

  it("does not count a threat landing exactly on the acceptable threshold", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(3) })], // impactValue = 4
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    // AF 1, impact 4 -> RISK_MATRIX[0][3] = 2, the highest value isRiskAcceptable accepts.
    expect(threatRisk(asset, asset.threatScenarios[0], "max")).toBe(2);
    expect(isRiskAcceptable(2)).toBe(true);

    const readiness = projectReadiness(project, "max");
    expect(readiness.openTreatmentCount).toBe(0);
    // Nothing requires treatment, and there is a threat scenario, so the step
    // reads complete -- an off-by-one in either direction changes this pair.
    expect(readiness.steps.find((s) => s.id === "treatment")?.complete).toBe(true);
  });
});

describe("projectReadiness — treatmentDecision step", () => {
  it("adds a 'treatmentDecision' step distinct from the existing 'treatment' step", () => {
    const ids = projectReadiness(makeProject(), "max").steps.map((s) => s.id);
    expect(ids).toContain("treatmentDecision");
    expect(ids).toContain("treatment");
  });

  it("is incomplete when a high-risk attack path carries no recorded treatment decision", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
            controlLinks: [makeControlLink({ controlId: "c1" })],
          })],
        })],
      })],
      controls: [makeControl({ id: "c1", title: "Secure boot with rollback protection" })],
    });
    const step = projectReadiness(project, "max").steps.find((s) => s.id === "treatmentDecision");
    // Controls exist (linked above), so the pre-existing 'treatment' step would be
    // complete here — but no decision is recorded, so this new step must not be.
    expect(step?.complete).toBe(false);
  });

  it("is complete once the high-risk attack path carries a recorded, non-blank decision", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            attackPaths: [makeAttackPath({
              feasibility: FEAS(5),
              treatment: { option: "retain", rationale: "Accepted by the OEM security board." },
            })],
          })],
        })],
      })],
    });
    const step = projectReadiness(project, "max").steps.find((s) => s.id === "treatmentDecision");
    expect(step?.complete).toBe(true);
  });
});

describe("projectReadiness — readiness policy", () => {
  // Same fixture as "closes the treatment gap once a control exists" above: one proposed
  // control, one threat requiring treatment.
  const treatmentGapProject = () => makeProject({
    controls: [makeControl({ id: "c1", title: "Secure boot with rollback protection" })],
    items: [makeItem({
      assets: [makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({
          attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
          controlLinks: [makeControlLink({ controlId: "c1" })],
        })],
      })],
    })],
  });

  it("counts the gap open under the strict policy while the control is only proposed, with the strict step hint", () => {
    const project = { ...treatmentGapProject(), readinessPolicy: { treatment: "verified" as const } };
    const readiness = projectReadiness(project, "max");
    expect(readiness.openTreatmentCount).toBe(1);
    expect(readiness.steps.find((s) => s.id === "treatment")?.detail)
      .toBe("Verify a control with passing evidence for every risk requiring treatment.");
  });

  it("closes the gap once the control is verified with a passing evidence record", () => {
    const project = treatmentGapProject();
    project.readinessPolicy = { treatment: "verified" };
    project.controls![0].status = "verified";
    project.continuousAssurance = {
      schemaVersion: 2, components: [], vulnerabilities: [], vexStatements: [],
      testEvidence: [sealTestEvidence({
        id: "evidence_1", title: "Bench test", type: "integration", outcome: "passed",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["c1"],
      })],
      changeImpacts: [], knowledgeRevisions: [], knowledgeApplications: [], importRecords: [],
      monitors: [], monitorRuns: [], monitorFindings: [], integrations: [], integrationSyncs: [], auditLog: [],
    };
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(0);
  });

  it("keeps the default project's treatment step detail at the default hint", () => {
    const detail = projectReadiness(makeProject(), "max").steps.find((s) => s.id === "treatment")?.detail;
    expect(detail).toBe("Add controls for every risk requiring treatment.");
  });
});

describe("generateReport — readiness policy", () => {
  const treatmentGapProject = () => makeProject({
    controls: [makeControl({ id: "c1", title: "Secure boot with rollback protection" })],
    items: [makeItem({
      assets: [makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({
          attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
          controlLinks: [makeControlLink({ controlId: "c1" })],
        })],
      })],
    })],
  });

  it("appends the verified-with-evidence tally to the treatment line and prints the strict methodology line", () => {
    const project = { ...treatmentGapProject(), readinessPolicy: { treatment: "verified" as const } };
    const md = generateReport(project, "max");
    expect(md).toContain("controls defined (1, 0 implemented, 0 verified with evidence)");
    expect(md).toContain("Readiness policy: A verified control with passing evidence.");
  });

  it("numbers asset headings under their item, matching the Word export (3.1.1)", () => {
    const md = generateReport(makeProject({ items: [makeItem({ assets: [makeAsset({ name: "Gateway" })] })] }), "max");
    expect(md).toContain("#### 3.1.1 Asset: Gateway");
  });

  it("omits the verified-with-evidence tally and prints the default methodology line", () => {
    const md = generateReport(treatmentGapProject(), "max");
    expect(md).toContain("controls defined (1, 0 implemented)");
    expect(md).not.toContain("verified with evidence");
    expect(md).toContain("Readiness policy: Any active control.");
  });
});

describe("countByStride", () => {
  it("returns a zero count for every STRIDE category on an empty project", () => {
    const counts = countByStride(makeProject({ items: [] }));
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
  });

  it("counts threats under their declared STRIDE category", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          threatScenarios: [
            makeThreat({ stride: "spoofing" }), makeThreat({ stride: "spoofing" }), makeThreat({ stride: "tampering" }),
          ],
        })],
      })],
    });
    const counts = countByStride(project);
    expect(counts.spoofing).toBe(2);
    expect(counts.tampering).toBe(1);
    expect(counts.repudiation).toBe(0);
  });
});

/**
 * The feasibility method now drives real risk, not just a displayed number.
 *
 * Every other test in this suite passes an explicit "max", which is deliberate: those
 * expectations were written against max and keeping them there proves the threading
 * change was behaviour-preserving. The cost is that nothing else in the suite exercises
 * "average" through the risk functions at all, so without this block the entire point of
 * the change is unpinned -- reverting `attackPathRisk` to a hardcoded "max" would leave
 * the suite green.
 */
describe("feasibility method drives risk", () => {
  // Uniform metrics make max and average agree, so they cannot tell the methods apart.
  // This grid is deliberately lopsided: max = 5, mean = 9/5 = 1.8, which clamp rounds to 2.
  const LOPSIDED: FeasibilityMetrics = {
    elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1,
  };

  it("attackFeasibility separates the two methods on a lopsided grid", () => {
    expect(attackFeasibility(LOPSIDED, "max")).toBe(5);
    expect(attackFeasibility(LOPSIDED, "average")).toBe(2);
  });

  it("attackPathRisk carries the method through to the risk value", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: { safety: 3, financial: 0, operational: 0, privacy: 0 } })] });
    const path = makeAttackPath({ feasibility: LOPSIDED });
    const high = attackPathRisk(asset, path, "max");
    const low = attackPathRisk(asset, path, "average");
    // Not just "different": the max reading must be the more pessimistic one, because on
    // this scale 5 = easiest to mount = highest risk.
    expect(high).toBeGreaterThan(low!);
    expect(high).toBe(riskValue(5, 4));
    expect(low).toBe(riskValue(2, 4));
  });

  it("threatRisk carries the method through its worst-path aggregation", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: { safety: 3, financial: 0, operational: 0, privacy: 0 } })] });
    const threat = makeThreat({ attackPaths: [makeAttackPath({ feasibility: LOPSIDED })] });
    expect(threatRisk(asset, threat, "max")).toBeGreaterThan(threatRisk(asset, threat, "average")!);
  });

  it("averaging discriminates where max saturates", () => {
    // The concrete reason for the default. Three paths that max rates identically at 5,
    // and that averaging separates -- so under max they are indistinguishable for
    // prioritisation, which is what the 5x5 matrix exists to provide.
    const grids: FeasibilityMetrics[] = [
      { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 },
      { elapsedTime: 5, specialistExpertise: 3, knowledge: 3, windowOfOpportunity: 3, equipment: 3 },
      { elapsedTime: 5, specialistExpertise: 5, knowledge: 5, windowOfOpportunity: 5, equipment: 5 },
    ];
    expect(grids.map((g) => attackFeasibility(g, "max"))).toEqual([5, 5, 5]);
    expect(grids.map((g) => attackFeasibility(g, "average"))).toEqual([2, 3, 5]);
  });
});

describe("generateReport references and rationale", () => {
  it("numbers records by reference and prints rationale columns", () => {
    const path = makeAttackPath({ title: "Debug port", feasibility: FEAS(4), feasibilityRationale: "Bench access" });
    const damage = makeDamage({ title: "Loss of routing", impact: IMPACT(3), impactRationale: "Blocks safety traffic" });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Bypass", attackPaths: [path] })] })] })] }));
    const md = generateReport(project, "max");
    expect(md).toContain("| Ref | Scenario | S | F | O | P | Impact value | ASIL | Rationale |");
    expect(md).toContain("| DS-001 | Loss of routing | 3 | 0 | 0 | 0 | 4 | — | Blocks safety traffic |");
    expect(md).toContain("**TS-001: Bypass**");
    expect(md).toContain("| Ref | Attack path | Vector | ET | SE | KI | WO | EQ | AF | Impact | Risk | Rationale |");
    expect(md).toContain("| AP-001 | Debug port |");
    expect(md).toContain("| Bench access |");
  });

  it("prints a dash for a missing rationale and never fails without a reference map", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ title: "D" })], threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ title: "P" })] })] })] })] });
    const md = generateReport(project, "max");
    expect(md).toContain("| — | D |");
    expect(md).toContain("| — | P |");
    // Full rows, so the trailing Rationale cell's "—" (not just the leading Ref
    // cell's) is actually proven: makeDamage's default impact is IMPACT(0) (impact
    // value 1, no ASIL) and makeAttackPath defaults to FEAS(3) over "adjacent network".
    expect(md).toContain("| — | D | 0 | 0 | 0 | 0 | 1 | — | — |");
    expect(md).toContain("| — | P | adjacent network | 3 | 3 | 3 | 3 | 3 | 3 | 1 (asset maximum) | **1** | — |");
  });

  it("prints the impact and feasibility of the path that produces the max risk, not the asset max or the first path", () => {
    // Path 1 is the most feasible (AF 5) but its damage scenario is negligible (impact 1) →
    // risk 2. Path 2 is harder (AF 3) but lands on a worse damage scenario (impact 4) →
    // risk 3, the threat's max. The asset also carries an unlinked top damage scenario
    // (impact 5), so the old row printed Impact 5 / Feasibility 5 next to Risk 3 — values
    // from three different paths that never combine into the shown risk.
    const negligible = makeDamage({ id: "d-negligible", impact: IMPACT(0) });
    const severe = makeDamage({ id: "d-severe", impact: IMPACT(3) });
    const top = makeDamage({ id: "d-top", impact: IMPACT(4) });
    const path1 = makeAttackPath({ title: "Easy but harmless", feasibility: FEAS(5), damageScenarioId: "d-negligible" });
    const path2 = makeAttackPath({ title: "Harder but severe", feasibility: FEAS(3), damageScenarioId: "d-severe" });
    const project = makeProject({
      items: [makeItem({ name: "Body domain", assets: [makeAsset({
        name: "Gateway",
        damageScenarios: [negligible, severe, top],
        threatScenarios: [makeThreat({ title: "Spoofed frames", attackPaths: [path1, path2] })],
      })] })],
    });
    const md = generateReport(project, "max");
    expect(md).toContain("| Body domain | Gateway | Spoofed frames | 4 | 3 | **3** |");
  });

  it("prints dashes for impact and feasibility when the threat is unassessed", () => {
    const project = makeProject({ items: [makeItem({ name: "Body domain", assets: [makeAsset({ name: "Gateway", threatScenarios: [makeThreat({ title: "Spoofed frames", attackPaths: [] })] })] })] });
    const md = generateReport(project, "max");
    expect(md).toContain("| Body domain | Gateway | Spoofed frames | — | — | **Needs assessment** |");
  });
});

describe("control status semantics", () => {
  it("counts a threat as treated only when it has a non-rejected control", () => {
    const high = makeAttackPath({ feasibility: FEAS(5) });
    const rejectedOnly = makeThreat({ attackPaths: [high], controlLinks: [makeControlLink({ controlId: "c-rejected" })] });
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [rejectedOnly] });
    const project = makeProject({
      controls: [makeControl({ id: "c-rejected", status: "rejected" }), makeControl({ id: "c-implemented", status: "implemented" })],
      items: [makeItem({ assets: [asset] })],
    });
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(1);
    rejectedOnly.controlLinks!.push(makeControlLink({ controlId: "c-implemented" }));
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(0);
  });

  it("reports implemented and verified controls in the summary", () => {
    const threat = makeThreat({ controlLinks: [
      makeControlLink({ controlId: "c1" }), makeControlLink({ controlId: "c2" }), makeControlLink({ controlId: "c3" }),
    ] });
    const project = makeProject({
      controls: [makeControl({ id: "c1", status: "implemented" }), makeControl({ id: "c2", status: "verified" }), makeControl({ id: "c3", status: "proposed" })],
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })],
    });
    const summary = summarizeProject(project, "max");
    expect(summary.controlCount).toBe(3);
    expect(summary.implementedControlCount).toBe(2);
  });

  it("prints control references, status and owner in the Markdown report", () => {
    const threat = makeThreat({ title: "Bypass", controlLinks: [makeControlLink({ controlId: "ctl-1" }), makeControlLink({ controlId: "ctl-2" })] });
    const project = withRecordRefs(makeProject({
      controls: [
        makeControl({ id: "ctl-1", title: "Deny-by-default firewall", status: "implemented", owner: "Platform team" }),
        makeControl({ id: "ctl-2", title: "Audit logging" }),
      ],
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })],
    }));
    const md = generateReport(project, "max");
    expect(md).toContain("_Controls:_");
    expect(md).toContain("- [MT-001] Deny-by-default firewall — Implemented · Platform team");
    expect(md).toContain("- [MT-002] Audit logging — Proposed");
  });

  it("appends an evidence summary to a control's Markdown line when it has a passing record, and omits it otherwise", () => {
    const threat = makeThreat({ title: "Bypass", controlLinks: [makeControlLink({ controlId: "ctl-1" }), makeControlLink({ controlId: "ctl-2" })] });
    const project = withRecordRefs(makeProject({
      controls: [
        makeControl({ id: "ctl-1", title: "Deny-by-default firewall", status: "implemented", owner: "Platform team" }),
        makeControl({ id: "ctl-2", title: "Audit logging" }),
      ],
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })],
    }));
    project.continuousAssurance = {
      schemaVersion: 2, components: [], vulnerabilities: [], vexStatements: [],
      testEvidence: [sealTestEvidence({
        id: "evidence_1", title: "Pen test", type: "penetration", outcome: "passed",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["ctl-1"],
      })],
      changeImpacts: [], knowledgeRevisions: [], knowledgeApplications: [], importRecords: [],
      monitors: [], monitorRuns: [], monitorFindings: [], integrations: [], integrationSyncs: [], auditLog: [],
    };
    const md = generateReport(project, "max");
    expect(md).toContain("- [MT-001] Deny-by-default firewall — Implemented · Platform team · evidence: 1 · Passed");
    expect(md).toContain("- [MT-002] Audit logging — Proposed");
    expect(md).not.toContain("Audit logging — Proposed · evidence:");
  });

  it("prints the treatment section's control count and implemented tally, or the no-controls warning", () => {
    const withControls = makeThreat({
      title: "Bypass A",
      attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
      controlLinks: [makeControlLink({ controlId: "ctl-imp" }), makeControlLink({ controlId: "ctl-proposed" })],
    });
    const withoutControls = makeThreat({ title: "Bypass B", attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] });
    const project = makeProject({
      controls: [makeControl({ id: "ctl-imp", status: "implemented" }), makeControl({ id: "ctl-proposed", status: "proposed" })],
      items: [makeItem({ assets: [makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [withControls, withoutControls],
      })] })],
    });
    const md = generateReport(project, "max");
    expect(md).toContain("controls defined (2, 1 implemented)");
    expect(md).toContain("⚠ no controls");
  });
});

describe("custom risk model", () => {
  // Steeper than the default in every cell, and acceptable only at 1.
  const strict: RiskModel = { matrix: [[1, 2, 3, 4, 5], [2, 2, 3, 4, 5], [3, 3, 3, 4, 5], [4, 4, 4, 4, 5], [5, 5, 5, 5, 5]], acceptableMax: 1 };
  // `strict`'s matrix with a threshold of 4: the only model here whose acceptable maximum is
  // neither the default's 2 nor a value that leaves every record open, so it is what pins the
  // two "everything is acceptable" sentences to the project's threshold rather than to 2.
  const tolerant: RiskModel = { matrix: strict.matrix, acceptableMax: 4 };
  // Gentler than the default in every cell, at the default threshold: AF 5 x impact 5 is 2
  // here and 5 by default, so it separates the matrix from the threshold in the risk gates.
  const flat: RiskModel = { matrix: [[1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 2], [1, 1, 1, 2, 2]], acceptableMax: 2 };

  // AF 1 x impact 5: risk 2 by default, 5 under `strict` — unacceptable under both thresholds.
  const criticalAsset = () => makeAsset({
    name: "Telematics ECU",
    damageScenarios: [makeDamage({ impact: IMPACT(4) })],
    threatScenarios: [makeThreat({ title: "Rogue update", attackPaths: [makeAttackPath({ title: "Injected firmware", feasibility: FEAS(1) })] })],
  });
  // AF 1 x impact 2: risk 1 by default, 2 under `strict`. It straddles the thresholds —
  // acceptable at the default's 2, open at `strict`'s 1 — which is what pins
  // `isRiskAcceptable`'s model separately from the matrix: with the same records rated
  // unacceptable under both models, reading the threshold from the default would go unnoticed.
  const borderAsset = () => makeAsset({
    name: "Fleet telemetry",
    damageScenarios: [makeDamage({ impact: IMPACT(1) })],
    threatScenarios: [makeThreat({ title: "Passive tracking", attackPaths: [makeAttackPath({ title: "Sniffed link", feasibility: FEAS(1) })] })],
  });
  // AF 5 x impact 5: risk 5 by default, 2 under `flat` — the mirror case, pinning the matrix
  // separately from the threshold.
  const worstCaseAsset = () => makeAsset({
    name: "Gateway",
    damageScenarios: [makeDamage({ impact: IMPACT(4) })],
    threatScenarios: [makeThreat({ title: "Cross-domain flood", attackPaths: [makeAttackPath({ title: "CAN injection", feasibility: FEAS(5) })] })],
  });
  const itemsWith = (...assets: ReturnType<typeof makeAsset>[]) => [makeItem({ name: "Connectivity", assets })];

  it("rates through the project's matrix and threshold", () => {
    expect(riskValue(1, 5)).toBe(2);
    expect(riskValue(1, 5, strict)).toBe(5);
    expect(isRiskAcceptable(2)).toBe(true);
    expect(isRiskAcceptable(2, strict)).toBe(false);
  });
  it("moves the treatment population and risk counts with the project's model", () => {
    const project = makeProject({ items: itemsWith(criticalAsset()) });
    expect(summarizeProject(project, "max").riskCounts[2]).toBe(1);
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(0);
    project.riskModel = strict;
    expect(summarizeProject(project, "max").riskCounts[5]).toBe(1);
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(1);
  });
  it("gates treatment on the project's threshold and matrix independently", () => {
    // Rated 2 by `strict`'s matrix, which `strict`'s threshold of 1 leaves open. Reading the
    // threshold from the default (2) would call it acceptable and count 0.
    expect(projectReadiness(makeProject({ items: itemsWith(borderAsset()), riskModel: strict }), "max").openTreatmentCount).toBe(1);
    // The mirror: `flat` rates it 2 and accepts it, while the default matrix rates it 5 and
    // `flat`'s own threshold would then leave it open.
    expect(projectReadiness(makeProject({ items: itemsWith(worstCaseAsset()), riskModel: flat }), "max").openTreatmentCount).toBe(0);
  });

  // One rated threat, deliberately: a project whose only asset has no threat scenarios walks
  // past sections 2, 3, 4 and the treatment table without evaluating a single risk, so the
  // report body's model threading would go unpinned and could be dropped with the suite green.
  const ratedItems = () => itemsWith(criticalAsset(), borderAsset());

  it("prints the project's matrix and threshold in the Markdown report", () => {
    const project = makeProject({ items: ratedItems(), riskModel: strict });
    const md = generateReport(project, "max");
    expect(md).toContain("| 1 | 1 | 2 | 3 | 4 | 5 |");
    expect(md).toContain("Values ≤ 1 are considered acceptable");
    expect(md).toContain("custom risk model");
    expect(generateReport(makeProject(), "max")).toContain("Values ≤ 2 are considered acceptable");
  });

  it("rates every section of the report body through the project's model", () => {
    // AF 1 x impact 5: risk 2 by default, 5 under `strict`.
    const md = generateReport(makeProject({ items: ratedItems(), riskModel: strict }), "max");
    // 2. Risk overview
    expect(md).toContain("| Connectivity | Telematics ECU | Rogue update | 5 | 1 | **5** |");
    expect(md).toContain("| Connectivity | Fleet telemetry | Passive tracking | 2 | 1 | **2** |");
    // 3. Item analysis — threat heading and attack path table
    expect(md).toContain("Rogue update** (STRIDE: Tampering) — risk value **5** (Critical, priority Critical)");
    expect(md).toContain("| Injected firmware | adjacent network | 1 | 1 | 1 | 1 | 1 | 1 | 5 (asset maximum) | **5** | — |");
    expect(md).toContain("| Sniffed link | adjacent network | 1 | 1 | 1 | 1 | 1 | 1 | 2 (asset maximum) | **2** | — |");
    // 4. Risk treatment — both are above `strict`'s acceptable max of 1, so both are open
    expect(md).toContain("- **Critical** Connectivity / Telematics ECU / Rogue update");
    expect(md).toContain("- **Low** Connectivity / Fleet telemetry / Passive tracking");
    expect(md).not.toContain("All assessed initial risks are within acceptable range");
    // 5. Risk treatment decisions
    expect(md).toContain("| Rogue update / Injected firmware | 5 | Undecided | No | — | — | — | Not rated |");
    expect(md).toContain("| Passive tracking / Sniffed link | 2 | Undecided | No | — | — | — | Not rated |");
    expect(md).not.toContain("No attack paths currently exceed the acceptable risk threshold");
  });

  it("rates the same records at the default when the project has no model", () => {
    const md = generateReport(makeProject({ items: ratedItems() }), "max");
    expect(md).toContain("| Connectivity | Telematics ECU | Rogue update | 5 | 1 | **2** |");
    expect(md).toContain("| Connectivity | Fleet telemetry | Passive tracking | 2 | 1 | **1** |");
    expect(md).toContain("Rogue update** (STRIDE: Tampering) — risk value **2** (Low, priority Low)");
    expect(md).toContain("| Injected firmware | adjacent network | 1 | 1 | 1 | 1 | 1 | 1 | 5 (asset maximum) | **2** | — |");
    expect(md).toContain("| Sniffed link | adjacent network | 1 | 1 | 1 | 1 | 1 | 1 | 2 (asset maximum) | **1** | — |");
    // Both are within the default's acceptable max of 2, so nothing is open and no
    // treatment decision is due.
    expect(md).not.toContain("- **Low** Connectivity / Telematics ECU / Rogue update");
    expect(md).not.toContain("- **None** Connectivity / Fleet telemetry / Passive tracking");
    expect(md).toContain("All assessed initial risks are within acceptable range (risk value ≤ 2).");
    expect(md).toContain("_No attack paths currently exceed the acceptable risk threshold (risk value ≤ 2)._");
  });

  it("quotes the project's own threshold when everything is acceptable", () => {
    // Rated 2 by `tolerant`'s matrix and accepted by its threshold of 4, so both sentences
    // print — and print 4, not the default 2 they used to hard-code.
    const md = generateReport(makeProject({ items: itemsWith(borderAsset()), riskModel: tolerant }), "max");
    expect(md).toContain("All assessed initial risks are within acceptable range (risk value ≤ 4).");
    expect(md).toContain("_No attack paths currently exceed the acceptable risk threshold (risk value ≤ 4)._");
  });

  // Pins the treatment table's residual-risk site specifically (generateReport's call to
  // `recordedResidualRisk`, engine.ts). Every other case in this describe block records no
  // `treatment` at all, so its residual column always reads "Not rated" and could not have
  // caught this site rating against the default regardless of the project's own model — the
  // exact gap Task 2 closed there.
  it("rates the treatment table's residual risk through the project's model, not the default", () => {
    const path = makeAttackPath({
      title: "Injected firmware",
      feasibility: FEAS(1),
      treatment: {
        option: "reduce",
        rationale: "Bench-verified partial mitigation.",
        residualFeasibility: FEAS(2),
      },
    });
    const asset = makeAsset({
      name: "Telematics ECU",
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ title: "Rogue update", attackPaths: [path] })],
    });
    const md = generateReport(makeProject({ items: itemsWith(asset), riskModel: strict }), "max");
    // Initial: AF 1 x impact 5 -> risk 5 under `strict` (row 1: [1, 2, 3, 4, 5]).
    // Residual: AF 2 (residualFeasibility) x impact 5 -> risk 5 under `strict` (row 2's last
    // cell) but risk 3 under the default (row 2: [1, 1, 2, 2, 3]) -- a call to
    // `recordedResidualRisk` that dropped the model argument would silently print the
    // default's 3 here instead of `strict`'s 5.
    expect(md).toContain("| Rogue update / Injected firmware | 5 | Reduce | Yes | Bench-verified partial mitigation. | — | — | 5 |");
    expect(md).not.toContain("| Rogue update / Injected firmware | 5 | Reduce | Yes | Bench-verified partial mitigation. | — | — | 3 |");
  });

  // The executive-summary blockquote used to gate on a fixed `riskCounts[5] + riskCounts[4]`
  // ("high or critical"), independent of the project's own model. `ACCEPTABLE_MAX_OPTIONS`
  // goes up to 4, so a project that raises its threshold to 4 makes a risk-4 scenario
  // acceptable -- the fixed band would still call it out as requiring treatment before
  // release, directly contradicting section 4's own (already model-derived) treatment list
  // two paragraphs later.
  it("does not claim a risk-4 scenario requires treatment once the project's threshold accepts it", () => {
    // AF 4 x impact 5 (IMPACT(4) => safety 4, impactValue 5): risk 4 under the default
    // matrix, which `LENIENT_RISK_MODEL` reuses -- and 4 is exactly its acceptableMax.
    const asset = makeAsset({
      name: "Gateway",
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ title: "Firmware rollback", attackPaths: [makeAttackPath({ title: "Update channel", feasibility: FEAS(4) })] })],
    });
    const md = generateReport(makeProject({ items: itemsWith(asset), riskModel: LENIENT_RISK_MODEL }), "max");
    expect(md).not.toContain("require risk treatment before release");
    expect(md).not.toContain("high or critical");
    expect(md).toContain("No threat scenario currently above the acceptable risk threshold (risk value > 4).");
  });

  it("quotes the default threshold in the empty-branch sentence when nothing is above it", () => {
    const md = generateReport(makeProject({ items: ratedItems() }), "max");
    expect(md).not.toContain("high or critical");
    expect(md).toContain("No threat scenario currently above the acceptable risk threshold (risk value > 2).");
  });
});

describe("generateReport handoff reliability", () => {
  it("always prints the effective status, even for a project that never opened Report Studio", () => {
    const project = makeProject();
    expect(project.reportStudio).toBeUndefined();
    expect(generateReport(project, "max")).toContain("**Status:** draft");
  });

  it("lets the project's stored feasibility method outrank the caller's device default", () => {
    // Metrics where max (5) and average (3) genuinely disagree, on an impact-5 damage
    // scenario: risk 5 under "max", 3 under "average". A device default of "average"
    // must not bend a project analysed with "max" — the exported row is the analysis's.
    const feasibility = { elapsedTime: 5, specialistExpertise: 5, knowledge: 1, windowOfOpportunity: 1, equipment: 1 } satisfies FeasibilityMetrics;
    const damage = makeDamage({ impact: IMPACT(4) });
    const threat = makeThreat({ title: "Firmware tamper", attackPaths: [makeAttackPath({ feasibility, damageScenarioId: damage.id })] });
    const asset = makeAsset({ name: "Gateway", damageScenarios: [damage], threatScenarios: [threat] });
    const project = makeProject({ feasibilityMethod: "max", items: [makeItem({ name: "Body domain", assets: [asset] })] });
    // Discrimination guard: if the two methods ever agree on these metrics again, this
    // test would pass for the wrong reason.
    expect(threatRisk(asset, threat, "average")).not.toBe(threatRisk(asset, threat, "max"));
    const md = generateReport(project, "average");
    expect(md).toContain("| Body domain | Gateway | Firmware tamper | 5 | 5 | **5** |");
    expect(md).toContain("**Attack feasibility method:** max of the five metrics");
  });

  it("hands over the complete treatment rationale and who decided, when", () => {
    // AF 4 x impact 5 -> risk 4, above the default threshold of 2: one decided path and
    // one undecided path both belong in the table.
    const damage = makeDamage({ impact: IMPACT(4) });
    const decided = makeAttackPath({
      title: "Spoof CAN frames",
      feasibility: FEAS(4),
      damageScenarioId: damage.id,
      treatment: {
        option: "reduce",
        rationale: "Signed frames remove the spoofing path; the gateway drops unsigned traffic.",
        decidedBy: "Ada | Safety team\nAda Lovelace",
        decidedAt: "2026-10-01T09:30:00.000Z",
      },
    });
    const undecided = makeAttackPath({ title: "Read flash", feasibility: FEAS(4), damageScenarioId: damage.id });
    const asset = makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Firmware tamper", attackPaths: [decided, undecided] })] });
    const md = generateReport(makeProject({ items: [makeItem({ assets: [asset] })] }), "max");
    expect(md).toContain("| Threat / attack path | Initial risk | Treatment | Decision recorded | Decision rationale | Decided by | Decided at | Residual risk |");
    // The decider carries a pipe and a newline: both must be escaped/flattened the way
    // titles and rationales are, or the cell splits the table row.
    expect(md).toContain("| Firmware tamper / Spoof CAN frames | 4 | Reduce | Yes | Signed frames remove the spoofing path; the gateway drops unsigned traffic. | Ada \\| Safety team Ada Lovelace | 2026-10-01T09:30:00.000Z | Not rated |");
    expect(md).toContain("| Firmware tamper / Read flash | 4 | Undecided | No | — | — | — | Not rated |");
  });

  it("renders incomplete HARA classifications as not rated, never a placeholder QM verdict", () => {
    const project = makeProject();
    const event = newHazardousEvent({ itemId: project.items[0].id, title: "Unintended braking" });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    // All ratings unset: dashes for the inputs, and the ASIL/goal cells must not borrow
    // the QM placeholder as if a verdict existed.
    let md = generateReport(project, "max");
    expect(md).toContain("| Unintended braking | — | — | — | **Not rated** | pending | Assessment required | None linked |");
    expect(md).not.toContain("Snull");
    // Mixed-null (severity selected, E/C unset) is still incomplete.
    event.classification.severity = 2;
    md = generateReport(project, "max");
    expect(md).toContain("| Unintended braking | S2 | — | — | **Not rated** | pending | Assessment required | None linked |");
    expect(md).not.toContain("Snull");
    // Complete zero ratings are a real QM decision, not a placeholder.
    Object.assign(event.classification, { severity: 0, exposure: 0, controllability: 0 });
    md = generateReport(project, "max");
    expect(md).toContain("| Unintended braking | S0 | E0 | C0 | **QM** | pending | Not required | None linked |");
    // Complete non-QM ratings without a safety goal flag the missing goal.
    Object.assign(event.classification, { severity: 3, exposure: 4, controllability: 3, calculatedAsil: "D" });
    md = generateReport(project, "max");
    expect(md).toContain("| Unintended braking | S3 | E4 | C3 | **ASIL D** | pending | Missing | None linked |");
  });

  it("prints the HARA approval as draft once the safety baseline drifts", () => {
    const project = makeProject();
    const event = newHazardousEvent({ itemId: project.items[0].id, title: "Unintended braking" });
    project.functionalSafety = {
      ...functionalSafetyState(project),
      status: "approved",
      baselineFingerprint: undefined,
      hazardousEvents: [event],
    };
    // Approved without any recorded baseline: currency cannot be proven, so the export
    // must not bless the safety content as approved.
    expect(generateReport(project, "max")).toContain("**Revision:** R1  |  **Status:** draft (safety baseline changed)");
    project.functionalSafety!.baselineFingerprint = safetyFingerprint(project);
    expect(generateReport(project, "max")).toContain("**Revision:** R1  |  **Status:** approved");
    event.title = "Unintended braking at speed";
    expect(generateReport(project, "max")).toContain("**Revision:** R1  |  **Status:** draft (safety baseline changed)");
    expect(generateReport(project, "max")).not.toContain("**Status:** approved");
  });
});

describe("impact option labels", () => {
  // The names must match the ISO/SAE 21434 bands the CAL table derives (treatment.ts impactBand).
  it("uses the CAL bands, with 0 as no impact", () => {
    expect([0, 1, 2, 3, 4].map(impactOptionLabel)).toEqual(["0 — None", "1 — Negligible", "2 — Moderate", "3 — Major", "4 — Severe"]);
  });
});
