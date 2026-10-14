// Narrowing helpers for `unknown` parsed JSON — e.g. AI model responses, which are
// untrusted and arbitrarily shaped. This module has no imports of its own (a leaf
// module) so both ai.ts and providers.ts can depend on it without risking a cycle
// (ai.ts already imports from providers.ts).

/** Narrows unknown parsed JSON to an indexable record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Reads a string property from unknown parsed JSON, or undefined. */
export function strProp(value: unknown, key: string): string | undefined {
  return isRecord(value) && typeof value[key] === "string" ? (value[key] as string) : undefined;
}
