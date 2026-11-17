import { describe, expect, it } from "vitest";
import { fuzzyRank, fuzzyScore } from "./fuzzy";

describe("fuzzyScore", () => {
  it("matches an independent exhaustive alignment scorer, including repeated and Unicode characters", () => {
    function exhaustive(query: string, target: string): number {
      const q = query.toLowerCase(), t = target.toLowerCase();
      if (!q.length) return 0;
      function walk(qi: number, after: number, score: number): number {
        if (qi === q.length) return score;
        let best = 0;
        for (let ti = after + 1; ti < t.length; ti++) {
          if (t[ti] !== q[qi]) continue;
          const bonus = 1 + (ti === 0 ? 6 : 0) + (ti > 0 && /[\s\p{P}]/u.test(t[ti - 1]) ? 3 : 0) + (qi > 0 && ti === after + 1 ? 8 : 0);
          best = Math.max(best, walk(qi + 1, ti, score + bonus));
        }
        return best;
      }
      return walk(0, -1, 0);
    }
    const words = ["", "a", "b", " ", "-", "é", "İ", "🛡"];
    const targets = [...words, ...words.flatMap(a => words.map(b => a + b)), "xbxy", "Gateway—Firmware", "aba ba", "éÉ-İa", "🛡 a 🛡"];
    const queries = [...words, "ab", "aa", "xy", "gf", "éé", "🛡a", "aaab"];
    for (const target of targets) for (const query of queries) {
      expect(fuzzyScore(query, target), `${JSON.stringify(query)} against ${JSON.stringify(target)}`).toBe(exhaustive(query, target));
    }
    for (const query of queries.filter(Boolean)) {
      const expected = targets.map((target, index) => ({ target, index, score: exhaustive(query, target) }))
        .filter(entry => entry.score > 0).sort((a, b) => b.score - a.score || a.index - b.index).map(entry => entry.target);
      expect(fuzzyRank(query, targets, target => target)).toEqual(expected);
    }
  });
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

  // "alp" scores identically against both of these (both are prefix matches
  // of three consecutive characters and nothing after position 2 contributes),
  // so the *only* thing deciding which comes out first is the `a.index -
  // b.index` tie-break in fuzzyRank's comparator. Asserting the order both
  // ways round is what makes that tie-break load-bearing: an earlier version
  // of this test ranked the same input twice and compared the two results,
  // which a pure function passes no matter how it sorts -- flipping the
  // tie-break to `b.index - a.index` left all 772 tests green.
  it("breaks a score tie by input order, so an unrelated edit cannot reshuffle the list", () => {
    expect(fuzzyScore("alp", "alpha")).toBe(fuzzyScore("alp", "alpaca"));
    expect(fuzzyRank("alp", ["alpha", "alpaca"], (s) => s)).toEqual(["alpha", "alpaca"]);
    // Reversed input, reversed output: pins the tie-break to the caller's own
    // order rather than to anything intrinsic to the two strings (alphabetical,
    // length, ...), which the single-direction assertion above cannot tell apart.
    expect(fuzzyRank("alp", ["alpaca", "alpha"], (s) => s)).toEqual(["alpaca", "alpha"]);
  });

  it("returns everything unchanged for an empty query", () => {
    const items = ["b", "a"];
    expect(fuzzyRank("", items, (s) => s)).toEqual(items);
  });
});
