const WORD_BOUNDARY = /[\s\p{P}]/u;

/**
 * Case-insensitive fuzzy subsequence score. 0 means the query is not a
 * subsequence of the target (or the query is empty); otherwise higher is
 * better. Finds the best-scoring alignment of the query against the target
 * in a single left-to-right pass over the target, rewarding matches that
 * are consecutive, at index 0, or right after a space/punctuation.
 */
export function fuzzyScore(query: string, target: string): number {
  return scorerFor(query)(target);
}

/** Query preparation and scratch arrays are shared by one ranking pass, never
 * cached across calls or retained with project data. */
function scorerFor(query: string): (target: string) => number {
  const q = query.toLowerCase();
  const n = q.length;
  if (!n) return () => 0;
  const positions = new Map<string, number[]>();
  for (let qi = 0; qi < n; qi++) {
    const matching = positions.get(q[qi]) ?? [];
    matching.push(qi);
    positions.set(q[qi], matching);
  }
  const best: number[] = new Array(n + 1);
  const endingScore: number[] = new Array(n + 1);
  const endingAt: number[] = new Array(n + 1);
  return (target) => {
    const t = target.toLowerCase();
    // Reject non-matches with a cheap subsequence walk before scoring.
    let matched = 0;
    for (let ti = 0; ti < t.length && matched < n; ti++) {
      if (t[ti] === q[matched]) matched++;
    }
    if (matched !== n) return 0;
    best.fill(-1); endingScore.fill(-1); endingAt.fill(-1);
    best[0] = 0;
    for (let ti = 0; ti < t.length; ti++) {
      const matching = positions.get(t[ti]);
      if (!matching) continue;
      const bonus = 1 + (ti === 0 ? 6 : 0) + (ti > 0 && WORD_BOUNDARY.test(t[ti - 1]) ? 3 : 0);
      // Descending query positions ensure one target character cannot satisfy
      // two successive positions of a repeated-character query.
      for (let index = matching.length - 1; index >= 0; index--) {
        const qi = matching[index];
        const adjacent = qi > 0 && endingScore[qi] >= 0 && endingAt[qi] === ti - 1 ? endingScore[qi] + 8 : -1;
        const base = Math.max(best[qi], adjacent);
        if (base < 0) continue;
        const candidate = base + bonus;
        endingScore[qi + 1] = candidate;
        endingAt[qi + 1] = ti;
        best[qi + 1] = Math.max(best[qi + 1], candidate);
      }
    }
    return best[n] > 0 ? best[n] : 0;
  };
}

/**
 * Ranks items by fuzzy match quality against `query`, dropping non-matches
 * and sorting best-first (stable for equal scores). An empty query returns
 * every item unchanged and in order, since callers use it to show their
 * default list before the user types anything.
 */
export function fuzzyRank<T>(query: string, items: T[], key: (item: T) => string): T[] {
  if (query.length === 0) return [...items];
  const score = scorerFor(query);
  return items
    .map((item, index) => ({ item, index, score: score(key(item)) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}
