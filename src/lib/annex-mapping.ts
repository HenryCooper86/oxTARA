// oxTARA — UN R155 Annex 5 mapping: a derived, informative view of how a project's recorded
// threat scenarios (Part A) and registered controls (Part B) keyword-match the annex's seven
// areas. Companion to the coverage matrix (standards-coverage.ts), for homologation teams.
//
// Honesty rules, same family as the matrix's. Citations stay at annex-part and area level —
// the seven headings below are the annex's own top-level areas, but NO bullet category text
// is reproduced verbatim. Matching is keyword-derived and says so; states are
// present / attention / missing, never "compliant". This mapping is engineering evidence
// that feeds a CSMS assessment; UN R155 type approval itself stays an organizational matter
// (the matrix's out-of-scope row says so, unchanged).
import type { Project } from "./types";

export type AnnexPart = "A" | "B";

export interface AnnexArea {
  id: string;
  title: string;
  keywords: string[];
}

export const ANNEX_MAPPING_QUALIFIER =
  "UN R155 Annex 5 mapping — oxTARA's own informative, keyword-derived mapping of recorded threat scenarios (Part A) and registered controls (Part B) to the annex's areas. It reproduces no annex category text verbatim and is not a compliance determination; the regulation's full category list must be consulted for type-approval work.";

/** The annex's seven areas (both parts share them), with matching keywords. Keywords are
 *  matched as whole words over lowercased threat titles + descriptions (Part A) or control
 *  titles (Part B); a threat may legitimately match several areas. */
const ANNEX5_AREAS: AnnexArea[] = [
  { id: "backend-servers", title: "Backend servers for remote services", keywords: ["backend", "server", "cloud", "fleet", "remote service", "api"] },
  { id: "communication-channels", title: "Communication channels", keywords: ["communication", "channel", "jam", "blinding", "intercept", "eavesdrop", "spoof", "replay", "message", "bus", "can bus", "ethernet", "v2x", "wi-fi", "wifi", "bluetooth", "cellular", "network", "telemetry", "dds"] },
  { id: "update-procedures", title: "Update procedures", keywords: ["update", "ota", "firmware", "rollback", "package", "reflash", "image", "software release"] },
  { id: "unintended-human-actions", title: "Unintended human actions", keywords: ["human", "user", "operator", "driver", "social", "phishing", "credential", "insider", "misconfig", "negligent", "workshop", "tester", "development interface", "engineering access"] },
  { id: "external-connectivity", title: "External connectivity", keywords: ["usb", "obd", "diagnostic", "external device", "dongle", "port", "sd card", "media", "mobile app", "plug", "charging"] },
  { id: "vehicle-data-code", title: "Vehicle data and code", keywords: ["data", "code", "retrieval", "exfiltrat", "privacy", "personal", "location", "model", "theft", "steal", "extract", "dump", "reverse", "modify", "tamper", "integrity", "confidential"] },
  { id: "potential-vulnerabilities", title: "Potential vulnerabilities", keywords: ["vulnerab", "cve", "exploit", "weakness", "bug", "flaw", "parser", "injection", "malware", "default credential", "unauthenticated"] },
];

export type AnnexMappingState = "present" | "attention" | "missing";

export interface AnnexMappingRow {
  id: string;
  part: AnnexPart;
  area: string;
  state: AnnexMappingState;
  matched: number;
  total: number;
  detail: string;
}

export interface AnnexMappingResult {
  rows: AnnexMappingRow[];
  partATotal: number;
  partBTotal: number;
}

// Keywords match on word boundaries, not as substrings: without boundaries "can" matches
// the modal verb, "ip" matches "equipment", "ros" matches "across" and "code" matches
// "decode" — ordinary English words would mark threats as matching an annex area. Multi-word
// keywords ("can bus", "sd card") work because the interior space/punctuation is literal.
const matches = (text: string, keywords: string[]) =>
  keywords.some((keyword) => new RegExp(`\\b${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text));

function rowFor(part: AnnexPart, area: AnnexArea, texts: { text: string; title: string }[]): AnnexMappingRow {
  const matched = texts.filter(({ text }) => matches(text, area.keywords));
  const state: AnnexMappingState = texts.length === 0 ? "missing" : matched.length > 0 ? "present" : "attention";
  const noun = part === "A" ? "threat scenario" : "control";
  const examples = matched.slice(0, 2).map(({ title }) => `“${title}”`).join(", ");
  const detail = texts.length === 0
    ? `No ${part === "A" ? "threat scenarios" : "controls"} recorded to match against.`
    : `${matched.length} of ${texts.length} ${noun}${texts.length === 1 ? "" : "s"} match this area${matched.length ? ` (${examples}${matched.length > 2 ? ", …" : ""})` : ""}.`;
  return { id: `${part}-${area.id}`, part, area: area.title, state, matched: matched.length, total: texts.length, detail };
}

/** Derives the Annex 5 mapping. Nothing is stored or user-set — same rule as the matrix. */
export function annexMapping(project: Project): AnnexMappingResult {
  const threats = project.items
    .flatMap((item) => item.assets)
    .flatMap((asset) => asset.threatScenarios)
    .map((threat) => ({ text: `${threat.title} ${threat.description}`.toLowerCase(), title: threat.title }));
  const controls = (project.controls ?? [])
    .map((control) => ({ text: control.title.toLowerCase(), title: control.title }));
  return {
    rows: [
      ...ANNEX5_AREAS.map((area) => rowFor("A", area, threats)),
      ...ANNEX5_AREAS.map((area) => rowFor("B", area, controls)),
    ],
    partATotal: threats.length,
    partBTotal: controls.length,
  };
}

export const ANNEX_MAPPING_STATE_LABELS: Record<AnnexMappingState, string> = {
  present: "Addressed",
  attention: "No match",
  missing: "No records",
};

/** The Markdown-report rendering (subsection of section 9, beside the coverage table). */
export function annexMappingMarkdown(result: AnnexMappingResult): string {
  const lines = [
    "| Annex 5 area | Part | State | Detail |",
    "|---|---|---|---|",
    ...result.rows.map((row) =>
      `| ${row.area} | ${row.part === "A" ? "A — threats" : "B — mitigations"} | **${ANNEX_MAPPING_STATE_LABELS[row.state]}** | ${row.detail.replace(/\|/g, "\\|")} |`),
  ];
  return lines.join("\n");
}
