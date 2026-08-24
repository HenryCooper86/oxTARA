const WORD_BOUNDARY = /[\s\p{P}]/u;

/**
 * Case-insensitive fuzzy subsequence score. 0 means the query is not a
 * subsequence of the target (or the query is empty); otherwise higher is
 * better. Finds the best-scoring alignment of the query against the target
 * in a single left-to-right pass over the target, rewarding matches that
 * are consecutive, at index 0, or right after a space/punctuation.
 */
export function fuzzyScore(query: string, target: string): number {
  if (query.length === 0) return 0;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  const n = q.length;
  // best[i]: best score of matching the first i query characters, at any
  // position scanned so far. atPrev[i]: that same score, but only for an
  // alignment whose i-th character landed at the position just scanned
  // (ti - 1). Kept apart from `best` so a match that isn't the best
  // *overall* yet, but sits right where a consecutive-run bonus can fire
  // next, doesn't get discarded before it gets the chance to.
  const best: number[] = new Array(n + 1).fill(-1);
  best[0] = 0;
  let atPrev: number[] = new Array(n + 1).fill(-1);
  for (let ti = 0; ti < t.length; ti++) {
    const atHere: number[] = new Array(n + 1).fill(-1);
    for (let qi = n - 1; qi >= 0; qi--) {
      if (t[ti] !== q[qi]) continue;
      const adjacent = qi > 0 && atPrev[qi] >= 0 ? atPrev[qi] + 8 : -1;
      const base = Math.max(best[qi], adjacent);
      if (base < 0) continue;
      let candidate = base + 1;
      if (ti === 0) candidate += 6; // prefix match
      if (ti > 0 && WORD_BOUNDARY.test(t[ti - 1])) candidate += 3; // word-boundary match
      atHere[qi + 1] = candidate;
      best[qi + 1] = Math.max(best[qi + 1], candidate);
    }
    atPrev = atHere;
  }
  return best[n] > 0 ? best[n] : 0;
}

/**
 * Ranks items by fuzzy match quality against `query`, dropping non-matches
 * and sorting best-first (stable for equal scores). An empty query returns
 * every item unchanged and in order, since callers use it to show their
 * default list before the user types anything.
 */
export function fuzzyRank<T>(query: string, items: T[], key: (item: T) => string): T[] {
  if (query.length === 0) return [...items];
  return items
    .map((item, index) => ({ item, index, score: fuzzyScore(query, key(item)) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}
