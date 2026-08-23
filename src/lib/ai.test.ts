import { describe, expect, it } from "vitest";
import { buildStructuredPrompt, FEASIBILITY_SCALE_PROMPT } from "./ai";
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

/**
 * The engine treats a higher metric as HIGHER feasibility: RISK_MATRIX's rows ascend in
 * feasibility and FEAS_LEVEL_LABELS[5] is "very high". The five metric names ("elapsed time",
 * "specialist expertise", "equipment") all read as attacker effort, which is the opposite
 * convention, so the prompt has to say which way round it is. Without that, a model applying the
 * Common Criteria attack-potential convention returns inverted ratings that flow straight into
 * attackPathRisk, the treatment gates and the report.
 *
 * These tests used to pin isolated fragments -- "1 = very low feasibility", "easy to mount",
 * "score LOW", "do not invert it". Every one of those survives rewriting the paragraph to say the
 * exact opposite ("1 = very low feasibility (the attack is EASY to mount) ... rate by how much
 * WORK it represents ... higher feasibility means LOWER risk"), so all 10 tests passed against a
 * completely inverted prompt. Pin the direction-bearing clauses WHOLE instead: the claim and the
 * direction have to travel together, or the assertion is about vocabulary rather than meaning.
 */
describe("FEASIBILITY_SCALE_PROMPT", () => {
  // Each of these fails the moment the clause is negated, reversed or split.
  const DIRECTION_BEARING_CLAUSES = [
    "1 = very low feasibility (the attack is hard to mount)",
    "5 = very high feasibility (the attack is easy to mount)",
    "Rate each metric by how much it HELPS an attacker, not by how much work it represents",
    "a long elapsed time, rare specialist expertise, deep insider knowledge, a narrow window or specialised equipment all make an attack harder, so they score LOW",
    "This is the opposite of an attack-potential scale — do not invert it.",
    "Higher feasibility means higher risk.",
  ];

  it.each(DIRECTION_BEARING_CLAUSES)("states, whole: %s", (clause) => {
    expect(FEASIBILITY_SCALE_PROMPT).toContain(clause);
  });

  // The inverted paragraph the reviewer wrote reuses every one of the old fragments while saying
  // the opposite. Reject its distinguishing phrases outright, so a rewrite in that direction
  // cannot land even if it happens to keep one of the clauses above intact.
  const INVERTED_PHRASINGS = [
    "the attack is easy to mount) to",
    "how much WORK it represents",
    "This is an attack-potential scale",
    "lower risk",
    "so they score HIGH",
  ];

  it.each(INVERTED_PHRASINGS)("does not say, on the effort convention: %s", (phrase) => {
    expect(FEASIBILITY_SCALE_PROMPT).not.toContain(phrase);
  });
});

describe("buildStructuredPrompt", () => {
  // The integration half: the paragraph above is only worth pinning if it reaches the model.
  it.each(KINDS_RATING_FEASIBILITY)("carries the whole feasibility scale paragraph into the prompt, for %s", (kind) => {
    expect(buildStructuredPrompt(kind, context(kind))).toContain(FEASIBILITY_SCALE_PROMPT);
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
