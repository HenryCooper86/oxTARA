import { describe, expect, it } from "vitest";
import {
  asilOf, asilRank, assetMaxImpact, attackFeasibility, attackPathRisk, clamp, damageAsil, impactValue,
  isRiskAcceptable, isSafetyRelevant, riskValue, threatAsil, threatRisk,
} from "./engine";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeThreat } from "./__fixtures__/project";

// Literal duplicate of RISK_MATRIX in engine.ts. Rows = attack feasibility 1..5,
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

  it("max does not clamp — riskValue clamps downstream", () => {
    expect(attackFeasibility(FEAS(9), "max")).toBe(9);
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
    expect(attackPathRisk(asset, path)).toBe(EXPECTED_RISK[4][0]);
  });

  it("falls back to the asset's worst impact when no damage scenario is linked", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(0) }), makeDamage({ impact: IMPACT(4) })],
    });
    const path = makeAttackPath({ feasibility: FEAS(5) });
    expect(attackPathRisk(asset, path)).toBe(EXPECTED_RISK[4][4]);
  });

  it("always uses the max feasibility method regardless of settings", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({ feasibility: { ...FEAS(1), equipment: 5 } });
    expect(attackPathRisk(asset, path)).toBe(EXPECTED_RISK[4][4]);
  });
});

describe("threatRisk", () => {
  it("returns 1 for a threat with no attack paths", () => {
    expect(threatRisk(makeAsset(), makeThreat({ attackPaths: [] }))).toBe(1);
  });

  it("returns the worst risk across the threat's attack paths", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const threat = makeThreat({
      attackPaths: [makeAttackPath({ feasibility: FEAS(1) }), makeAttackPath({ feasibility: FEAS(5) })],
    });
    expect(threatRisk(asset, threat)).toBe(EXPECTED_RISK[4][4]);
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
