import { describe, expect, it } from "vitest";
import { ASSET_TEMPLATES, draftAsset, draftThreats, suggestAttackPaths, suggestFeasibility, templateFor, OFFLINE_QA, offlineAnswer } from "./catalog";
import { evidenceFingerprint } from "./evidence";
import type { AttackPathTemplate } from "./catalog";
import type { FeasibilityMetrics } from "./types";

/**
 * `catalog.ts` had no test file at all. Replacing the CAN-flood template's F(5, 5, 5, 5, 4) with
 * F(1, 1, 1, 1, 1) left the whole suite green -- nothing in the repo pinned any of the 255 rating
 * numbers in the larger of the two feasibility tables. They reach signed-off ratings through
 * `draftAsset`, `suggestAssetDrafts`, `suggestThreats`, `suggestAttackPaths` and
 * `suggestFeasibility`, so a silent inversion here is the same defect this branch exists to fix.
 */

/**
 * The generic fallback is module-private in catalog.ts, but it is the template `templateFor`
 * returns for any name that matches no keyword -- and it carries 3 of the 51 rated paths.
 * "qqq" is a substring of no keyword in the file.
 */
const GENERIC_FALLBACK = templateFor("qqq");

interface RatedPath extends AttackPathTemplate {
  asset: string;
}

const pathsOf = (templates: { name: string; threats: { attackPaths: AttackPathTemplate[] }[] }[]): RatedPath[] =>
  templates.flatMap((asset) =>
    asset.threats.flatMap((threat) =>
      threat.attackPaths.map((path) => ({ ...path, asset: asset.name }))));

const templatePaths = () => pathsOf(ASSET_TEMPLATES);
const fallbackPaths = () => pathsOf([GENERIC_FALLBACK]);
const allPaths = () => [...templatePaths(), ...fallbackPaths()];

/** Exactly the data the pin is about: which attack, over which vector, at which five numbers. */
const ratings = (paths: RatedPath[]) =>
  paths.map((path) => ({
    asset: path.asset,
    title: path.title,
    vector: path.vector,
    feasibility: path.feasibility,
  }));

const METRICS: (keyof FeasibilityMetrics)[] = [
  "elapsedTime", "specialistExpertise", "knowledge", "windowOfOpportunity", "equipment",
];

function ratingFor(title: string): FeasibilityMetrics {
  const hit = allPaths().find((path) => path.title === title);
  if (!hit) throw new Error(`no attack path titled "${title}" -- the pin below has to be re-aimed`);
  return hit.feasibility;
}

const meanOf = (vector: string, metric: keyof FeasibilityMetrics) => {
  const paths = allPaths().filter((path) => path.vector === vector);
  expect(paths.length).toBeGreaterThan(0);
  return paths.reduce((sum, path) => sum + path.feasibility[metric], 0) / paths.length;
};

describe("the catalog's rated attack paths", () => {
  it("covers the 14 asset templates and the generic fallback", () => {
    expect(ASSET_TEMPLATES).toHaveLength(14);
    expect(GENERIC_FALLBACK.name).toBe("Generic ECU / Electronic Control Unit");
    expect(ASSET_TEMPLATES.map((template) => template.name)).not.toContain(GENERIC_FALLBACK.name);
    // 51 paths x 5 metrics = the 255 numbers the fingerprints below cover.
    expect(templatePaths()).toHaveLength(48);
    expect(fallbackPaths()).toHaveLength(3);
  });

  it("rates every metric of every path in range", () => {
    for (const path of allPaths()) {
      for (const metric of METRICS) {
        expect(path.feasibility[metric], `${path.title} / ${metric}`).toBeGreaterThanOrEqual(1);
        expect(path.feasibility[metric], `${path.title} / ${metric}`).toBeLessThanOrEqual(5);
      }
    }
  });

  it("hands suggestFeasibility a copy of the matched template's first rating", () => {
    const suggested = suggestFeasibility("qqq");
    expect(suggested).toEqual(GENERIC_FALLBACK.threats[0].attackPaths[0].feasibility);
    expect(suggested).not.toBe(GENERIC_FALLBACK.threats[0].attackPaths[0].feasibility);
  });
});

describe("the 255 rating numbers are pinned", () => {
  // Same shape as dfd.test.ts's rule-pack fingerprint. The fingerprint covers every path's asset,
  // title, vector and five metrics, so ANY edit to a rating -- or a rating being re-attached to a
  // different attack -- turns this red.
  //
  // UPDATING THESE LITERALS IS A DELIBERATE ACT. A red result here is not a stale test to be
  // refreshed: it means someone changed data that feeds signed-off risk ratings. Re-derive the
  // entry from the anchor table in catalog.ts's header comment, record the reasoning in the fix
  // report, and only then re-pin. Two literals rather than one so the failure at least says which
  // side of the table moved.
  it("fingerprints ASSET_TEMPLATES and the generic fallback", () => {
    expect(evidenceFingerprint(ratings(templatePaths()))).toBe("fp1-6eea75e963a8089c");
    expect(evidenceFingerprint(ratings(fallbackPaths()))).toBe("fp1-0f43099ef32d1898");
  });

  // A hash names nothing. These three literals make a re-inversion identify itself in the failure
  // output: each is an anchor the rest of the table is calibrated against, and each moves under a
  // wholesale `6 - x` flip.
  it("pins the most feasible path in the file", () => {
    // Seconds of work, no skill, arbitration ID 0x000 is textbook-public, an exposed port under
    // the dash -- 5 on four metrics. Equipment is 4 and not 5 because the dongle is a purchase.
    // This is the entry a reviewer mutated to F(1, 1, 1, 1, 1) with the whole suite still green.
    expect(ratingFor("CAN bus flood from OBD-II device")).toEqual({
      elapsedTime: 5, specialistExpertise: 5, knowledge: 5, windowOfOpportunity: 5, equipment: 4,
    });
  });

  it("pins the least feasible path under both aggregations", () => {
    // A chained pivot through several proprietary ECUs to a chassis controller: months, several
    // fields of expertise at once, security-access material, a narrow window and a bespoke
    // exploit set. Nothing in the file should be rated harder than this.
    expect(ratingFor("Multi-hop attack from telematics/infotainment")).toEqual({
      elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 2, equipment: 2,
    });
  });

  it("pins the entry whose equipment reading is most contested", () => {
    // Stealing an OEM's signing key out of its build pipeline. Four metrics at 1-2 and equipment
    // at 5: the attack is brutally hard, but the kit is a laptop and standard tooling, which is
    // what the anchor says 5 means. An earlier round depressed equipment to 2 to satisfy an
    // ordering requirement that has since been withdrawn -- pin the honest value so that cannot
    // recur silently. Note what this does downstream: `attackPathRisk` now takes the
    // configured method, so this path's gating feasibility is 5 under `max` and 2 under
    // the default `average` -- F(1,1,1,2,5) sums to 10, which averages to exactly 2.
    expect(ratingFor("Compromised signing key in CI/CD")).toEqual({
      elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 2, equipment: 5,
    });
  });
});

describe("the ratings run in the feasibility direction, not the effort direction", () => {
  // Value-independent claims about the table's shape. They hold for any honest rating on the
  // feasibility convention and break under a wholesale inversion, so they keep working after a
  // legitimate re-derivation moves individual numbers.

  it("needs less equipment to attack over the internet than in person", () => {
    // The claim: reaching a vehicle physically costs hardware -- a dongle, a probe, a tap, a
    // charger -- that reaching a backend over the internet does not. On the feasibility
    // convention "less equipment needed" is a HIGHER number, so remote must sit above physical.
    // Invert the scale and the comparison flips. The 0.5 margin keeps this from turning on one
    // entry moving by a point.
    const remote = meanOf("remote", "equipment");
    const physical = meanOf("physical", "equipment");
    expect(remote - physical).toBeGreaterThan(0.5);
  });

  it("never rates a physical attack as needing no equipment at all", () => {
    // equipment 5 means "nothing beyond a computer they already own". An attack whose vector is
    // `physical` has, by definition, to get something to the vehicle, so 5 is not available to
    // it. This also catches an inversion: flipping the scale turns the LiDAR spoofing rig's
    // lab-grade 1 into a 5 on a physical path.
    // Guard against `allPaths()` returning empty, which would make the assertion below pass
    // vacuously -- the same failure mode this branch exists to eliminate.
    expect(allPaths()).toHaveLength(51);
    const offenders = allPaths()
      .filter((path) => path.vector === "physical" && path.feasibility.equipment === 5)
      .map((path) => path.title);
    expect(offenders).toEqual([]);
  });
});

describe("no rating is a flat tuple", () => {
  // F(4, 4, 4, 4, 4) and F(2, 2, 2, 2, 2) are almost never five independent judgements; they are
  // a default wearing the costume of an assessment, and three of them were hiding in this table.
  // If a future entry genuinely lands on the same rung five times, this fails and the reason has
  // to be written down before the literal here is relaxed.
  it("gives every path at least two distinct metric values", () => {
    // Guard against `allPaths()` returning empty, which would make the assertion below pass
    // vacuously -- the same failure mode this branch exists to eliminate.
    expect(allPaths()).toHaveLength(51);
    const flat = allPaths()
      .filter((path) => new Set(METRICS.map((metric) => path.feasibility[metric])).size === 1)
      .map((path) => `${path.asset} / ${path.title}`);
    expect(flat).toEqual([]);
  });
});

describe("template instantiation", () => {
  it("stages draftAsset's template mitigations as pendingControlTitles, with no links yet", () => {
    const template = templateFor(ASSET_TEMPLATES[0].name, "");
    const asset = draftAsset(ASSET_TEMPLATES[0].name, "");
    expect(asset.threatScenarios.length).toBe(template.threats.length);
    asset.threatScenarios.forEach((threat, i) => {
      expect(threat.pendingControlTitles).toEqual(template.threats[i].mitigations);
      expect(threat.controlLinks).toEqual([]);
    });
  });

  it("stages draftThreats' template mitigations as pendingControlTitles, with no links yet", () => {
    const template = templateFor(ASSET_TEMPLATES[0].name, "");
    const threats = draftThreats(ASSET_TEMPLATES[0].name, "");
    expect(threats.length).toBe(template.threats.length);
    threats.forEach((threat, i) => {
      expect(threat.pendingControlTitles).toEqual(template.threats[i].mitigations);
      expect(threat.controlLinks).toEqual([]);
    });
  });
});

describe("suggestAttackPaths — no arbitrary suggestions", () => {
  it("returns nothing for an empty or whitespace-only threat title", () => {
    // An empty first word makes `includes("")` true, which used to return the first
    // template threat's paths as if they were suggestions for the user's threat.
    expect(suggestAttackPaths("Gateway ECU", "")).toEqual([]);
    expect(suggestAttackPaths("Gateway ECU", "   ")).toEqual([]);
  });

  it("returns nothing when no template threat title contains the first word", () => {
    expect(suggestAttackPaths("Gateway ECU", "Xyzzy nothing matches this")).toEqual([]);
  });

  it("still suggests the matched template threat's paths for a matching title", () => {
    const template = templateFor("Gateway ECU");
    const first = template.threats[0];
    expect(suggestAttackPaths("Gateway ECU", `${first.title.split(" ")[0]} — custom variant`)).toEqual(first.attackPaths);
  });
});

describe("offline methodology answers", () => {
  // Regression (2026-12-10 audit): the answers were written with escaped "\\n", so
  // the chat showed literal backslash-n and rendered each answer as one bold block.
  it("use real line breaks, never a literal backslash-n", () => {
    for (const pair of OFFLINE_QA) {
      expect(pair.answer).not.toContain("\\n");
      expect(pair.answer).toContain("\n");
    }
  });

  it("answers a feasibility question with a markdown heading on its own line", () => {
    expect(offlineAnswer("How is attack feasibility rated?")).toMatch(/^## Attack feasibility[^\n]*\n/);
  });
});
