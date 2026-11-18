import type {
  BomComponent,
  BomComponentType,
  ChangeImpactAssessment,
  ChangeImpactLevel,
  ChangeImpactStatus,
  ContinuousAssuranceAuditEntry,
  ContinuousAssuranceState,
  GovernancePermission,
  Project,
  TestEvidenceOutcome,
  TestEvidenceRecord,
  TestEvidenceType,
  VexJustification,
  VexStatement,
  VexStatus,
  VulnerabilityRecord,
  VulnerabilitySeverity,
} from "./types";
import {
  GovernanceAuthorizationError,
  canonicalJson,
  governanceMemberCan,
  sha256,
} from "./governance";

export const CONTINUOUS_ASSURANCE_SCHEMA_VERSION = 2 as const;
export const CONTINUOUS_ASSURANCE_GENESIS_HASH = "0".repeat(64);

export const BOM_COMPONENT_TYPE_LABELS: Record<BomComponentType, string> = {
  application: "Application",
  framework: "Framework",
  library: "Library",
  operatingSystem: "Operating system",
  device: "Device",
  firmware: "Firmware",
  file: "File",
  container: "Container",
};

export const VULNERABILITY_SEVERITY_LABELS: Record<VulnerabilitySeverity, string> = {
  unknown: "Unknown",
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const VEX_STATUS_LABELS: Record<VexStatus, string> = {
  affected: "Affected",
  notAffected: "Not affected",
  fixed: "Fixed",
  underInvestigation: "Under investigation",
};

export const VEX_JUSTIFICATION_LABELS: Record<VexJustification, string> = {
  componentNotPresent: "Component not present",
  vulnerableCodeNotPresent: "Vulnerable code not present",
  vulnerableCodeNotInExecutePath: "Vulnerable code not in execution path",
  vulnerableCodeCannotBeControlledByAdversary: "Vulnerable code cannot be controlled by an adversary",
  inlineMitigationsAlreadyExist: "Inline mitigations already exist",
};

export const TEST_EVIDENCE_TYPE_LABELS: Record<TestEvidenceType, string> = {
  unit: "Unit test",
  integration: "Integration test",
  system: "System test",
  e2e: "End-to-end test",
  penetration: "Penetration test",
  fuzz: "Fuzz test",
  staticAnalysis: "Static analysis",
  dynamicAnalysis: "Dynamic analysis",
  supplier: "Supplier evidence",
};

export const TEST_EVIDENCE_OUTCOME_LABELS: Record<TestEvidenceOutcome, string> = {
  passed: "Passed",
  failed: "Failed",
  blocked: "Blocked",
  notRun: "Not run",
};

export const CHANGE_IMPACT_STATUS_LABELS: Record<ChangeImpactStatus, string> = {
  draft: "Draft",
  inReview: "In review",
  changesRequested: "Changes requested",
  approved: "Approved",
  implemented: "Implemented",
};

export const CHANGE_IMPACT_LEVEL_LABELS: Record<ChangeImpactLevel, string> = {
  none: "None",
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

const CVE_ID = /^CVE-\d{4}-\d{4,}$/;

function generatedId(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : Math.random().toString(36).slice(2, 18);
  return `${prefix}_${random}`;
}

function uniqueTrimmed(values: readonly string[] | undefined): string[] {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))];
}

function assuranceStateHash(state: ContinuousAssuranceState): string {
  return sha256(canonicalJson({
    schemaVersion: state.schemaVersion,
    components: state.components,
    vulnerabilities: state.vulnerabilities,
    vexStatements: state.vexStatements,
    testEvidence: state.testEvidence,
    changeImpacts: state.changeImpacts,
    knowledgeRevisions: state.knowledgeRevisions,
    knowledgeApplications: state.knowledgeApplications,
    importRecords: state.importRecords,
    monitors: state.monitors,
    monitorRuns: state.monitorRuns,
    monitorFindings: state.monitorFindings,
    integrations: state.integrations,
    integrationSyncs: state.integrationSyncs,
  }));
}

function auditHash(entry: Omit<ContinuousAssuranceAuditEntry, "hash">): string {
  return sha256(canonicalJson(entry));
}

export interface ContinuousAssuranceVerification {
  valid: boolean;
  brokenAt?: number;
  reason?: string;
}

export function verifyTestEvidence(record: TestEvidenceRecord): boolean {
  const { recordDigest, ...unsigned } = record;
  return recordDigest === sha256(canonicalJson(unsigned));
}

export function validTestEvidence(record: TestEvidenceRecord): boolean {
  return (record.testedBuild === undefined || typeof record.testedBuild === "string")
    && Number.isFinite(Date.parse(record.executedAt))
    && Number.isFinite(Date.parse(record.recordedAt))
    && verifyTestEvidence(record);
}

export function verifySealedAssuranceRecord<T extends { recordDigest: string }>(record: T): boolean {
  const { recordDigest, ...unsigned } = record;
  return recordDigest === sha256(canonicalJson(unsigned));
}

export function verifyContinuousAssuranceHistory(state: ContinuousAssuranceState): ContinuousAssuranceVerification {
  if (state.auditLog.length === 0) return { valid: false, brokenAt: 1, reason: "The continuous-assurance genesis entry is missing." };
  const ids = new Set<string>();
  let previousHash = CONTINUOUS_ASSURANCE_GENESIS_HASH;
  for (let index = 0; index < state.auditLog.length; index += 1) {
    const entry = state.auditLog[index];
    if (ids.has(entry.id)) return { valid: false, brokenAt: index + 1, reason: "An audit entry id is duplicated." };
    ids.add(entry.id);
    if (entry.sequence !== index + 1) return { valid: false, brokenAt: index + 1, reason: "The audit sequence is not contiguous." };
    if (entry.previousHash !== previousHash) return { valid: false, brokenAt: index + 1, reason: "The continuous-assurance hash chain is broken." };
    const { hash, ...unsigned } = entry;
    if (hash !== auditHash(unsigned)) return { valid: false, brokenAt: index + 1, reason: "A continuous-assurance audit entry was modified." };
    previousHash = hash;
  }
  const finalEntry = state.auditLog[state.auditLog.length - 1];
  if (finalEntry.stateHash !== assuranceStateHash(state)) {
    return { valid: false, brokenAt: finalEntry.sequence, reason: "The assurance records no longer match the sealed history." };
  }
  if (!(state.testEvidence ?? []).every(verifyTestEvidence)) {
    return { valid: false, brokenAt: finalEntry.sequence, reason: "A test-evidence record digest does not match its contents." };
  }
  if (state.testEvidence?.some(record => record.testedBuild !== undefined && typeof record.testedBuild !== "string")) {
    return { valid: false, brokenAt: finalEntry.sequence, reason: "A test-evidence build identifier must be text." };
  }
  const sealedRecords = [
    ...(state.knowledgeRevisions ?? []),
    ...(state.knowledgeApplications ?? []),
    ...(state.importRecords ?? []),
    ...(state.monitorRuns ?? []),
    ...(state.integrationSyncs ?? []),
  ];
  if (!sealedRecords.every(verifySealedAssuranceRecord)) {
    return { valid: false, brokenAt: finalEntry.sequence, reason: "A Phase 6 assurance receipt digest does not match its contents." };
  }
  return { valid: true };
}

function emptyState(): ContinuousAssuranceState {
  return {
    schemaVersion: CONTINUOUS_ASSURANCE_SCHEMA_VERSION,
    components: [],
    vulnerabilities: [],
    vexStatements: [],
    testEvidence: [],
    changeImpacts: [],
    knowledgeRevisions: [],
    knowledgeApplications: [],
    importRecords: [],
    monitors: [],
    monitorRuns: [],
    monitorFindings: [],
    integrations: [],
    integrationSyncs: [],
    auditLog: [],
  };
}

function appendAudit(
  state: ContinuousAssuranceState,
  entry: Omit<ContinuousAssuranceAuditEntry, "sequence" | "previousHash" | "stateHash" | "hash">,
  previousState?: ContinuousAssuranceState,
): ContinuousAssuranceState {
  if (state.auditLog.length > 0) {
    const verification = verifyContinuousAssuranceHistory(previousState ?? state);
    if (!verification.valid) throw new Error(`Continuous-assurance history failed verification: ${verification.reason}`);
  }
  const previousHash = state.auditLog[state.auditLog.length - 1]?.hash ?? CONTINUOUS_ASSURANCE_GENESIS_HASH;
  const unsigned: Omit<ContinuousAssuranceAuditEntry, "hash"> = {
    ...entry,
    sequence: state.auditLog.length + 1,
    previousHash,
    stateHash: assuranceStateHash(state),
  };
  return { ...state, auditLog: [...state.auditLog, { ...unsigned, hash: auditHash(unsigned) }] };
}

export function ensureProjectContinuousAssurance(
  project: Project,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("caudit"),
): Project {
  if (project.continuousAssurance) {
    const existing = project.continuousAssurance as ContinuousAssuranceState & { schemaVersion: number };
    if (existing.schemaVersion === CONTINUOUS_ASSURANCE_SCHEMA_VERSION) return project;
    if (existing.schemaVersion !== 1) throw new Error(`Unsupported continuous-assurance schema version ${existing.schemaVersion}.`);
    const verification = verifyContinuousAssuranceHistory(existing);
    if (!verification.valid) throw new Error(`Cannot upgrade invalid continuous-assurance history: ${verification.reason}`);
    const migrated: ContinuousAssuranceState = {
      ...existing,
      schemaVersion: CONTINUOUS_ASSURANCE_SCHEMA_VERSION,
      knowledgeRevisions: [],
      knowledgeApplications: [],
      importRecords: [],
      monitors: [],
      monitorRuns: [],
      monitorFindings: [],
      integrations: [],
      integrationSyncs: [],
    };
    const state = appendAudit(migrated, {
      id: auditId,
      occurredAt,
      action: "continuousAssurance.upgraded",
      entityType: "continuousAssurance",
      entityId: project.id,
      summary: "Continuous assurance upgraded for reusable knowledge, monitoring, and integrations",
    }, existing);
    return { ...project, continuousAssurance: state };
  }
  const state = appendAudit(emptyState(), {
    id: auditId,
    occurredAt,
    action: "continuousAssurance.initialized",
    entityType: "continuousAssurance",
    entityId: project.id,
    summary: "Continuous-assurance controls initialized",
  });
  return { ...project, continuousAssurance: state };
}

function stateOf(project: Project): ContinuousAssuranceState {
  if (!project.continuousAssurance) throw new Error("Continuous assurance has not been initialized.");
  return project.continuousAssurance;
}

function requirePermission(project: Project, actorId: string | undefined, permission: GovernancePermission): string {
  const governance = project.governance;
  if (!governance || !governanceMemberCan(governance, actorId, permission)) {
    throw new GovernanceAuthorizationError(`The active role is not permitted to ${permission.replace(/([A-Z])/g, " $1").toLowerCase()}.`);
  }
  return actorId!;
}

function withState(project: Project, state: ContinuousAssuranceState, updatedAt: string): Project {
  return { ...project, continuousAssurance: state, updatedAt };
}

function assertKnownIds(label: string, values: readonly string[], known: ReadonlySet<string>): void {
  const missing = values.find((value) => !known.has(value));
  if (missing) throw new Error(`${label} ${missing} does not exist in this project.`);
}

function projectThreatIds(project: Project): Set<string> {
  return new Set(project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.map((threat) => threat.id))));
}

function projectControlIds(project: Project): Set<string> {
  return new Set((project.controls ?? []).map((control) => control.id));
}

// Phase 6 operations live in a separate module, but share this subsystem's
// single authorization and cryptographic append path. Export narrow aliases
// rather than duplicating either invariant there.
export {
  appendAudit as appendContinuousAssuranceAudit,
  generatedId as generatedAssuranceId,
  requirePermission as requireContinuousAssurancePermission,
  stateOf as continuousAssuranceStateOf,
  uniqueTrimmed as uniqueAssuranceValues,
  withState as withContinuousAssuranceState,
};

export function addBomComponent(
  project: Project,
  input: Pick<BomComponent, "name" | "version" | "type"> & Partial<Pick<BomComponent, "bomRef" | "scope" | "supplier" | "purl" | "cpe" | "licenses" | "source">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  componentId = generatedId("component"),
  auditId = generatedId("caudit"),
): Project {
  const actor = requirePermission(project, actorId, "manageInventory");
  const state = stateOf(project);
  const name = input.name.trim();
  const version = input.version.trim();
  const bomRef = input.bomRef?.trim() || componentId;
  if (!name) throw new Error("Component name is required.");
  if (!version) throw new Error("Component version is required.");
  if (state.components.some((component) => component.id === componentId)) throw new Error("Component id already exists.");
  if (state.components.some((component) => component.bomRef === bomRef)) throw new Error("BOM reference must be unique.");
  const component: BomComponent = {
    id: componentId,
    bomRef,
    name,
    version,
    type: input.type,
    scope: input.scope ?? "required",
    supplier: input.supplier?.trim() || undefined,
    purl: input.purl?.trim() || undefined,
    cpe: input.cpe?.trim() || undefined,
    licenses: uniqueTrimmed(input.licenses),
    source: input.source ?? "manual",
    createdAt: occurredAt,
    updatedAt: occurredAt,
  };
  const next = appendAudit({ ...state, components: [...state.components, component] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "component.added",
    entityType: "component",
    entityId: componentId,
    summary: `${name} ${version} added to the BOM`,
  }, state);
  return withState(project, next, occurredAt);
}

export function updateBomComponent(
  project: Project,
  componentId: string,
  input: Partial<Pick<BomComponent, "name" | "version" | "type" | "scope" | "supplier" | "purl" | "cpe" | "licenses">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("caudit"),
): Project {
  const actor = requirePermission(project, actorId, "manageInventory");
  const state = stateOf(project);
  const current = state.components.find((component) => component.id === componentId);
  if (!current) throw new Error("BOM component not found.");
  const updated: BomComponent = {
    ...current,
    name: input.name === undefined ? current.name : input.name.trim(),
    version: input.version === undefined ? current.version : input.version.trim(),
    type: input.type ?? current.type,
    scope: input.scope ?? current.scope,
    supplier: input.supplier === undefined ? current.supplier : input.supplier.trim() || undefined,
    purl: input.purl === undefined ? current.purl : input.purl.trim() || undefined,
    cpe: input.cpe === undefined ? current.cpe : input.cpe.trim() || undefined,
    licenses: input.licenses === undefined ? current.licenses : uniqueTrimmed(input.licenses),
    updatedAt: occurredAt,
  };
  if (!updated.name || !updated.version) throw new Error("Component name and version are required.");
  const comparableCurrent = { ...current, updatedAt: occurredAt };
  if (canonicalJson(comparableCurrent) === canonicalJson(updated)) return project;
  const next = appendAudit({
    ...state,
    components: state.components.map((component) => component.id === componentId ? updated : component),
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "component.updated",
    entityType: "component",
    entityId: componentId,
    summary: `${updated.name} BOM metadata updated`,
  }, state);
  return withState(project, next, occurredAt);
}

export function addVulnerability(
  project: Project,
  input: Pick<VulnerabilityRecord, "cveId" | "summary" | "severity" | "componentIds"> & Partial<Pick<VulnerabilityRecord, "source" | "cvssScore" | "fixedVersion" | "referenceUrls" | "publishedAt" | "modifiedAt">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  vulnerabilityId = generatedId("vulnerability"),
  auditId = generatedId("caudit"),
): Project {
  const actor = requirePermission(project, actorId, "triageVulnerabilities");
  const state = stateOf(project);
  const cveId = input.cveId.trim().toUpperCase();
  const summary = input.summary.trim();
  const componentIds = uniqueTrimmed(input.componentIds);
  if (!CVE_ID.test(cveId)) throw new Error("Enter a valid CVE id such as CVE-2026-12345.");
  if (!summary) throw new Error("Vulnerability summary is required.");
  if (componentIds.length === 0) throw new Error("Link at least one affected component.");
  if (input.cvssScore !== undefined && (input.cvssScore < 0 || input.cvssScore > 10)) throw new Error("CVSS score must be between 0 and 10.");
  if (state.vulnerabilities.some((vulnerability) => vulnerability.cveId === cveId)) throw new Error(`${cveId} is already tracked.`);
  assertKnownIds("Component", componentIds, new Set(state.components.map((component) => component.id)));
  const vulnerability: VulnerabilityRecord = {
    id: vulnerabilityId,
    cveId,
    summary,
    source: input.source?.trim() || "Manual advisory",
    severity: input.severity,
    cvssScore: input.cvssScore,
    componentIds,
    fixedVersion: input.fixedVersion?.trim() || undefined,
    referenceUrls: uniqueTrimmed(input.referenceUrls),
    publishedAt: input.publishedAt || undefined,
    modifiedAt: input.modifiedAt || undefined,
    detectedAt: occurredAt,
    updatedAt: occurredAt,
  };
  const next = appendAudit({ ...state, vulnerabilities: [...state.vulnerabilities, vulnerability] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "vulnerability.added",
    entityType: "vulnerability",
    entityId: vulnerabilityId,
    summary: `${cveId} added with ${VULNERABILITY_SEVERITY_LABELS[input.severity].toLowerCase()} severity`,
  }, state);
  return withState(project, next, occurredAt);
}

export function updateVulnerability(
  project: Project,
  vulnerabilityId: string,
  input: Partial<Pick<VulnerabilityRecord, "summary" | "source" | "severity" | "cvssScore" | "componentIds" | "fixedVersion" | "referenceUrls" | "publishedAt" | "modifiedAt">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("caudit"),
): Project {
  const actor = requirePermission(project, actorId, "triageVulnerabilities");
  const state = stateOf(project);
  const current = state.vulnerabilities.find((vulnerability) => vulnerability.id === vulnerabilityId);
  if (!current) throw new Error("Vulnerability record not found.");
  if (input.cvssScore !== undefined && (input.cvssScore < 0 || input.cvssScore > 10)) throw new Error("CVSS score must be between 0 and 10.");
  const componentIds = input.componentIds === undefined ? current.componentIds : uniqueTrimmed(input.componentIds);
  if (componentIds.length === 0) throw new Error("Link at least one affected component.");
  assertKnownIds("Component", componentIds, new Set(state.components.map((component) => component.id)));
  const updated: VulnerabilityRecord = {
    ...current,
    summary: input.summary === undefined ? current.summary : input.summary.trim(),
    source: input.source === undefined ? current.source : input.source.trim(),
    severity: input.severity ?? current.severity,
    cvssScore: input.cvssScore === undefined ? current.cvssScore : input.cvssScore,
    componentIds,
    fixedVersion: input.fixedVersion === undefined ? current.fixedVersion : input.fixedVersion.trim() || undefined,
    referenceUrls: input.referenceUrls === undefined ? current.referenceUrls : uniqueTrimmed(input.referenceUrls),
    publishedAt: input.publishedAt === undefined ? current.publishedAt : input.publishedAt || undefined,
    modifiedAt: input.modifiedAt === undefined ? current.modifiedAt : input.modifiedAt || undefined,
    updatedAt: occurredAt,
  };
  if (!updated.summary || !updated.source) throw new Error("Vulnerability summary and source are required.");
  const comparableCurrent = { ...current, updatedAt: occurredAt };
  if (canonicalJson(comparableCurrent) === canonicalJson(updated)) return project;
  const next = appendAudit({
    ...state,
    vulnerabilities: state.vulnerabilities.map((vulnerability) => vulnerability.id === vulnerabilityId ? updated : vulnerability),
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "vulnerability.updated",
    entityType: "vulnerability",
    entityId: vulnerabilityId,
    summary: `${current.cveId} triage metadata updated`,
  }, state);
  return withState(project, next, occurredAt);
}

export function latestVexStatement(
  state: ContinuousAssuranceState,
  vulnerabilityId: string,
  componentId: string,
): VexStatement | undefined {
  for (let index = state.vexStatements.length - 1; index >= 0; index -= 1) {
    const statement = state.vexStatements[index];
    if (statement.vulnerabilityId === vulnerabilityId && statement.componentId === componentId) return statement;
  }
  return undefined;
}

export function recordVexStatement(
  project: Project,
  input: Pick<VexStatement, "vulnerabilityId" | "componentId" | "status" | "impactStatement"> & Partial<Pick<VexStatement, "justification" | "actionStatement">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  statementId = generatedId("vex"),
  auditId = generatedId("caudit"),
): Project {
  const actor = requirePermission(project, actorId, "triageVulnerabilities");
  const state = stateOf(project);
  const vulnerability = state.vulnerabilities.find((candidate) => candidate.id === input.vulnerabilityId);
  const component = state.components.find((candidate) => candidate.id === input.componentId);
  if (!vulnerability) throw new Error("Vulnerability record not found.");
  if (!component) throw new Error("BOM component not found.");
  if (!vulnerability.componentIds.includes(component.id)) throw new Error("The vulnerability is not linked to this component.");
  const impactStatement = input.impactStatement.trim();
  const actionStatement = input.actionStatement?.trim() || undefined;
  if (!impactStatement) throw new Error("A VEX impact statement is required.");
  if (input.status === "notAffected" && !input.justification) throw new Error("A not-affected VEX statement requires a justification.");
  if ((input.status === "affected" || input.status === "underInvestigation") && !actionStatement) {
    throw new Error("Affected or investigating status requires a remediation action.");
  }
  const statement: VexStatement = {
    id: statementId,
    vulnerabilityId: vulnerability.id,
    componentId: component.id,
    status: input.status,
    justification: input.status === "notAffected" ? input.justification : undefined,
    impactStatement,
    actionStatement,
    assessedBy: actor,
    createdAt: occurredAt,
  };
  const next = appendAudit({ ...state, vexStatements: [...state.vexStatements, statement] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "vex.recorded",
    entityType: "vex",
    entityId: statementId,
    summary: `${vulnerability.cveId} on ${component.name} marked ${VEX_STATUS_LABELS[input.status].toLowerCase()}`,
  }, state);
  return withState(project, next, occurredAt);
}

export function recordTestEvidence(
  project: Project,
  input: Pick<TestEvidenceRecord, "title" | "type" | "outcome" | "executedAt"> & Partial<Pick<TestEvidenceRecord, "testedBuild" | "tool" | "artifactUri" | "artifactHash" | "notes" | "componentIds" | "vulnerabilityIds" | "threatIds" | "controlIds">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  evidenceId = generatedId("evidence"),
  auditId = generatedId("caudit"),
): Project {
  const actor = requirePermission(project, actorId, "recordEvidence");
  const state = stateOf(project);
  const title = input.title.trim();
  if (!title) throw new Error("Evidence title is required.");
  if (!input.executedAt) throw new Error("Evidence execution time is required.");
  if (!Number.isFinite(Date.parse(input.executedAt))) throw new Error("Evidence execution time must be a valid date and time.");
  const componentIds = uniqueTrimmed(input.componentIds);
  const vulnerabilityIds = uniqueTrimmed(input.vulnerabilityIds);
  const threatIds = uniqueTrimmed(input.threatIds);
  const controlIds = uniqueTrimmed(input.controlIds);
  assertKnownIds("Component", componentIds, new Set(state.components.map((component) => component.id)));
  assertKnownIds("Vulnerability", vulnerabilityIds, new Set(state.vulnerabilities.map((vulnerability) => vulnerability.id)));
  assertKnownIds("Threat", threatIds, projectThreatIds(project));
  assertKnownIds("Control", controlIds, projectControlIds(project));
  const unsigned: Omit<TestEvidenceRecord, "recordDigest"> = {
    id: evidenceId,
    title,
    type: input.type,
    outcome: input.outcome,
    testedBuild: input.testedBuild?.trim() || undefined,
    tool: input.tool?.trim() || undefined,
    executedAt: input.executedAt,
    recordedAt: occurredAt,
    recordedBy: actor,
    artifactUri: input.artifactUri?.trim() || undefined,
    artifactHash: input.artifactHash?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    componentIds,
    vulnerabilityIds,
    threatIds,
    controlIds,
  };
  const evidence: TestEvidenceRecord = { ...unsigned, recordDigest: sha256(canonicalJson(unsigned)) };
  const next = appendAudit({ ...state, testEvidence: [...state.testEvidence, evidence] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "testEvidence.recorded",
    entityType: "testEvidence",
    entityId: evidenceId,
    summary: `${title} recorded as ${TEST_EVIDENCE_OUTCOME_LABELS[input.outcome].toLowerCase()}`,
  }, state);
  return withState(project, next, occurredAt);
}

export function createChangeImpactAssessment(
  project: Project,
  input: Pick<ChangeImpactAssessment, "title" | "summary" | "impact"> & Partial<Pick<ChangeImpactAssessment, "baselineId" | "componentIds" | "vulnerabilityIds" | "evidenceIds" | "threatIds" | "requiredActions">>,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  assessmentId = generatedId("change"),
  auditId = generatedId("caudit"),
): Project {
  const actor = requirePermission(project, actorId, "assessChanges");
  const state = stateOf(project);
  const title = input.title.trim();
  const summary = input.summary.trim();
  if (!title || !summary) throw new Error("Change title and assessment summary are required.");
  if (input.baselineId && !project.governance?.baselines.some((baseline) => baseline.id === input.baselineId)) {
    throw new Error("The selected baseline does not exist.");
  }
  const componentIds = uniqueTrimmed(input.componentIds);
  const vulnerabilityIds = uniqueTrimmed(input.vulnerabilityIds);
  const evidenceIds = uniqueTrimmed(input.evidenceIds);
  const threatIds = uniqueTrimmed(input.threatIds);
  assertKnownIds("Component", componentIds, new Set(state.components.map((component) => component.id)));
  assertKnownIds("Vulnerability", vulnerabilityIds, new Set(state.vulnerabilities.map((vulnerability) => vulnerability.id)));
  assertKnownIds("Evidence", evidenceIds, new Set(state.testEvidence.map((evidence) => evidence.id)));
  assertKnownIds("Threat", threatIds, projectThreatIds(project));
  const assessment: ChangeImpactAssessment = {
    id: assessmentId,
    title,
    summary,
    impact: input.impact,
    status: "draft",
    baselineId: input.baselineId || undefined,
    componentIds,
    vulnerabilityIds,
    evidenceIds,
    threatIds,
    requiredActions: uniqueTrimmed(input.requiredActions),
    createdBy: actor,
    createdAt: occurredAt,
    updatedAt: occurredAt,
  };
  const next = appendAudit({ ...state, changeImpacts: [...state.changeImpacts, assessment] }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "changeImpact.created",
    entityType: "changeImpact",
    entityId: assessmentId,
    summary: `${title} change-impact assessment created`,
  }, state);
  return withState(project, next, occurredAt);
}

const CHANGE_TRANSITIONS: Record<ChangeImpactStatus, readonly ChangeImpactStatus[]> = {
  draft: ["inReview"],
  inReview: ["changesRequested", "approved"],
  changesRequested: ["inReview"],
  approved: ["implemented"],
  implemented: [],
};

export function setChangeImpactStatus(
  project: Project,
  assessmentId: string,
  status: ChangeImpactStatus,
  actorId?: string,
  decisionNote?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("caudit"),
): Project {
  const state = stateOf(project);
  const assessment = state.changeImpacts.find((candidate) => candidate.id === assessmentId);
  if (!assessment) throw new Error("Change-impact assessment not found.");
  if (!CHANGE_TRANSITIONS[assessment.status].includes(status)) throw new Error(`Change impact cannot move from ${assessment.status} to ${status}.`);
  const note = decisionNote?.trim() || undefined;
  let actor: string;
  if (status === "approved") {
    actor = requirePermission(project, actorId, "approveWork");
    if (actor === assessment.createdBy) throw new GovernanceAuthorizationError("Change impact must be approved by an independent member.");
    if (!note) throw new Error("An approval note is required.");
  } else {
    actor = requirePermission(project, actorId, "assessChanges");
    if (status === "changesRequested" && !note) throw new Error("A change request note is required.");
  }
  const updated: ChangeImpactAssessment = {
    ...assessment,
    status,
    approvedBy: status === "approved" ? actor : assessment.approvedBy,
    approvalNote: note ?? assessment.approvalNote,
    updatedAt: occurredAt,
  };
  const next = appendAudit({
    ...state,
    changeImpacts: state.changeImpacts.map((candidate) => candidate.id === assessmentId ? updated : candidate),
  }, {
    id: auditId,
    occurredAt,
    actorId: actor,
    action: "changeImpact.statusChanged",
    entityType: "changeImpact",
    entityId: assessmentId,
    summary: `${assessment.title} moved from ${CHANGE_IMPACT_STATUS_LABELS[assessment.status]} to ${CHANGE_IMPACT_STATUS_LABELS[status]}`,
  }, state);
  return withState(project, next, occurredAt);
}

function assertIdentityPrefix<T extends { id: string }>(label: string, before: readonly T[], after: readonly T[]): void {
  if (after.length < before.length) throw new Error(`${label} records cannot be removed.`);
  for (let index = 0; index < before.length; index += 1) {
    if (before[index].id !== after[index].id) throw new Error(`${label} record identity and order cannot be rewritten.`);
  }
}

function assertAppendOnlyRecords<T extends { id: string }>(label: string, before: readonly T[], after: readonly T[]): void {
  assertIdentityPrefix(label, before, after);
  for (let index = 0; index < before.length; index += 1) {
    if (canonicalJson(before[index]) !== canonicalJson(after[index])) throw new Error(`Existing ${label} records cannot be changed.`);
  }
}

export function assertContinuousAssuranceTransition(previous: Project, next: Project): void {
  const before = previous.continuousAssurance;
  const after = next.continuousAssurance;
  if (!before || !after) throw new Error("A continuous-assurance commit must preserve initialized state.");
  const beforeVerification = verifyContinuousAssuranceHistory(before);
  const afterVerification = verifyContinuousAssuranceHistory(after);
  if (!beforeVerification.valid) throw new Error(`Existing continuous-assurance history is invalid: ${beforeVerification.reason}`);
  if (!afterVerification.valid) throw new Error(`New continuous-assurance history is invalid: ${afterVerification.reason}`);
  if (after.auditLog.length < before.auditLog.length) throw new Error("Continuous-assurance audit history cannot be shortened.");
  for (let index = 0; index < before.auditLog.length; index += 1) {
    if (canonicalJson(before.auditLog[index]) !== canonicalJson(after.auditLog[index])) {
      throw new Error("Existing continuous-assurance audit entries cannot be changed.");
    }
  }
  assertIdentityPrefix("BOM component", before.components, after.components);
  assertIdentityPrefix("Vulnerability", before.vulnerabilities, after.vulnerabilities);
  assertIdentityPrefix("Change-impact", before.changeImpacts, after.changeImpacts);
  assertIdentityPrefix("Monitor", before.monitors, after.monitors);
  assertIdentityPrefix("Monitor finding", before.monitorFindings, after.monitorFindings);
  assertIdentityPrefix("Integration", before.integrations, after.integrations);
  assertAppendOnlyRecords("VEX statement", before.vexStatements, after.vexStatements);
  assertAppendOnlyRecords("test evidence", before.testEvidence, after.testEvidence);
  assertAppendOnlyRecords("knowledge revision", before.knowledgeRevisions, after.knowledgeRevisions);
  assertAppendOnlyRecords("knowledge application", before.knowledgeApplications, after.knowledgeApplications);
  assertAppendOnlyRecords("import receipt", before.importRecords, after.importRecords);
  assertAppendOnlyRecords("monitor run", before.monitorRuns, after.monitorRuns);
  assertAppendOnlyRecords("integration sync", before.integrationSyncs, after.integrationSyncs);
  if (!after.testEvidence.every(verifyTestEvidence)) throw new Error("A test-evidence record failed SHA-256 verification.");
  const sealedRecords = [
    ...after.knowledgeRevisions,
    ...after.knowledgeApplications,
    ...after.importRecords,
    ...after.monitorRuns,
    ...after.integrationSyncs,
  ];
  if (!sealedRecords.every(verifySealedAssuranceRecord)) throw new Error("A Phase 6 assurance receipt failed SHA-256 verification.");
  const stableBefore = { ...before, auditLog: [] };
  const stableAfter = { ...after, auditLog: [] };
  if (canonicalJson(stableBefore) !== canonicalJson(stableAfter) && after.auditLog.length === before.auditLog.length) {
    throw new Error("Continuous-assurance record changes must append an immutable audit entry.");
  }
}

export function continuousAssuranceSummary(state: ContinuousAssuranceState) {
  const openVulnerabilities = state.vulnerabilities.filter((vulnerability) =>
    vulnerability.componentIds.some((componentId) => {
      const latest = latestVexStatement(state, vulnerability.id, componentId);
      return !latest || latest.status === "affected" || latest.status === "underInvestigation";
    }),
  ).length;
  const validEvidence = state.testEvidence.filter(validTestEvidence);
  return {
    components: state.components.length,
    vulnerabilities: state.vulnerabilities.length,
    openVulnerabilities,
    vexStatements: state.vexStatements.length,
    evidence: state.testEvidence.length,
    invalidEvidence: state.testEvidence.length - validEvidence.length,
    passingEvidence: validEvidence.filter((record) => record.outcome === "passed").length,
    failedEvidence: validEvidence.filter((record) => record.outcome === "failed").length,
    openChanges: state.changeImpacts.filter((assessment) => assessment.status !== "approved" && assessment.status !== "implemented").length,
    knowledge: new Set(state.knowledgeRevisions.map((revision) => revision.knowledgeId)).size,
    knowledgeApplications: state.knowledgeApplications.length,
    imports: state.importRecords.length,
    activeMonitors: state.monitors.filter((monitor) => monitor.status === "active").length,
    openFindings: state.monitorFindings.filter((finding) => finding.status !== "resolved").length,
    integrations: state.integrations.length,
    healthyIntegrations: state.integrations.filter((integration) => {
      if (integration.status !== "active") return false;
      const latest = [...state.integrationSyncs].reverse().find((sync) => sync.integrationId === integration.id);
      return latest?.status === "success";
    }).length,
    auditEntries: state.auditLog.length,
    integrity: verifyContinuousAssuranceHistory(state),
  };
}
