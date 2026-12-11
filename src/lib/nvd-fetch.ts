// oxTARA — live NVD advisory fetch: the transport-side glue for "Fetch advisories from NVD"
// in Continuous Operations, mirroring osv-fetch.ts. This module owns no import semantics: NVD
// CVE records are mapped into the GENERIC advisory shape (`{vulnerabilities:[…]}`) so the
// sealed import path (`importAdvisoryDocument`, format "genericAdvisory") runs unchanged.
// Correlation keys on CPE — each mapped entry carries the queried CPE, matched by the
// import path against `BomComponent.cpe`. Rust is transport only: sequential requests,
// one results page per CPE (first 50), plain per-CPE error sentences back.
import { isTauri } from "./store-context";
import type { BomComponent, ContinuousAssuranceState, VulnerabilitySeverity } from "./types";

export interface NvdFetchResult {
  cpe: string;
  ok: boolean;
  body?: string;
  error?: string;
}

/** BOM components a live NVD query can target: one per distinct CPE. */
export function nvdEligibleComponents(state: ContinuousAssuranceState): BomComponent[] {
  const seen = new Set<string>();
  const out: BomComponent[] = [];
  for (const component of state.components) {
    const cpe = component.cpe?.trim();
    if (!cpe || seen.has(cpe)) continue;
    seen.add(cpe);
    out.push(component);
  }
  return out;
}

/** Severity from the CVSS score when NVD reports one; never invented. */
export function severityFromCvss(score: number | undefined, declared: unknown): VulnerabilitySeverity {
  const named = typeof declared === "string" ? declared.toLowerCase() : undefined;
  if (named === "low" || named === "medium" || named === "high" || named === "critical") return named;
  if (score === undefined) return "unknown";
  if (score >= 9) return "critical";
  if (score >= 7) return "high";
  if (score >= 4) return "medium";
  if (score > 0) return "low";
  return "unknown";
}

interface NvdRecord {
  cve?: {
    id?: string;
    descriptions?: Array<{ lang?: string; value?: string }>;
    published?: string;
    lastModified?: string;
    references?: Array<{ url?: string }>;
    metrics?: {
      cvssMetricV31?: Array<{ cvssData?: { baseScore?: number; baseSeverity?: string } }>;
      cvssMetricV30?: Array<{ cvssData?: { baseScore?: number; baseSeverity?: string } }>;
      cvssMetricV2?: Array<{ cvssData?: { baseScore?: number; baseSeverity?: string } }>;
    };
  };
}

export interface NvdMergedDocument {
  /** A single generic advisory document: `{"vulnerabilities":[…]}` — the existing import shape. */
  document: string;
  fetchedCpes: number;
  advisories: number;
  failedCpes: string[];
}

/** Maps per-CPE NVD response bodies into one generic advisory document the sealed import path accepts. */
export function nvdToGenericAdvisory(results: NvdFetchResult[]): NvdMergedDocument {
  const advisories: Array<Record<string, unknown>> = [];
  const failedCpes: string[] = [];
  let fetchedCpes = 0;
  for (const result of results) {
    if (!result.ok || !result.body) {
      failedCpes.push(result.cpe);
      continue;
    }
    try {
      const parsed = JSON.parse(result.body) as { vulnerabilities?: NvdRecord[] };
      for (const record of Array.isArray(parsed.vulnerabilities) ? parsed.vulnerabilities : []) {
        const cve = record.cve ?? {};
        const cveId = typeof cve.id === "string" ? cve.id : undefined;
        if (!cveId) continue;
        const descriptions = Array.isArray(cve.descriptions) ? cve.descriptions : [];
        const summary = descriptions.find((entry) => entry.lang === "en")?.value
          ?? descriptions[0]?.value
          ?? cveId;
        const metrics = cve.metrics ?? {};
        const metric = metrics.cvssMetricV31?.[0] ?? metrics.cvssMetricV30?.[0] ?? metrics.cvssMetricV2?.[0];
        const baseScore = metric?.cvssData?.baseScore;
        const cvssScore = typeof baseScore === "number" && baseScore >= 0 && baseScore <= 10 ? baseScore : undefined;
        advisories.push({
          cveId,
          summary,
          severity: severityFromCvss(cvssScore, metric?.cvssData?.baseSeverity),
          cvssScore,
          cpes: [result.cpe],
          references: (Array.isArray(cve.references) ? cve.references : [])
            .map((reference) => reference.url)
            .filter((url): url is string => typeof url === "string"),
          publishedAt: cve.published,
          modifiedAt: cve.lastModified,
        });
      }
      fetchedCpes += 1;
    } catch {
      failedCpes.push(result.cpe);
    }
  }
  return {
    document: JSON.stringify({ vulnerabilities: advisories }),
    fetchedCpes,
    advisories: advisories.length,
    failedCpes,
  };
}

/** Queries NVD for every eligible component. Desktop shell only; the dev browser has no proxy. */
export async function fetchNvdAdvisories(components: BomComponent[]): Promise<NvdMergedDocument> {
  if (!isTauri()) throw new Error("Live NVD fetch requires the desktop app; paste the advisories as Generic advisory JSON into the JSON document box under Product assurance > Operations > Imports (NVD exports are not imported directly).");
  const cpes = components.map((component) => component.cpe?.trim() ?? "").filter(Boolean);
  const { invoke } = await import("@tauri-apps/api/core");
  const results = await invoke<NvdFetchResult[]>("fetch_nvd_advisories", { cpes });
  return nvdToGenericAdvisory(results);
}
