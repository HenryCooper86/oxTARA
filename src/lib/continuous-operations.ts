import type {
  AssuranceFindingStatus,
  AssuranceImportFormat,
  AssuranceImportRecord,
  AssuranceMonitor,
  AssuranceMonitorCadence,
  AssuranceMonitorFinding,
  AssuranceMonitorKind,
  AssuranceMonitorRun,
  AssuranceMonitorStatus,
  AttackKnowledgeApplication,
  AttackKnowledgeKind,
  AttackKnowledgeRevision,
  AttackKnowledgeSource,
  BomComponent,
  BomComponentType,
  ContinuousAssuranceState,
  EcosystemIntegration,
  EcosystemIntegrationKind,
  EcosystemIntegrationStatus,
  IntegrationSyncReceipt,
  IntegrationSyncStatus,
  Project,
  ThreatScenario,
  VulnerabilityRecord,
  VulnerabilitySeverity,
} from "./types";
import {
  appendContinuousAssuranceAudit,
  continuousAssuranceStateOf,
  generatedAssuranceId,
  latestVexStatement,
  requireContinuousAssurancePermission,
  uniqueAssuranceValues,
  withContinuousAssuranceState,
} from "./continuous-assurance";
import { canonicalJson, sha256 } from "./governance";
import { linkControlsByTitle } from "./controls";

export const ATTACK_KNOWLEDGE_KIND_LABELS: Record<AttackKnowledgeKind, string> = {
  attackPattern: "Attack pattern",
  attackStep: "Attack step",
  control: "Control package",
};

export const ATTACK_KNOWLEDGE_SOURCE_LABELS: Record<AttackKnowledgeSource, string> = {
  manual: "Manual",
  tara: "TARA analysis",
  capec: "CAPEC",
  mitreAttack: "MITRE ATT&CK",
  supplier: "Supplier",
};

export const ASSURANCE_IMPORT_FORMAT_LABELS: Record<AssuranceImportFormat, string> = {
  cycloneDx: "CycloneDX JSON",
  spdx: "SPDX JSON",
  osv: "OSV advisory JSON",
  genericAdvisory: "Generic advisory JSON",
};

export const ASSURANCE_MONITOR_KIND_LABELS: Record<AssuranceMonitorKind, string> = {
  vulnerabilityExposure: "Vulnerability exposure",
  evidenceFreshness: "Evidence freshness",
  baselineDrift: "Baseline drift",
  integrationHealth: "Integration health",
};

export const ASSURANCE_MONITOR_CADENCE_LABELS: Record<AssuranceMonitorCadence, string> = {
  manual: "Manual",
  daily: "Daily",
  weekly: "Weekly",
};

export const FINDING_STATUS_LABELS: Record<AssuranceFindingStatus, string> = {
  open: "Open",
  acknowledged: "Acknowledged",
  resolved: "Resolved",
};

export const ECOSYSTEM_INTEGRATION_KIND_LABELS: Record<EcosystemIntegrationKind, string> = {
  cycloneDx: "CycloneDX",
  spdx: "SPDX",
  osv: "OSV",
  nvd: "NVD",
  jira: "Jira",
  webhook: "Webhook",
  sysml: "SysML",
};

export const INTEGRATION_SYNC_STATUS_LABELS: Record<IntegrationSyncStatus, string> = {
  success: "Success",
  partial: "Partial",
  failed: "Failed",
};

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_RECORDS = 10_000;
const CVE_ID = /^CVE-\d{4}-\d{4,}$/;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function sealed<T extends object>(unsigned: T): T & { recordDigest: string } {
  return { ...unsigned, recordDigest: sha256(canonicalJson(unsigned)) };
}

function parseJsonDocument(document: string): { value: JsonObject; digest: string } {
  const size = typeof TextEncoder === "undefined" ? document.length : new TextEncoder().encode(document).byteLength;
  if (size > MAX_IMPORT_BYTES) throw new Error("Assurance imports are limited to 5 MB per document.");
  let value: unknown;
  try {
    value = JSON.parse(document);
  } catch {
    throw new Error("The import is not valid JSON.");
  }
  if (!isObject(value)) throw new Error("The import root must be a JSON object.");
  return { value, digest: sha256(canonicalJson(value)) };
}

function normalizedComponentType(value: unknown): BomComponentType {
  const key = String(value ?? "library").toLowerCase().replace(/[\s_-]/g, "");
  const types: Record<string, BomComponentType> = {
    application: "application",
    framework: "framework",
    library: "library",
    operatingsystem: "operatingSystem",
    device: "device",
    firmware: "firmware",
    file: "file",
    container: "container",
  };
  return types[key] ?? "library";
}

function normalizedSeverity(value: unknown, score?: number): VulnerabilitySeverity {
  const severity = String(value ?? "").toLowerCase();
  // "moderate" is GitHub/OSV's spelling of the medium band.
  const band = severity === "moderate" ? "medium" : severity;
  if (["low", "medium", "high", "critical"].includes(band)) return band as VulnerabilitySeverity;
  if (score === undefined) return "unknown";
  if (score >= 9) return "critical";
  if (score >= 7) return "high";
  if (score >= 4) return "medium";
  if (score > 0) return "low";
  return "unknown";
}

function licenseStrings(value: unknown): string[] {
  const result: string[] = [];
  for (const entry of asArray(value)) {
    if (typeof entry === "string") result.push(entry);
    else if (isObject(entry)) {
      const license = isObject(entry.license) ? entry.license : entry;
      const value = asString(license.id) ?? asString(license.name) ?? asString(entry.expression);
      if (value) result.push(value);
    }
  }
  return uniqueAssuranceValues(result);
}

interface ParsedBomComponent {
  bomRef: string;
  name: string;
  version: string;
  type: BomComponentType;
  supplier?: string;
  purl?: string;
  cpe?: string;
  licenses: string[];
}

function parseCycloneDx(root: JsonObject): ParsedBomComponent[] {
  if (String(root.bomFormat ?? "").toLowerCase() !== "cyclonedx") throw new Error("The document is not a CycloneDX BOM.");
  const components = asArray(root.components);
  if (components.length > MAX_IMPORT_RECORDS) throw new Error("The BOM exceeds the 10,000 component import limit.");
  return components.flatMap((entry, index) => {
    if (!isObject(entry)) return [];
    const name = asString(entry.name);
    const version = asString(entry.version);
    if (!name || !version) return [];
    const supplierObject = isObject(entry.supplier) ? entry.supplier : undefined;
    const purl = asString(entry.purl);
    return [{
      bomRef: asString(entry["bom-ref"]) ?? purl ?? `cyclonedx:${name}@${version}:${index + 1}`,
      name,
      version,
      type: normalizedComponentType(entry.type),
      supplier: asString(supplierObject?.name) ?? asString(entry.publisher) ?? asString(entry.author),
      purl,
      cpe: asString(entry.cpe),
      licenses: licenseStrings(entry.licenses),
    }];
  });
}

function parseSpdx(root: JsonObject): ParsedBomComponent[] {
  if (!String(root.spdxVersion ?? "").startsWith("SPDX-")) throw new Error("The document is not an SPDX BOM.");
  const packages = asArray(root.packages);
  if (packages.length > MAX_IMPORT_RECORDS) throw new Error("The BOM exceeds the 10,000 package import limit.");
  return packages.flatMap((entry, index) => {
    if (!isObject(entry)) return [];
    const name = asString(entry.name);
    const version = asString(entry.versionInfo);
    if (!name || !version) return [];
    let purl: string | undefined;
    let cpe: string | undefined;
    for (const reference of asArray(entry.externalRefs ?? entry.packageExternalReferences)) {
      if (!isObject(reference)) continue;
      const type = String(reference.referenceType ?? "").toLowerCase();
      const locator = asString(reference.referenceLocator);
      if (type.includes("purl")) purl = locator;
      if (type.includes("cpe")) cpe = locator;
    }
    const supplier = asString(entry.supplier)?.replace(/^(Organization|Person):\s*/i, "");
    const licenses = uniqueAssuranceValues([
      asString(entry.licenseConcluded),
      asString(entry.licenseDeclared),
    ].filter((value): value is string => !!value && value !== "NOASSERTION"));
    return [{
      bomRef: asString(entry.SPDXID) ?? purl ?? `spdx:${name}@${version}:${index + 1}`,
      name,
      version,
      type: "library",
      supplier,
      purl,
      cpe,
      licenses,
    }];
  });
}

export interface AssuranceImportPreview {
  format: AssuranceImportFormat;
  documentDigest: string;
  records: number;
  validRecords: number;
  summary: string;
}

export function previewAssuranceImport(document: string, format: AssuranceImportFormat): AssuranceImportPreview {
  const parsed = parseJsonDocument(document);
  if (format === "cycloneDx" || format === "spdx") {
    const sourceRecords = format === "cycloneDx" ? asArray(parsed.value.components).length : asArray(parsed.value.packages).length;
    const valid = format === "cycloneDx" ? parseCycloneDx(parsed.value) : parseSpdx(parsed.value);
    return {
      format,
      documentDigest: parsed.digest,
      records: sourceRecords,
      validRecords: valid.length,
      summary: `${valid.length} valid component${valid.length === 1 ? "" : "s"} ready to import`,
    };
  }
  const advisories = parseAdvisories(parsed.value, format);
  return {
    format,
    documentDigest: parsed.digest,
    records: advisories.recordsRead,
    validRecords: advisories.advisories.length,
    summary: `${advisories.advisories.length} CVE advisory record${advisories.advisories.length === 1 ? "" : "s"} ready to correlate`,
  };
}

function makeImportRecord(
  input: Omit<AssuranceImportRecord, "recordDigest">,
): AssuranceImportRecord {
  return sealed(input);
}

export function importBomDocument(
  project: Project,
  input: { format: "cycloneDx" | "spdx"; sourceName: string; document: string; integrationId?: string },
  actorId?: string,
  occurredAt = new Date().toISOString(),
  receiptId = generatedAssuranceId("import"),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "importAssuranceData");
  const state = continuousAssuranceStateOf(project);
  if (input.integrationId && !state.integrations.some((integration) => integration.id === input.integrationId)) {
    throw new Error("The selected ecosystem integration does not exist.");
  }
  const sourceName = input.sourceName.trim();
  if (!sourceName) throw new Error("An import source name is required.");
  const parsed = parseJsonDocument(input.document);
  const rawCount = input.format === "cycloneDx" ? asArray(parsed.value.components).length : asArray(parsed.value.packages).length;
  const candidates = input.format === "cycloneDx" ? parseCycloneDx(parsed.value) : parseSpdx(parsed.value);
  const warnings: string[] = [];
  if (candidates.length !== rawCount) warnings.push(`${rawCount - candidates.length} record(s) were skipped because name or version was missing.`);
  let added = 0;
  let updated = 0;
  const components = [...state.components];
  for (const candidate of candidates) {
    const existingIndex = components.findIndex((component) =>
      (!!candidate.purl && component.purl === candidate.purl)
      || component.bomRef === candidate.bomRef,
    );
    if (existingIndex >= 0) {
      const current = components[existingIndex];
      const next: BomComponent = {
        ...current,
        bomRef: candidate.bomRef,
        name: candidate.name,
        version: candidate.version,
        type: candidate.type,
        supplier: candidate.supplier,
        purl: candidate.purl,
        cpe: candidate.cpe,
        licenses: candidate.licenses,
        source: input.format,
        updatedAt: occurredAt,
      };
      const comparable = { ...current, updatedAt: occurredAt };
      if (canonicalJson(comparable) !== canonicalJson(next)) {
        components[existingIndex] = next;
        updated += 1;
      }
      continue;
    }
    components.push({
      id: generatedAssuranceId("component"),
      ...candidate,
      scope: "required",
      source: input.format,
      createdAt: occurredAt,
      updatedAt: occurredAt,
    });
    added += 1;
  }
  const receipt = makeImportRecord({
    id: receiptId,
    format: input.format,
    sourceName,
    integrationId: input.integrationId || undefined,
    documentDigest: parsed.digest,
    recordsRead: rawCount,
    recordsAdded: added,
    recordsUpdated: updated,
    warnings,
    importedBy: actor,
    importedAt: occurredAt,
  });
  const next = appendContinuousAssuranceAudit({
    ...state,
    components,
    importRecords: [...state.importRecords, receipt],
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "bom.imported",
    entityType: "import",
    entityId: receipt.id,
    summary: `${sourceName} imported ${added} and updated ${updated} BOM component${added + updated === 1 ? "" : "s"}`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

interface ParsedAdvisory {
  cveId: string;
  summary: string;
  severity: VulnerabilitySeverity;
  cvssScore?: number;
  purls: string[];
  packageNames: string[];
  /** CPE names an advisory keys on (NVD-style feeds) — correlated against `BomComponent.cpe`. */
  cpes: string[];
  references: string[];
  publishedAt?: string;
  modifiedAt?: string;
}

const CVSS3_VALUES: Record<string, Record<string, number>> = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  UI: { N: 0.85, R: 0.62 },
  CIA: { H: 0.56, L: 0.22, N: 0 },
};

/** CVSS v3.x Roundup — the integer-arithmetic form from the FIRST specification, used
 *  instead of `Math.ceil(x * 10) / 10` to avoid floating-point error at the boundary. */
function cvss3Roundup(value: number): number {
  const intInput = Math.round(value * 100_000);
  return intInput % 10_000 === 0 ? intInput / 100_000 : (Math.floor(intInput / 10_000) + 1) / 10;
}

/** Base score of a CVSS v3.0/v3.1 vector string via the official equations. Returns
 *  undefined for malformed vectors (missing metrics, unknown values) — never throws. */
function cvss3BaseScore(vector: string): number | undefined {
  if (!/^CVSS:3\.[01]\//.test(vector.trim())) return undefined;
  const metrics: Record<string, string> = {};
  for (const part of vector.trim().split("/").slice(1)) {
    const [key, value] = part.split(":");
    if (!key || !value || key in metrics) return undefined;
    metrics[key] = value;
  }
  const scope = metrics.S === "U" ? false : metrics.S === "C" ? true : undefined;
  const av = CVSS3_VALUES.AV[metrics.AV ?? ""];
  const ac = CVSS3_VALUES.AC[metrics.AC ?? ""];
  const ui = CVSS3_VALUES.UI[metrics.UI ?? ""];
  const c = CVSS3_VALUES.CIA[metrics.C ?? ""];
  const i = CVSS3_VALUES.CIA[metrics.I ?? ""];
  const a = CVSS3_VALUES.CIA[metrics.A ?? ""];
  const pr = scope === undefined ? undefined
    : metrics.PR === "N" ? 0.85
    : metrics.PR === "L" ? (scope ? 0.68 : 0.62)
    : metrics.PR === "H" ? (scope ? 0.5 : 0.27)
    : undefined;
  if (av === undefined || ac === undefined || ui === undefined || c === undefined || i === undefined || a === undefined || pr === undefined || scope === undefined) return undefined;
  const iscBase = 1 - (1 - c) * (1 - i) * (1 - a);
  const impact = scope ? 7.52 * (iscBase - 0.029) - 3.25 * Math.pow(iscBase - 0.02, 15) : 6.42 * iscBase;
  if (impact <= 0) return 0;
  const exploitability = 8.22 * av * ac * pr * ui;
  return cvss3Roundup(scope ? Math.min(1.08 * (impact + exploitability), 10) : Math.min(impact + exploitability, 10));
}

function cvssScoreFromOsv(entry: JsonObject): number | undefined {
  const database = isObject(entry.database_specific) ? entry.database_specific : undefined;
  const score = database?.cvss_score;
  if (typeof score === "number" && score >= 0 && score <= 10) return score;
  for (const severity of asArray(entry.severity)) {
    if (!isObject(severity)) continue;
    // Real OSV `severity[]` entries carry a CVSS vector string, not a bare number.
    if (asString(severity.type)?.startsWith("CVSS_V3")) {
      const vectorScore = cvss3BaseScore(asString(severity.score) ?? "");
      if (vectorScore !== undefined) return vectorScore;
      continue;
    }
    const numeric = Number(asString(severity.score));
    if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 10) return numeric;
  }
  return undefined;
}

function parseOsvEntry(entry: JsonObject): ParsedAdvisory | undefined {
  const aliases = [asString(entry.id), ...asArray(entry.aliases).map(asString)].filter((value): value is string => !!value);
  const cveId = aliases.map((value) => value.toUpperCase()).find((value) => CVE_ID.test(value));
  if (!cveId) return undefined;
  const purls: string[] = [];
  const packageNames: string[] = [];
  for (const affected of asArray(entry.affected)) {
    if (!isObject(affected) || !isObject(affected.package)) continue;
    const purl = asString(affected.package.purl);
    const name = asString(affected.package.name);
    if (purl) purls.push(purl);
    if (name) packageNames.push(name);
  }
  const references = asArray(entry.references).flatMap((reference) =>
    isObject(reference) && asString(reference.url) ? [asString(reference.url)!] : [],
  );
  const cvssScore = cvssScoreFromOsv(entry);
  const database = isObject(entry.database_specific) ? entry.database_specific : undefined;
  return {
    cveId,
    summary: asString(entry.summary) ?? asString(entry.details) ?? cveId,
    severity: normalizedSeverity(database?.severity, cvssScore),
    cvssScore,
    purls: uniqueAssuranceValues(purls),
    packageNames: uniqueAssuranceValues(packageNames),
    cpes: [],
    references: uniqueAssuranceValues(references),
    publishedAt: asString(entry.published),
    modifiedAt: asString(entry.modified),
  };
}

function parseGenericAdvisory(entry: JsonObject): ParsedAdvisory | undefined {
  const cveId = asString(entry.cveId ?? entry.cve ?? entry.id)?.toUpperCase();
  if (!cveId || !CVE_ID.test(cveId)) return undefined;
  const score = typeof entry.cvssScore === "number" ? entry.cvssScore : Number(asString(entry.cvssScore));
  const cvssScore = Number.isFinite(score) && score >= 0 && score <= 10 ? score : undefined;
  return {
    cveId,
    summary: asString(entry.summary) ?? asString(entry.description) ?? cveId,
    severity: normalizedSeverity(entry.severity, cvssScore),
    cvssScore,
    purls: uniqueAssuranceValues(asArray(entry.purls).map(asString).filter((value): value is string => !!value)),
    packageNames: uniqueAssuranceValues(asArray(entry.packageNames ?? entry.components).map(asString).filter((value): value is string => !!value)),
    cpes: uniqueAssuranceValues(asArray(entry.cpes).map(asString).filter((value): value is string => !!value)),
    references: uniqueAssuranceValues(asArray(entry.references ?? entry.referenceUrls).map((value) => isObject(value) ? asString(value.url) : asString(value)).filter((value): value is string => !!value)),
    publishedAt: asString(entry.publishedAt),
    modifiedAt: asString(entry.modifiedAt),
  };
}

function parseAdvisories(root: JsonObject, format: "osv" | "genericAdvisory"): { recordsRead: number; advisories: ParsedAdvisory[] } {
  const entries = format === "osv"
    ? (Array.isArray(root.vulns) ? root.vulns : [root])
    : asArray(root.vulnerabilities);
  if (entries.length > MAX_IMPORT_RECORDS) throw new Error("The advisory feed exceeds the 10,000 record import limit.");
  const advisories = entries.flatMap((entry) => {
    if (!isObject(entry)) return [];
    const parsed = format === "osv" ? parseOsvEntry(entry) : parseGenericAdvisory(entry);
    return parsed ? [parsed] : [];
  });
  return { recordsRead: entries.length, advisories };
}

export function importAdvisoryDocument(
  project: Project,
  input: { format: "osv" | "genericAdvisory"; sourceName: string; document: string; integrationId?: string },
  actorId?: string,
  occurredAt = new Date().toISOString(),
  receiptId = generatedAssuranceId("import"),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "importAssuranceData");
  const state = continuousAssuranceStateOf(project);
  if (input.integrationId && !state.integrations.some((integration) => integration.id === input.integrationId)) {
    throw new Error("The selected ecosystem integration does not exist.");
  }
  const sourceName = input.sourceName.trim();
  if (!sourceName) throw new Error("An advisory source name is required.");
  const parsed = parseJsonDocument(input.document);
  const feed = parseAdvisories(parsed.value, input.format);
  const warnings: string[] = [];
  if (feed.advisories.length !== feed.recordsRead) warnings.push(`${feed.recordsRead - feed.advisories.length} record(s) were skipped because no valid CVE id was present.`);
  let added = 0;
  let updated = 0;
  const vulnerabilities = [...state.vulnerabilities];
  for (const advisory of feed.advisories) {
    const componentIds = state.components.filter((component) =>
      (!!component.purl && advisory.purls.includes(component.purl))
      || (!!component.cpe && advisory.cpes.includes(component.cpe))
      || advisory.packageNames.some((name) => name.toLowerCase() === component.name.toLowerCase()),
    ).map((component) => component.id);
    if (componentIds.length === 0) {
      warnings.push(`${advisory.cveId} was not imported because it did not match a BOM component.`);
      continue;
    }
    const existingIndex = vulnerabilities.findIndex((vulnerability) => vulnerability.cveId === advisory.cveId);
    if (existingIndex >= 0) {
      const current = vulnerabilities[existingIndex];
      const next: VulnerabilityRecord = {
        ...current,
        summary: advisory.summary,
        source: sourceName,
        // "unknown" from the parsers means the feed carried no band (nor a score
        // to derive one from), not that the CVE got safer — preserve the band the
        // record already carries, mirroring the cvssScore fallback below.
        severity: advisory.severity === "unknown" ? current.severity : advisory.severity,
        cvssScore: advisory.cvssScore ?? current.cvssScore,
        componentIds: uniqueAssuranceValues([...current.componentIds, ...componentIds]),
        referenceUrls: uniqueAssuranceValues([...current.referenceUrls, ...advisory.references]),
        publishedAt: advisory.publishedAt ?? current.publishedAt,
        modifiedAt: advisory.modifiedAt ?? current.modifiedAt,
        updatedAt: occurredAt,
      };
      const comparable = { ...current, updatedAt: occurredAt };
      if (canonicalJson(comparable) !== canonicalJson(next)) {
        vulnerabilities[existingIndex] = next;
        updated += 1;
      }
      continue;
    }
    vulnerabilities.push({
      id: generatedAssuranceId("vulnerability"),
      cveId: advisory.cveId,
      summary: advisory.summary,
      source: sourceName,
      severity: advisory.severity,
      cvssScore: advisory.cvssScore,
      componentIds,
      referenceUrls: advisory.references,
      publishedAt: advisory.publishedAt,
      modifiedAt: advisory.modifiedAt,
      detectedAt: occurredAt,
      updatedAt: occurredAt,
    });
    added += 1;
  }
  const receipt = makeImportRecord({
    id: receiptId,
    format: input.format,
    sourceName,
    integrationId: input.integrationId || undefined,
    documentDigest: parsed.digest,
    recordsRead: feed.recordsRead,
    recordsAdded: added,
    recordsUpdated: updated,
    warnings: warnings.slice(0, 100),
    importedBy: actor,
    importedAt: occurredAt,
  });
  const next = appendContinuousAssuranceAudit({
    ...state,
    vulnerabilities,
    importRecords: [...state.importRecords, receipt],
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "advisory.imported",
    entityType: "import",
    entityId: receipt.id,
    summary: `${sourceName} correlated ${added + updated} CVE record${added + updated === 1 ? "" : "s"} to the BOM`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

export function latestAttackKnowledgeRevisions(state: ContinuousAssuranceState): AttackKnowledgeRevision[] {
  const latest = new Map<string, AttackKnowledgeRevision>();
  for (const revision of state.knowledgeRevisions) latest.set(revision.knowledgeId, revision);
  return [...latest.values()];
}

export function publishAttackKnowledge(
  project: Project,
  input: Pick<AttackKnowledgeRevision, "kind" | "status" | "title" | "description" | "source"> & Partial<Pick<AttackKnowledgeRevision, "knowledgeId" | "externalId" | "tags" | "preconditions" | "attackSteps" | "mitigations" | "componentTypes">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  revisionId = generatedAssuranceId("knowledgeRevision"),
  auditId = generatedAssuranceId("caudit"),
  newKnowledgeId = generatedAssuranceId("knowledge"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "manageKnowledge");
  const state = continuousAssuranceStateOf(project);
  const title = input.title.trim();
  const description = input.description.trim();
  if (!title || !description) throw new Error("Knowledge title and description are required.");
  const attackSteps = uniqueAssuranceValues(input.attackSteps);
  const mitigations = uniqueAssuranceValues(input.mitigations);
  if (attackSteps.length === 0 && mitigations.length === 0) throw new Error("Record at least one attack step or mitigation.");
  const previous = input.knowledgeId
    ? latestAttackKnowledgeRevisions(state).find((revision) => revision.knowledgeId === input.knowledgeId)
    : undefined;
  if (input.knowledgeId && !previous) throw new Error("The reusable knowledge entry does not exist.");
  const knowledgeId = previous?.knowledgeId ?? newKnowledgeId;
  const unsigned: Omit<AttackKnowledgeRevision, "recordDigest"> = {
    id: revisionId,
    knowledgeId,
    revision: (previous?.revision ?? 0) + 1,
    kind: input.kind,
    status: input.status,
    title,
    description,
    source: input.source,
    externalId: input.externalId?.trim() || undefined,
    tags: uniqueAssuranceValues(input.tags),
    preconditions: uniqueAssuranceValues(input.preconditions),
    attackSteps,
    mitigations,
    componentTypes: [...new Set(input.componentTypes ?? [])],
    createdBy: actor,
    createdAt: occurredAt,
  };
  const revision = sealed(unsigned);
  const next = appendContinuousAssuranceAudit({
    ...state,
    knowledgeRevisions: [...state.knowledgeRevisions, revision],
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "knowledge.published",
    entityType: "knowledge",
    entityId: knowledgeId,
    summary: `${title} revision ${revision.revision} published`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

function updateThreatFromKnowledge(
  project: Project,
  threatId: string,
  attackSteps: string[],
  mitigations: string[],
): { project: Project; found: boolean } {
  let found = false;
  const registry: Project = { ...project, controls: [...(project.controls ?? [])] };
  registry.items = project.items.map((item) => ({
    ...item,
    assets: item.assets.map((asset) => ({
      ...asset,
      threatScenarios: asset.threatScenarios.map((threat) => {
        if (threat.id !== threatId) return threat;
        found = true;
        const existingAttackSteps = threat.attackMethod?.split("\n").map((step) => step.trim()).filter(Boolean) ?? [];
        const attackMethod = uniqueAssuranceValues([...existingAttackSteps, ...attackSteps]).join("\n");
        const next: ThreatScenario = { ...threat, attackMethod: attackMethod || undefined, controlLinks: [...(threat.controlLinks ?? [])] };
        linkControlsByTitle(registry, next, mitigations);
        return next;
      }),
    })),
  }));
  return { project: registry, found };
}

export function applyAttackKnowledge(
  project: Project,
  revisionId: string,
  threatId: string,
  actorId?: string,
  note?: string,
  occurredAt = new Date().toISOString(),
  applicationId = generatedAssuranceId("knowledgeApplication"),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "manageKnowledge");
  const state = continuousAssuranceStateOf(project);
  const revision = state.knowledgeRevisions.find((candidate) => candidate.id === revisionId);
  const latest = revision
    ? latestAttackKnowledgeRevisions(state).find((candidate) => candidate.knowledgeId === revision.knowledgeId)
    : undefined;
  if (!revision || latest?.id !== revision.id || latest.status !== "active") {
    throw new Error("Select the latest active reusable knowledge revision.");
  }
  const applied = updateThreatFromKnowledge(project, threatId, revision.attackSteps, revision.mitigations);
  if (!applied.found) throw new Error("The target TARA threat does not exist.");
  const unsigned: Omit<AttackKnowledgeApplication, "recordDigest"> = {
    id: applicationId,
    knowledgeId: revision.knowledgeId,
    revisionId: revision.id,
    threatId,
    appliedAttackSteps: revision.attackSteps,
    appliedMitigations: revision.mitigations,
    note: note?.trim() || undefined,
    appliedBy: actor,
    appliedAt: occurredAt,
  };
  const application = sealed(unsigned);
  const next = appendContinuousAssuranceAudit({
    ...state,
    knowledgeApplications: [...state.knowledgeApplications, application],
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "knowledge.applied",
    entityType: "knowledgeApplication",
    entityId: application.id,
    summary: `${revision.title} revision ${revision.revision} applied to a TARA threat`,
  }, state);
  return withContinuousAssuranceState(applied.project, next, occurredAt);
}

export function createAssuranceMonitor(
  project: Project,
  input: Pick<AssuranceMonitor, "name" | "kind" | "cadence"> & Partial<Pick<AssuranceMonitor, "thresholdDays" | "integrationId">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  monitorId = generatedAssuranceId("monitor"),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "runMonitoring");
  const state = continuousAssuranceStateOf(project);
  const name = input.name.trim();
  if (!name) throw new Error("Monitor name is required.");
  if (input.thresholdDays !== undefined && (!Number.isInteger(input.thresholdDays) || input.thresholdDays < 1 || input.thresholdDays > 3650)) {
    throw new Error("Evidence freshness must be between 1 and 3650 days.");
  }
  if (input.integrationId && !state.integrations.some((integration) => integration.id === input.integrationId)) {
    throw new Error("The selected ecosystem integration does not exist.");
  }
  const monitor: AssuranceMonitor = {
    id: monitorId,
    name,
    kind: input.kind,
    cadence: input.cadence,
    status: "active",
    thresholdDays: input.kind === "evidenceFreshness" ? input.thresholdDays ?? 90 : undefined,
    integrationId: input.kind === "integrationHealth" ? input.integrationId : undefined,
    createdBy: actor,
    createdAt: occurredAt,
    updatedAt: occurredAt,
  };
  const next = appendContinuousAssuranceAudit({ ...state, monitors: [...state.monitors, monitor] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "monitor.created",
    entityType: "monitor",
    entityId: monitor.id,
    summary: `${name} monitor created`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

export function setAssuranceMonitorStatus(
  project: Project,
  monitorId: string,
  status: AssuranceMonitorStatus,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "runMonitoring");
  const state = continuousAssuranceStateOf(project);
  const monitor = state.monitors.find((candidate) => candidate.id === monitorId);
  if (!monitor) throw new Error("Assurance monitor not found.");
  if (monitor.status === status) return project;
  const monitors = state.monitors.map((candidate) => candidate.id === monitorId ? { ...candidate, status, updatedAt: occurredAt } : candidate);
  const next = appendContinuousAssuranceAudit({ ...state, monitors }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "monitor.updated",
    entityType: "monitor",
    entityId: monitor.id,
    summary: `${monitor.name} ${status === "active" ? "resumed" : "paused"}`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

type FindingDraft = Omit<AssuranceMonitorFinding, "id" | "monitorId" | "runId" | "status" | "createdAt" | "updatedAt">;

const FINDING_SEVERITY_RANK: Record<AssuranceMonitorFinding["severity"], number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

function vulnerabilityFindings(state: ContinuousAssuranceState): FindingDraft[] {
  const findings: FindingDraft[] = [];
  for (const vulnerability of state.vulnerabilities) {
    if (vulnerability.severity !== "high" && vulnerability.severity !== "critical") continue;
    const exposed = vulnerability.componentIds.filter((componentId) => {
      const vex = latestVexStatement(state, vulnerability.id, componentId);
      return !vex || vex.status === "affected" || vex.status === "underInvestigation";
    });
    if (!exposed.length) continue;
    const names = exposed.map((componentId) => {
      const component = state.components.find((candidate) => candidate.id === componentId);
      return component ? `${component.name} ${component.version}`.trim() : componentId;
    });
    findings.push({
      fingerprint: `vulnerability:${vulnerability.id}`,
      severity: vulnerability.severity,
      title: `${vulnerability.cveId} remains exposed`,
      detail: `${vulnerability.summary} Exposed: ${names.join(", ")}.`,
      vulnerabilityId: vulnerability.id,
      conditionKey: `components:${[...exposed].sort().join(",")}`,
    });
  }
  return findings;
}

function evidenceFreshnessFindings(state: ContinuousAssuranceState, thresholdDays: number, occurredAt: string): FindingDraft[] {
  const findings: FindingDraft[] = [];
  const cutoff = new Date(occurredAt).getTime() - thresholdDays * 86_400_000;
  for (const component of state.components) {
    let newest: { id: string; executedAt: string } | undefined;
    for (const evidence of state.testEvidence) {
      if (!evidence.componentIds.includes(component.id)) continue;
      if (!newest || new Date(evidence.executedAt).getTime() > new Date(newest.executedAt).getTime()) newest = evidence;
    }
    if (newest && new Date(newest.executedAt).getTime() >= cutoff) continue;
    findings.push({
      fingerprint: `evidence:${component.id}`,
      severity: newest ? "medium" : "high",
      title: `${component.name} evidence is ${newest ? "stale" : "missing"}`,
      detail: newest ? `Latest linked evidence was executed ${newest.executedAt}.` : `No test evidence is linked to ${component.name} ${component.version}.`,
      componentId: component.id,
      evidenceId: newest?.id,
    });
  }
  return findings;
}

function baselineDriftFindings(project: Project, state: ContinuousAssuranceState): FindingDraft[] {
  const baseline = project.governance?.baselines[project.governance.baselines.length - 1];
  if (!baseline) return [{
    fingerprint: "baseline:missing",
    severity: "medium",
    title: "No release baseline exists",
    detail: "Seal a governance baseline before using component drift as a release signal.",
  }];
  const baselineComponents = baseline.snapshot.continuousAssurance?.components ?? [];
  const byRef = new Map(baselineComponents.map((component) => [component.bomRef, component]));
  const findings: FindingDraft[] = [];
  for (const component of state.components) {
    const sealed = byRef.get(component.bomRef);
    if (!sealed) findings.push({
      fingerprint: `baseline:new:${component.id}`,
      severity: "medium",
      title: `${component.name} was added after ${baseline.name}`,
      detail: `${component.name} ${component.version} is not present in the latest sealed BOM baseline.`,
      componentId: component.id,
    });
    else if (sealed.version !== component.version) findings.push({
      fingerprint: `baseline:version:${component.id}`,
      severity: "high",
      title: `${component.name} version drift`,
      detail: `Baseline ${baseline.name} seals ${sealed.version}; the current BOM records ${component.version}.`,
      componentId: component.id,
    });
  }
  return findings;
}

function integrationHealthFindings(state: ContinuousAssuranceState, integrationId?: string): FindingDraft[] {
  const integrations = state.integrations.filter((integration) =>
    integration.status === "active" && (!integrationId || integration.id === integrationId),
  );
  if (integrationId && integrations.length === 0) return [{
    fingerprint: `integration:${integrationId}:inactive`,
    severity: "medium",
    title: "Selected integration is not active",
    detail: "Resume or replace the connector before relying on its assurance feed.",
    integrationId,
  }];
  return integrations.flatMap((integration) => {
    const latest = [...state.integrationSyncs].reverse().find((sync) => sync.integrationId === integration.id);
    if (latest?.status === "success") return [];
    return [{
      fingerprint: `integration:${integration.id}`,
      severity: latest?.status === "failed" ? "high" : "medium",
      title: `${integration.name} has no healthy sync`,
      detail: latest?.summary ?? "No successful sync receipt has been recorded.",
      integrationId: integration.id,
    } satisfies FindingDraft];
  });
}

export function runAssuranceMonitor(
  project: Project,
  monitorId: string,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  runId = generatedAssuranceId("monitorRun"),
  auditId = generatedAssuranceId("caudit"),
  findingIds?: string[],
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "runMonitoring");
  const state = continuousAssuranceStateOf(project);
  const monitor = state.monitors.find((candidate) => candidate.id === monitorId);
  if (!monitor) throw new Error("Assurance monitor not found.");
  if (monitor.status !== "active") throw new Error("Resume the monitor before running it.");
  let drafts: FindingDraft[];
  if (monitor.kind === "vulnerabilityExposure") drafts = vulnerabilityFindings(state);
  else if (monitor.kind === "evidenceFreshness") drafts = evidenceFreshnessFindings(state, monitor.thresholdDays ?? 90, occurredAt);
  else if (monitor.kind === "baselineDrift") drafts = baselineDriftFindings(project, state);
  else drafts = integrationHealthFindings(state, monitor.integrationId);
  const existingOpen = new Map(state.monitorFindings
    .filter((finding) => finding.monitorId === monitor.id && finding.status !== "resolved")
    .map((finding) => [finding.fingerprint, finding]));
  // An engineer's resolution is a decision about the condition as it stood. While that
  // condition persists without a break (the monitor's previous run still listed the
  // resolved finding) and has not escalated in severity, changed in kind (title) or
  // changed in scope (`conditionKey`: for a vulnerability, which components are exposed),
  // the run carries the decision forward instead of raising a duplicate. A condition that
  // cleared in between, or changed, is raised again as a new finding. A finding resolved
  // before scope was recorded has no key, so a scoped condition is raised once more.
  const previousRun = [...state.monitorRuns].reverse().find((run) => run.monitorId === monitor.id);
  const previousIds = new Set(previousRun?.findingIds ?? []);
  const decided = new Map(state.monitorFindings
    .filter((finding) => finding.monitorId === monitor.id && finding.status === "resolved" && previousIds.has(finding.id))
    .map((finding) => [finding.fingerprint, finding]));
  const activeFingerprints = new Set(drafts.map((draft) => draft.fingerprint));
  const newFindings: AssuranceMonitorFinding[] = [];
  let carried = 0;
  const activeFindingIds = drafts.map((draft, index) => {
    const existing = existingOpen.get(draft.fingerprint);
    if (existing) return existing.id;
    const decision = decided.get(draft.fingerprint);
    if (decision && decision.title === draft.title && decision.conditionKey === draft.conditionKey
      && FINDING_SEVERITY_RANK[draft.severity] <= FINDING_SEVERITY_RANK[decision.severity]) {
      carried += 1;
      return decision.id;
    }
    const finding: AssuranceMonitorFinding = {
      ...draft,
      id: findingIds?.[index] ?? generatedAssuranceId("finding"),
      monitorId: monitor.id,
      runId,
      status: "open",
      createdAt: occurredAt,
      updatedAt: occurredAt,
    };
    newFindings.push(finding);
    return finding.id;
  });
  let autoResolved = 0;
  const monitorFindings = state.monitorFindings.map((finding) => {
    if (finding.monitorId !== monitor.id || finding.status === "resolved" || activeFingerprints.has(finding.fingerprint)) return finding;
    autoResolved += 1;
    return {
      ...finding,
      status: "resolved" as const,
      ownerId: actor,
      decisionNote: "Automatically resolved when the monitor condition cleared.",
      updatedAt: occurredAt,
    };
  });
  const raised = drafts.length - carried;
  const carriedText = `${carried} condition${carried === 1 ? " is" : "s are"} still present and stay${carried === 1 ? "s" : ""} resolved by an engineer decision.`;
  const unsigned: Omit<AssuranceMonitorRun, "recordDigest"> = {
    id: runId,
    monitorId: monitor.id,
    status: raised ? "attention" : "healthy",
    summary: raised
      ? `${raised} assurance finding${raised === 1 ? " requires" : "s require"} attention.${carried ? ` ${carriedText}` : ""}`
      : carried
        ? `No new findings. ${carriedText}`
        : autoResolved
        ? `No active findings; ${autoResolved} prior finding${autoResolved === 1 ? "" : "s"} automatically resolved.`
        : "No assurance findings detected.",
    findingIds: activeFindingIds,
    startedAt: occurredAt,
    completedAt: occurredAt,
    recordedBy: actor,
  };
  const run = sealed(unsigned);
  const next = appendContinuousAssuranceAudit({
    ...state,
    monitorRuns: [...state.monitorRuns, run],
    monitorFindings: [...monitorFindings, ...newFindings],
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "monitor.run",
    entityType: "monitorRun",
    entityId: run.id,
    summary: `${monitor.name} completed with ${run.status} status`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

/**
 * Card text for a monitor's latest run. The stored run summary is sealed at run time, so it goes
 * stale as findings are resolved; for an "attention" run, recount the run's findings that are
 * still unresolved. Display only: monitor logic and the sealed receipt are unchanged.
 */
export function monitorRunDisplaySummary(
  run: { status: string; summary: string; findingIds: readonly string[] },
  findings: readonly { id: string; status: AssuranceFindingStatus }[],
): string {
  if (run.status !== "attention") return run.summary;
  const byId = new Map(findings.map((finding) => [finding.id, finding.status]));
  const active = run.findingIds.filter((id) => byId.has(id) && byId.get(id) !== "resolved").length;
  if (active === 0) return "All findings from the last run are resolved.";
  return `${active} assurance finding${active === 1 ? " requires" : "s require"} attention.`;
}

const FINDING_TRANSITIONS: Record<AssuranceFindingStatus, readonly AssuranceFindingStatus[]> = {
  open: ["acknowledged", "resolved"],
  acknowledged: ["resolved"],
  resolved: [],
};

export function setAssuranceFindingStatus(
  project: Project,
  findingId: string,
  status: AssuranceFindingStatus,
  actorId?: string,
  decisionNote?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "runMonitoring");
  const state = continuousAssuranceStateOf(project);
  const finding = state.monitorFindings.find((candidate) => candidate.id === findingId);
  if (!finding) throw new Error("Assurance finding not found.");
  if (!FINDING_TRANSITIONS[finding.status].includes(status)) throw new Error(`Finding cannot move from ${finding.status} to ${status}.`);
  const note = decisionNote?.trim() || undefined;
  if (status === "resolved" && !note) throw new Error("A resolution note is required.");
  const monitorFindings = state.monitorFindings.map((candidate) => candidate.id === findingId ? {
    ...candidate,
    status,
    ownerId: actor,
    decisionNote: note ?? candidate.decisionNote,
    updatedAt: occurredAt,
  } : candidate);
  const next = appendContinuousAssuranceAudit({ ...state, monitorFindings }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "finding.statusChanged",
    entityType: "finding",
    entityId: finding.id,
    summary: `${finding.title} marked ${FINDING_STATUS_LABELS[status].toLowerCase()}`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

function normalizedEndpoint(endpoint: string | undefined): string | undefined {
  const value = endpoint?.trim();
  if (!value) return undefined;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) throw new Error("Integration endpoint must be an absolute URI.");
  if (/^https?:\/\//i.test(value)) {
    const url = new URL(value);
    if (url.username || url.password) throw new Error("Do not place credentials in an integration endpoint.");
  }
  return value;
}

export function createEcosystemIntegration(
  project: Project,
  input: Pick<EcosystemIntegration, "name" | "kind" | "direction"> & Partial<Pick<EcosystemIntegration, "endpoint">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  integrationId = generatedAssuranceId("integration"),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "manageIntegrations");
  const state = continuousAssuranceStateOf(project);
  const name = input.name.trim();
  if (!name) throw new Error("Integration name is required.");
  const integration: EcosystemIntegration = {
    id: integrationId,
    name,
    kind: input.kind,
    direction: input.direction,
    status: "active",
    endpoint: normalizedEndpoint(input.endpoint),
    createdBy: actor,
    createdAt: occurredAt,
    updatedAt: occurredAt,
  };
  const next = appendContinuousAssuranceAudit({ ...state, integrations: [...state.integrations, integration] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "integration.created",
    entityType: "integration",
    entityId: integration.id,
    summary: `${name} ${ECOSYSTEM_INTEGRATION_KIND_LABELS[input.kind]} integration created`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

export function setEcosystemIntegrationStatus(
  project: Project,
  integrationId: string,
  status: EcosystemIntegrationStatus,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "manageIntegrations");
  const state = continuousAssuranceStateOf(project);
  const integration = state.integrations.find((candidate) => candidate.id === integrationId);
  if (!integration) throw new Error("Ecosystem integration not found.");
  if (integration.status === status) return project;
  const integrations = state.integrations.map((candidate) => candidate.id === integrationId ? { ...candidate, status, updatedAt: occurredAt } : candidate);
  const next = appendContinuousAssuranceAudit({ ...state, integrations }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "integration.statusChanged",
    entityType: "integration",
    entityId: integration.id,
    summary: `${integration.name} ${status === "active" ? "resumed" : "paused"}`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

export function recordIntegrationSync(
  project: Project,
  integrationId: string,
  input: Pick<IntegrationSyncReceipt, "status" | "summary"> & Partial<Pick<IntegrationSyncReceipt, "recordsRead" | "recordsWritten" | "externalReference" | "startedAt">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  receiptId = generatedAssuranceId("integrationSync"),
  auditId = generatedAssuranceId("caudit"),
): Project {
  const actor = requireContinuousAssurancePermission(project, actorId, "manageIntegrations");
  const state = continuousAssuranceStateOf(project);
  const integration = state.integrations.find((candidate) => candidate.id === integrationId);
  if (!integration) throw new Error("Ecosystem integration not found.");
  const summary = input.summary.trim();
  if (!summary) throw new Error("Sync summary is required.");
  const recordsRead = input.recordsRead ?? 0;
  const recordsWritten = input.recordsWritten ?? 0;
  if (!Number.isInteger(recordsRead) || recordsRead < 0 || !Number.isInteger(recordsWritten) || recordsWritten < 0) {
    throw new Error("Sync record counts must be non-negative whole numbers.");
  }
  const unsigned: Omit<IntegrationSyncReceipt, "recordDigest"> = {
    id: receiptId,
    integrationId,
    status: input.status,
    summary,
    recordsRead,
    recordsWritten,
    externalReference: input.externalReference?.trim() || undefined,
    startedAt: input.startedAt ?? occurredAt,
    completedAt: occurredAt,
    recordedBy: actor,
  };
  const receipt = sealed(unsigned);
  const next = appendContinuousAssuranceAudit({ ...state, integrationSyncs: [...state.integrationSyncs, receipt] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "integration.syncRecorded",
    entityType: "integrationSync",
    entityId: receipt.id,
    summary: `${integration.name} sync recorded as ${INTEGRATION_SYNC_STATUS_LABELS[input.status].toLowerCase()}`,
  }, state);
  return withContinuousAssuranceState(project, next, occurredAt);
}

export function continuousOperationsSummary(state: ContinuousAssuranceState) {
  const latestKnowledge = latestAttackKnowledgeRevisions(state);
  const openFindings = state.monitorFindings.filter((finding) => finding.status !== "resolved");
  return {
    knowledgeEntries: latestKnowledge.length,
    activeKnowledge: latestKnowledge.filter((revision) => revision.status === "active").length,
    applications: state.knowledgeApplications.length,
    imports: state.importRecords.length,
    activeMonitors: state.monitors.filter((monitor) => monitor.status === "active").length,
    monitorRuns: state.monitorRuns.length,
    openFindings: openFindings.length,
    criticalFindings: openFindings.filter((finding) => finding.severity === "critical" || finding.severity === "high").length,
    integrations: state.integrations.length,
    healthyIntegrations: state.integrations.filter((integration) => {
      if (integration.status !== "active") return false;
      const latest = [...state.integrationSyncs].reverse().find((sync) => sync.integrationId === integration.id);
      return latest?.status === "success";
    }).length,
  };
}
