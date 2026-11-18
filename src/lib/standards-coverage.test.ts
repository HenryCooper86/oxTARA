import { describe, expect, it } from "vitest";
import { COVERAGE_QUALIFIER, coverageMarkdown, coverageSummary, standardsCoverage } from "./standards-coverage";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { withRecordRefs } from "./record-refs";
import type { Project } from "./types";

function richProject(): Project {
  const damage = makeDamage({ impact: IMPACT(4), impactRationale: "Safety dominates." });
  const path = makeAttackPath({ title: "Spoof frames", feasibility: FEAS(4), damageScenarioId: damage.id, feasibilityRationale: "Tooling exists." });
  path.treatment = { option: "reduce", rationale: "Gateway isolation." };
  const asset = makeAsset({ name: "Gateway", damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Firmware tamper", attackPaths: [path] })] });
  return withRecordRefs(makeProject({ description: "Zonal platform.", items: [makeItem({ name: "Platform", assets: [asset] })] }));
}

describe("standardsCoverage", () => {
  it("marks an empty project missing everywhere except the honest out-of-scope rows", () => {
    const rows = standardsCoverage(makeProject({ description: "", items: [] }), "max");
    // The 21434/26262 work-product rows plus GB 44495 (a TARA evidence row) are missing;
    // UN R155 and GB 44496 are honestly out of scope (organizational CSMS / SUMS).
    expect(rows.find(row => row.id === "treatment")?.state).toBe("missing");
    expect(rows.filter((row) => row.state === "missing")).toHaveLength(13);
    const r155 = rows.find((row) => row.id === "un-r155")!;
    expect(r155.state).toBe("out-of-scope");
    expect(r155.standards).toEqual(["UN R155"]);
    expect(r155.detail).toContain("organizational");
    expect(coverageSummary(rows)["out-of-scope"]).toBe(2);
  });

  it("carries the Chinese GB standards at document level, with the unverified-text honesty note", () => {
    const rows = standardsCoverage(richProject(), "max");
    const gb495 = rows.find((row) => row.id === "gb-44495")!;
    expect(gb495.standards).toEqual(["GB 44495-2024"]);
    expect(gb495.state).toBe("present"); // assets + threats + damage all recorded on this fixture
    expect(gb495.detail).toContain("clause-level mapping requires the licensed standard text");
    expect(gb495.detail).toContain("2026-01-01");
    const gb496 = rows.find((row) => row.id === "gb-44496")!;
    expect(gb496.standards).toEqual(["GB 44496-2024"]);
    expect(gb496.state).toBe("out-of-scope");
    expect(gb496.detail).toContain("outside oxTARA");
  });

  it("derives present states from the same primitives as the readiness panels", () => {
    const rows = standardsCoverage(richProject(), "max");
    const byId = Object.fromEntries(rows.map((row) => [row.id, row.state]));
    expect(byId["item-definition"]).toBe("present");
    expect(byId["assets"]).toBe("present");
    expect(byId["damage"]).toBe("present");
    expect(byId["threats"]).toBe("present");
    expect(byId["attack-paths"]).toBe("present");
    expect(byId["risk-values"]).toBe("present");
    expect(byId["treatment"]).toBe("present");
    // The assurance case, HARA, architecture, monitoring and governance rows stay missing on
    // this fixture — the matrix does not invent evidence.
    expect(byId["assurance-case"]).toBe("missing");
    expect(byId["functional-safety"]).toBe("missing");
    expect(byId["architecture"]).toBe("missing");
  });

  it("flips exactly the treatment row when the decision lacks a rationale", () => {
    const project = richProject();
    project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment!.rationale = "  ";
    const rows = standardsCoverage(project, "max");
    expect(rows.find((row) => row.id === "treatment")!.state).toBe("attention");
  });

  it("uses the established clauses 9.4–9.5 citation only on the assurance row", () => {
    const rows = standardsCoverage(richProject(), "max");
    const citing = rows.filter((row) => row.standards.join().includes("clauses 9.4–9.5") || row.activity.includes("clauses"));
    expect(citing).toHaveLength(1);
    expect(citing[0].id).toBe("assurance-case");
  });

  it("names the workspace each row's evidence lives in", () => {
    const rows = standardsCoverage(richProject(), "max");
    for (const row of rows.filter((row) => row.state !== "out-of-scope")) {
      expect(row.workspace).not.toBe("—");
      expect(row.workspace.length).toBeGreaterThan(3);
    }
  });
});

describe("coverageMarkdown", () => {
  it("renders the pipe table with bold states and escaped pipes", () => {
    const rows = standardsCoverage(richProject(), "max");
    const markdown = coverageMarkdown(rows);
    expect(markdown.split("\n")[0]).toBe("| Activity | Standards | Workspace | State | Detail |");
    expect(markdown).toContain("**Present**");
    expect(markdown).toContain("**Out of scope**");
  });
});

describe("COVERAGE_QUALIFIER", () => {
  it("is the one sentence printed under the matrix everywhere", () => {
    expect(COVERAGE_QUALIFIER).toBe("This matrix is oxTARA's own informative mapping of engineering work products to the standards' activities. It records where evidence lives and its current completeness — it is not a compliance determination, and UN R155 type approval is an organizational CSMS assessment, not a workbench artefact.");
  });
});
