// oxTARA — live OSV advisory fetch: the transport-side glue for "Fetch advisories from OSV"
// in Continuous Operations. This module deliberately owns no semantics: eligibility is a
// purl filter, the merge is a shape the existing OSV parser already accepts, and the actual
// import is performed by the view through `importAdvisoryDocument` — so correlation to BOM
// components, the sealed receipt, the permission check and the audit entry are exactly the
// code that runs for a file import. Rust is transport only (like ai_stream_chat): one POST
// per purl to api.osv.dev, raw bodies back.
import { isTauri } from "./store-context";
import type { BomComponent, ContinuousAssuranceState } from "./types";

export interface OsvFetchResult {
  purl: string;
  ok: boolean;
  body?: string;
  error?: string;
}

/** BOM components a live OSV query can target: one per distinct purl. */
export function osvEligibleComponents(state: ContinuousAssuranceState): BomComponent[] {
  const seen = new Set<string>();
  const out: BomComponent[] = [];
  for (const component of state.components) {
    const purl = component.purl?.trim();
    if (!purl || seen.has(purl)) continue;
    seen.add(purl);
    out.push(component);
  }
  return out;
}

export interface OsvMergedDocument {
  /** A single OSV query-response document: `{"vulns":[…]}` — the existing import shape. */
  document: string;
  fetchedPurls: number;
  advisories: number;
  failedPurls: string[];
}

/** Merges per-purl response bodies into one OSV document the sealed import path accepts. */
export function mergeOsvResponses(results: OsvFetchResult[]): OsvMergedDocument {
  const vulns: unknown[] = [];
  const failedPurls: string[] = [];
  let fetchedPurls = 0;
  for (const result of results) {
    if (!result.ok || !result.body) {
      failedPurls.push(result.purl);
      continue;
    }
    try {
      const parsed = JSON.parse(result.body) as { vulns?: unknown };
      if (Array.isArray(parsed.vulns)) vulns.push(...parsed.vulns);
      fetchedPurls++;
    } catch {
      failedPurls.push(result.purl);
    }
  }
  return {
    document: JSON.stringify({ vulns }),
    fetchedPurls,
    advisories: vulns.length,
    failedPurls,
  };
}

/** Queries OSV.dev for every eligible component. Desktop shell only; the dev browser has no proxy. */
export async function fetchOsvAdvisories(components: BomComponent[]): Promise<OsvMergedDocument> {
  if (!isTauri()) throw new Error("Live OSV fetch requires the desktop app; paste an OSV export into the JSON document box under Product assurance > Operations > Imports.");
  const purls = components.map((component) => component.purl?.trim() ?? "").filter(Boolean);
  const { invoke } = await import("@tauri-apps/api/core");
  const results = await invoke<OsvFetchResult[]>("fetch_osv_advisories", { purls });
  return mergeOsvResponses(results);
}
