import { describe, expect, it } from "vitest";
import { buildStructuredPrompt } from "./ai";
import type { GenContext } from "./ai";
import type { GenKind } from "./types";

function context(kind: GenKind): GenContext {
  return {
    kind,
    assetName: "Central gateway",
    assetDescription: "Routes CAN and Ethernet traffic between vehicle domains.",
    itemName: "Zonal E/E platform",
    itemDescription: "Zonal architecture with a central gateway.",
  };
}

/**
 * Every kind whose schema asks the model for feasibility metrics. If a new one is added, it
 * belongs here too -- a schema that requests a 1-5 feasibility rating without telling the model
 * which end is which is how inverted ratings get into a signed report.
 */
const KINDS_RATING_FEASIBILITY: GenKind[] = ["threats", "attackPaths", "feasibility", "draft"];

describe("buildStructuredPrompt", () => {
  // The engine treats a higher metric as HIGHER feasibility: RISK_MATRIX's rows ascend in
  // feasibility and FEAS_LEVEL_LABELS[5] is "very high". The five metric names ("elapsed time",
  // "specialist expertise", "equipment") all read as attacker effort, which is the opposite
  // convention, so the prompt has to say which way round it is. Without this, a model applying
  // the Common Criteria attack-potential convention returns inverted ratings that flow straight
  // into attackPathRisk, the treatment gates, CAL and the report.
  it.each(KINDS_RATING_FEASIBILITY)("tells the model which end of the feasibility scale is which, for %s", (kind) => {
    const prompt = buildStructuredPrompt(kind, context(kind));
    expect(prompt).toContain("1 = very low feasibility");
    expect(prompt).toContain("5 = very high feasibility");
    expect(prompt).toContain("easy to mount");
  });

  it.each(KINDS_RATING_FEASIBILITY)("tells the model to rate by attacker benefit, not by effort, for %s", (kind) => {
    const prompt = buildStructuredPrompt(kind, context(kind));
    // The direction cue alone is not enough: the metric names pull so hard toward effort that
    // the prompt has to name the trap and say which way the hard cases score.
    expect(prompt).toContain("score LOW");
    expect(prompt).toContain("do not invert it");
  });

  it("still asks for the five feasibility metrics it is describing", () => {
    const prompt = buildStructuredPrompt("feasibility", context("feasibility"));
    for (const metric of ["elapsedTime", "specialistExpertise", "knowledge", "windowOfOpportunity", "equipment"]) {
      expect(prompt).toContain(metric);
    }
  });

  it("carries the supplied context into the prompt", () => {
    const prompt = buildStructuredPrompt("threats", context("threats"));
    expect(prompt).toContain("Central gateway");
    expect(prompt).toContain("Zonal E/E platform");
  });
});
