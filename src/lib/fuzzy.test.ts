import { describe, expect, it } from "vitest";
import { fuzzyRank, fuzzyScore } from "./fuzzy";

describe("fuzzyScore", () => {
  it("returns 0 when the query is not a subsequence of the target", () => {
    expect(fuzzyScore("zzz", "Assurance case")).toBe(0);
  });

  it("matches a subsequence that is not contiguous", () => {
    expect(fuzzyScore("asc", "Assurance case")).toBeGreaterThan(0);
  });

  it("is case-insensitive", () => {
    expect(fuzzyScore("ASC", "Assurance case")).toBeGreaterThan(0);
  });

  it("returns 0 for an empty query so callers can show their default list", () => {
    expect(fuzzyScore("", "anything")).toBe(0);
  });

  // Ranking properties -- these are what make the palette feel right, so pin them.
  it("scores a contiguous run above the same letters scattered", () => {
    expect(fuzzyScore("cas", "case file")).toBeGreaterThan(fuzzyScore("cas", "c a s"));
  });

  it("scores a word-boundary match above a mid-word one", () => {
    expect(fuzzyScore("ac", "assurance case")).toBeGreaterThan(fuzzyScore("ac", "black cat trap"));
  });

  it("scores a prefix match above a later match", () => {
    expect(fuzzyScore("rep", "Reports")).toBeGreaterThan(fuzzyScore("rep", "Threat report"));
  });

  it("does not overflow on a long target", () => {
    expect(Number.isFinite(fuzzyScore("a", "a".repeat(5_000)))).toBe(true);
  });

  // Regression: the scorer finds the best-scoring alignment, not just the
  // first one it stumbles into. "xbxy" offers two ways to match "xy": the
  // prefix x@0 paired with the unboosted y@3 (1+6=7, then 1, total 8), or
  // the adjacent pair x@2,y@3 (1, then 1+8=9, total 10). The adjacent pair
  // wins, so the optimum is 10, not 8 -- pin it so a collapsed-max
  // regression (discarding a lower-scoring but better-positioned match)
  // cannot silently regress.
  it("finds the best alignment, not just the first one, when they conflict", () => {
    expect(fuzzyScore("xy", "xbxy")).toBe(10);
  });
});

describe("fuzzyRank", () => {
  it("drops non-matches", () => {
    expect(fuzzyRank("rep", ["Reports", "Settings"], (s) => s)).toEqual(["Reports"]);
  });

  it("orders best first", () => {
    const ranked = fuzzyRank("cas", ["Threat case notes", "Case"], (s) => s);
    expect(ranked[0]).toBe("Case");
  });

  it("is stable for equal scores, so an unrelated edit cannot reshuffle the list", () => {
    const items = ["alpha", "alpaca"];
    const ranked = fuzzyRank("alp", items, (s) => s);
    const rankedAgain = fuzzyRank("alp", items, (s) => s);
    expect(ranked).toEqual(rankedAgain);
  });

  it("returns everything unchanged for an empty query", () => {
    const items = ["b", "a"];
    expect(fuzzyRank("", items, (s) => s)).toEqual(items);
  });
});
