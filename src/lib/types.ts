import type { TeamApprovalEnvelope, TeamReviewTrust } from "./team-review-contract";
// oxTARA — domain model (ISO/SAE 21434 flavoured)

export type SecProp =
  | "confidentiality"
  | "integrity"
  | "availability"
  | "authenticity"
  | "authorization"
  | "nonRepudiation";

export type StrideCat =
  | "spoofing"
  | "tampering"
  | "repudiation"
  | "informationDisclosure"
  | "denialOfService"
  | "elevationOfPrivilege";

export type RiskValue = 1 | 2 | 3 | 4 | 5;
export type RiskLabel = "none" | "low" | "medium" | "high" | "critical";
export type FeasibilityMethod = "max" | "average" | "attackPotential";

// Microsoft-TMT-style data-flow-diagram architecture model
export type ElementKind = "process" | "dataStore" | "externalInteractor" | "trustBoundary";

export interface CanvasPosition {
  x: number;
  y: number;
}

export interface ElementSecurityProfile {
  outOfScope?: boolean;
  outOfScopeReason?: string;
  safetyCritical?: boolean;
  authenticated?: boolean;
  authorization?: boolean;
  secureBoot?: boolean;
  encryptedAtRest?: boolean;
  auditLogging?: boolean;
}

export interface ArchElement {
  id: string;
  name: string;
  kind: ElementKind;
  description: string;
  assetId?: string; // optional link to an asset in the item tree
  boundaries: string[]; // names of trust boundaries this element sits inside
  position?: CanvasPosition;
  security?: ElementSecurityProfile;
}

export interface FlowSecurityProfile {
  sourceAuthenticated?: boolean;
  destinationAuthenticated?: boolean;
  confidentialityProtected?: boolean;
  integrityProtected?: boolean;
  replayProtected?: boolean;
  rateLimited?: boolean;
  auditLogged?: boolean;
}

export interface DataFlow {
  id: string;
  name: string;
  sourceId: string;
  targetId: string;
  protocol: string; // e.g. CAN, UDS, HTTP, HTTPS, GPS, Sensor data
  crossesBoundary: boolean;
  authenticated: boolean;
  description: string;
  security?: FlowSecurityProfile;
}

/**
 * A trust boundary drawn on the canvas, in world coordinates.
 *
 * Optional on Architecture, and absent from every project saved before
 * boundaries had geometry. `resolveRegions` (canvas-boundaries.ts) synthesizes
 * the old name-derived bounding boxes when it is missing, so an existing
 * project opens unchanged and is only rewritten once someone edits a boundary.
 * `name` stays the interchange value -- it is what `ArchElement.boundaries`
 * lists and what the rule pack matches on -- so geometry is additive rather
 * than a replacement for the name tags.
 */
export interface TrustBoundaryRegion {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Architecture {
  elements: ArchElement[];
  flows: DataFlow[];
  boundaries?: TrustBoundaryRegion[];
  diagramName?: string;
  template?: {
    id: string;
    name: string;
    version: string;
  };
}

export type TaraCanvasLens = "system" | "assetsHarm" | "threats" | "attackPaths" | "riskTreatment";

export type CanvasObjectKind =
  | "architectureElement" | "dataFlow" | "trustBoundary"
  | "item" | "asset" | "securityProperty" | "damageScenario"
  | "hazardousEvent" | "safetyGoal" | "threatScenario"
  | "attackPath" | "attackStep" | "riskDecision"
  | "treatmentControl" | "testEvidence";

export interface CanvasObjectRef {
  kind: CanvasObjectKind;
  id: string;
  parentIds?: string[];
}

export interface CanvasLayoutRect {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export interface CanvasVisualGroup {
  id: string;
  lens: TaraCanvasLens;
  name: string;
  memberKeys: string[];
}

export interface CanvasLayerVisibility {
  elements: boolean;
  flows: boolean;
  trustBoundaries: boolean;
  analystGroups: boolean;
  labels: boolean;
  warnings: boolean;
}

export interface CanvasSavedView {
  id: string;
  name: string;
  lens: TaraCanvasLens;
  viewport: { x: number; y: number; k: number };
  layers: CanvasLayerVisibility;
  overlay: "none" | "risk" | "coverage";
  overlayLens: { stride: StrideCat | "all"; focus: "all" | "unacceptable" | "unmitigated" };
  collapsedGroupIds: string[];
  selected?: CanvasObjectRef;
  /** Ordered selection snapshot; the first entry is the inspector primary. */
  selection?: CanvasObjectRef[];
}

export interface CanvasWorkspaceState {
  schemaVersion: 1;
  layouts: Partial<Record<TaraCanvasLens, Record<string, CanvasLayoutRect>>>;
  groups: CanvasVisualGroup[];
  collapsedGroupIds: string[];
  lockedObjectKeys: string[];
  savedViews: CanvasSavedView[];
}

export type ThreatStatus = "notStarted" | "needsInvestigation" | "notApplicable" | "mitigated";

/**
 * The five ISO/SAE 21434 attack-feasibility metrics, each rated 1..5.
 *
 * The scale ascends in FEASIBILITY, not in attacker effort: 1 = very low feasibility (the
 * attack is hard to execute), 5 = very high feasibility (it is easy to execute). A higher
 * number is therefore a higher risk — `RISK_MATRIX`'s rows ascend in feasibility and row 5
 * is its highest-risk row, and `FEAS_LEVEL_LABELS[5]` is "very high" (both engine.ts).
 *
 * Do not read the metric hints in `FEAS_METRIC_LABELS` ("Time the attacker needs", "Skill
 * level required") as an effort scale: they say what each metric is about, not which end
 * of it is worse. Every editor that takes these five numbers must state the direction —
 * AssetEditor's attack-path modal and TreatmentPanel's residual grid both do.
 */
export interface FeasibilityMetrics {
  elapsedTime: number; // 1..5
  specialistExpertise: number; // 1..5
  knowledge: number; // 1..5
  windowOfOpportunity: number; // 1..5
  equipment: number; // 1..5
}

/** A blank initial factor is retained while a worksheet assessment is in progress. */
export type InitialFeasibilityMetrics = { [K in keyof FeasibilityMetrics]: number | null };

export interface ImpactRating {
  safety: number; // 0..4
  financial: number;
  operational: number;
  privacy: number;
}

/** An engineer may record each impact category as its evidence becomes available. */
export type InitialImpactRating = { [K in keyof ImpactRating]: number | null };

// ISO 26262 functional-safety (HARA) rating for a damage scenario
export type Asil = "QM" | "A" | "B" | "C" | "D";

export interface HaraRating {
  severity: number; // S0..S3
  exposure: number; // E0..E4
  controllability: number; // C0..C3
}

export type SafetyDecisionStatus = "pending" | "accepted" | "rejected";
export type SafetyWorkflowStatus = "draft" | "inReview" | "approved";

export interface HaraClassification {
  severity: number | null; // S0..S3; null = not selected yet
  exposure: number | null; // E0..E4; null = not selected yet
  controllability: number | null; // C0..C3; null = not selected yet
  severityRationale: string;
  exposureRationale: string;
  controllabilityRationale: string;
  calculatedAsil: Asil;
  assignedAsil?: Asil;
  overrideReason?: string;
  source: "engineer" | "tara-derived" | "model";
  decision: {
    status: SafetyDecisionStatus;
    decidedAt?: string;
    note?: string;
  };
}

export interface HazardousEvent {
  id: string;
  itemId: string;
  assetId?: string;
  title: string;
  malfunctioningBehavior: string;
  operationalSituation: string;
  hazard: string;
  harm: string;
  affectedPersons: string;
  linkedDamageScenarioIds: string[];
  safetyGoalId?: string;
  classification: HaraClassification;
  createdAt: string;
  updatedAt: string;
}

export interface SafetyGoal {
  id: string;
  title: string;
  description: string;
  asil: Asil;
  safeState?: string;
  faultTolerantTimeInterval?: string;
  verificationCriteria?: string;
  sourceHazardousEventIds?: string[];
  owner?: string;
  status?: "draft" | "reviewed";
}

export interface DamageScenario {
  id: string;
  title: string;
  description: string;
  impact: InitialImpactRating;
  hara?: HaraRating; // functional-safety classification
  safetyGoalId?: string; // link to a safety goal
  /** Why the S/F/O/P ratings are what they are — what a reviewer reads. Optional; surfaced, never enforced. */
  impactRationale?: string;
}

export type RiskTreatmentOption = "avoid" | "reduce" | "share" | "retain";

export interface RiskTreatmentDecision {
  option: RiskTreatmentOption;
  rationale: string;
  decidedBy?: string;
  decidedAt?: string;
  /** Optional re-rating after treatment. Falls back to the initial rating when absent. */
  residualImpact?: ImpactRating;
  residualFeasibility?: FeasibilityMetrics;
}

export type AttackStepGate = "AND" | "OR";

/** An engineer-authored step along a multi-hop attack path or attack tree. */
export interface AttackStep {
  id: string;
  title: string;
  description?: string;
  /** Optional link to a modelled architecture element traversed by this step. */
  elementId?: string;
  /** Optional link to a modelled data flow traversed to reach this step. */
  flowId?: string;
  /** Logical combination with sibling steps (AND = all required, OR = alternative). */
  gate?: AttackStepGate;
}

export interface AttackPath {
  id: string;
  title: string;
  description: string;
  vector: string; // e.g. "adjacent network", "physical", "local", "remote"
  damageScenarioId?: string; // optional link to a damage scenario (else max impact of asset)
  feasibility: InitialFeasibilityMetrics;
  treatment?: RiskTreatmentDecision;
  /** Why the five feasibility metrics are what they are. Optional; surfaced, never enforced. */
  feasibilityRationale?: string;
  /** Optional engineer-authored multi-step chain or attack-tree decomposition. */
  steps?: AttackStep[];
}

export type ControlStatus = "proposed" | "planned" | "implemented" | "verified" | "rejected";
/** A project-wide cybersecurity control. One record, one status, however many threats link to it. */
export interface Control {
  id: string;                 // migrated records keep their mitigation id; new ones uid("ctl")
  title: string;
  description?: string;
  status: ControlStatus;
  owner?: string;
  /** Ids of controls merged into this one; sealed evidence naming them still counts for this
   *  control. Never contains the control's own id. */
  mergedIds?: string[];
}
/** A threat's use of a registry control. Empty/absent attackPathIds means "the whole threat". */
export interface ControlLink {
  controlId: string;
  attackPathIds?: string[];
}

export interface ThreatScenario {
  id: string;
  title: string;
  description: string;
  stride: StrideCat;
  attackPaths: AttackPath[];
  /** Registry controls this threat relies on. */
  controlLinks: ControlLink[];
  /**
   * Transient: control titles a producer (catalog, AI, architecture rules, attack knowledge)
   * staged for this threat. `resolvePendingControls` turns them into registry links at the
   * store's write choke points and removes the field; it is never persisted or hashed.
   */
  pendingControlTitles?: string[];
  // Microsoft-TMT-style threat properties
  status?: ThreatStatus;
  justification?: string;
  attackMethod?: string;
  architectureSource?: {
    generatedThreatId: string;
    ruleId: string;
    rulePackId: string;
    rulePackVersion: string;
    flowId?: string;
    elementIds: string[];
  };
}

export interface Asset {
  id: string;
  name: string;
  description: string;
  securityProperties: SecProp[];
  damageScenarios: DamageScenario[];
  threatScenarios: ThreatScenario[];
}

export interface Item {
  id: string;
  name: string;
  description: string;
  components: string[];
  assets: Asset[];
  safetyGoals?: SafetyGoal[];
}

export type RecordRefPrefix = "IT" | "AS" | "DS" | "TS" | "AP" | "MT";

/**
 * Project-scoped, human-readable references ("AP-007") for the six TARA record
 * kinds. Kept in a sibling map rather than on the records: `reportFingerprint`
 * hashes `project.items` wholesale and the baseline comparison walks the records,
 * so a field on every record would demote every approved report and list a
 * "Reference" change for every record against every existing baseline. See
 * record-refs.ts for assignment; store.tsx applies it at load and on every edit.
 */
export interface RecordRefState {
  schemaVersion: 1;
  /** Next sequence number per prefix. Only ever grows, so a deleted number is never reused. */
  next: Record<RecordRefPrefix, number>;
  /** Record id -> reference. Pruned to records that still exist. */
  byId: Record<string, string>;
}

export type AcceptableRiskMax = 1 | 2 | 3 | 4;

/**
 * A project's risk rating policy. Absent means the ISO/SAE 21434-style default
 * (DEFAULT_RISK_MODEL in risk-model.ts). Written only when it differs from the default,
 * so untouched projects keep their report fingerprints and baselines.
 */
export interface RiskModel {
  /** [feasibility - 1][impact - 1] → risk value. Non-decreasing along both axes. */
  matrix: RiskValue[][];
  /** Risk values ≤ this are acceptable; above it an attack path needs a treatment decision. */
  acceptableMax: AcceptableRiskMax;
}

/** What makes a threat above the acceptable risk threshold count as treated. */
export type TreatmentPolicy = "active" | "verified";
export interface ReadinessPolicy {
  /** `active` (default): any non-rejected linked control. `verified`: a verified control whose latest sealed evidence passed. */
  treatment: TreatmentPolicy;
}

export interface Project {
  id: string;
  /** Explicit provenance for a separately created synthetic teaching analysis. */
  trainingExample?: { id: string; version: number };
  name: string;
  description: string;
  vehicleType: string;
  version: string;
  standard: string;
  createdAt: string;
  updatedAt: string;
  items: Item[];
  architecture?: Architecture;
  canvasWorkspace?: CanvasWorkspaceState;
  /** Display references for items, assets, damage/threat scenarios and attack paths. */
  recordRefs?: RecordRefState;
  /** Risk rating policy. Absent means the ISO/SAE 21434-style default in risk-model.ts. */
  riskModel?: RiskModel;
  /**
   * How the five attack-feasibility metrics are aggregated into one 1–5 value
   * ("max" or "average"). A property of the analysis, not of the device: it is
   * captured from the device default when the project is created (or when a
   * legacy project that predates the field is first loaded/saved) and then
   * travels with the project through saves and file exchange. Absent means a
   * legacy project not yet stamped; readers resolve it through
   * `feasibilityMethodOf` (feasibility-method.ts), which falls back to the
   * caller-supplied default. Deliberately not part of AiSettings: two devices
   * with different defaults must derive identical risks from identical data.
   */
  feasibilityMethod?: FeasibilityMethod;
  /** Readiness policy. Absent means the default (`treatment: "active"`); written only when stricter. */
  readinessPolicy?: ReadinessPolicy;
  /** The controls registry. */
  controls: Control[];
  aiEvidence?: AiEvidenceRecord[];
  reportStudio?: ReportStudioState;
  functionalSafety?: FunctionalSafetyState;
  assurance?: AssuranceState;
  /**
   * Protected continuous-assurance records introduced in Phase 5. The store
   * keeps this subsystem outside ordinary undo/redo, just like governance:
   * VEX decisions, test evidence, and their audit chain are historical facts,
   * not analytical drafts that can be silently rewritten by an undo snapshot.
   */
  continuousAssurance?: ContinuousAssuranceState;
  /**
   * Enterprise governance is additive for projects created before Phase 4.
   * `ensureProjectGovernance` upgrades an absent value at the storage boundary.
   * The store keeps this state outside ordinary undo/redo so baselines and the
   * audit chain cannot be rewritten by restoring an analytical edit snapshot.
   */
  governance?: ProjectGovernance;
  teamApprovals?: TeamApprovalEnvelope[];
}

export type GovernanceRole = "owner" | "manager" | "analyst" | "reviewer" | "approver" | "observer";
export type GovernancePermission =
  | "manageMembers"
  | "manageReviews"
  | "reviewWork"
  | "approveWork"
  | "createBaselines"
  | "viewHistory"
  | "manageInventory"
  | "triageVulnerabilities"
  | "recordEvidence"
  | "assessChanges"
  | "manageKnowledge"
  | "importAssuranceData"
  | "runMonitoring"
  | "manageIntegrations";

export interface GovernanceMember {
  id: string;
  name: string;
  email?: string;
  role: GovernanceRole;
  active: boolean;
  createdAt: string;
}

export type GovernanceReviewScope = "project" | "tara" | "architecture" | "safety" | "assurance" | "continuousAssurance" | "report";
export type GovernanceReviewStatus = "open" | "inReview" | "changesRequested" | "approved" | "cancelled";

export interface GovernanceReview {
  id: string;
  title: string;
  scope: GovernanceReviewScope;
  reviewerId: string;
  approverId?: string;
  dueAt?: string;
  status: GovernanceReviewStatus;
  decisionNote?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBaseline {
  id: string;
  name: string;
  note?: string;
  createdBy: string;
  createdAt: string;
  /** SHA-256 of the canonical JSON representation of `snapshot`. */
  digest: string;
  /** Frozen analytical project state; governance is deliberately excluded. */
  snapshot: ProjectBaselineSnapshot;
}

export type GovernanceAuditAction =
  | "governance.initialized"
  | "member.added"
  | "member.roleChanged"
  | "member.deactivated"
  | "review.created"
  | "review.statusChanged"
  | "baseline.created";

export interface GovernanceAuditEntry {
  id: string;
  sequence: number;
  occurredAt: string;
  actorId?: string;
  action: GovernanceAuditAction;
  entityType: "governance" | "member" | "review" | "baseline";
  entityId: string;
  summary: string;
  /** SHA-256 of the governed members, reviews, and baselines after this event. */
  stateHash: string;
  /** SHA-256 of the previous entry, or the fixed genesis marker. */
  previousHash: string;
  /** SHA-256 of every field above, including `previousHash`. */
  hash: string;
}

export interface ProjectGovernance {
  schemaVersion: 1;
  /** Local-first acting identity. Enterprise identity-provider binding is additive later. */
  activeMemberId?: string;
  members: GovernanceMember[];
  reviews: GovernanceReview[];
  baselines: ProjectBaseline[];
  auditLog: GovernanceAuditEntry[];
}

/** Breaks the Project -> governance -> baseline -> Project recursion. */
export type ProjectBaselineSnapshot = Omit<Project, "governance">;

export type BomComponentType =
  | "application"
  | "framework"
  | "library"
  | "operatingSystem"
  | "device"
  | "firmware"
  | "file"
  | "container";
export type BomComponentScope = "required" | "optional" | "excluded";
export type BomSource = "manual" | "cycloneDx" | "spdx" | "platformPack";

/** CycloneDX/SPDX-ready component identity used by the local BOM foundation. */
export interface BomComponent {
  id: string;
  bomRef: string;
  name: string;
  version: string;
  type: BomComponentType;
  scope: BomComponentScope;
  supplier?: string;
  purl?: string;
  cpe?: string;
  licenses: string[];
  source: BomSource;
  createdAt: string;
  updatedAt: string;
}

export type VulnerabilitySeverity = "unknown" | "low" | "medium" | "high" | "critical";

export interface VulnerabilityRecord {
  id: string;
  cveId: string;
  summary: string;
  source: string;
  severity: VulnerabilitySeverity;
  cvssScore?: number;
  componentIds: string[];
  fixedVersion?: string;
  referenceUrls: string[];
  publishedAt?: string;
  modifiedAt?: string;
  detectedAt: string;
  updatedAt: string;
}

export type VexStatus = "affected" | "notAffected" | "fixed" | "underInvestigation";
export type VexJustification =
  | "componentNotPresent"
  | "vulnerableCodeNotPresent"
  | "vulnerableCodeNotInExecutePath"
  | "vulnerableCodeCannotBeControlledByAdversary"
  | "inlineMitigationsAlreadyExist";

/** Append-only product-status assertion for one vulnerability/component pair. */
export interface VexStatement {
  id: string;
  vulnerabilityId: string;
  componentId: string;
  status: VexStatus;
  justification?: VexJustification;
  impactStatement: string;
  actionStatement?: string;
  assessedBy: string;
  createdAt: string;
}

export type TestEvidenceType =
  | "unit"
  | "integration"
  | "system"
  | "e2e"
  | "penetration"
  | "fuzz"
  | "staticAnalysis"
  | "dynamicAnalysis"
  | "supplier";
export type TestEvidenceOutcome = "passed" | "failed" | "blocked" | "notRun";

/** Immutable evidence metadata; recordDigest seals all fields except itself. */
export interface TestEvidenceRecord {
  id: string;
  title: string;
  type: TestEvidenceType;
  outcome: TestEvidenceOutcome;
  /** Build identifier recorded for this execution, independent of the current component inventory. */
  testedBuild?: string;
  tool?: string;
  executedAt: string;
  recordedAt: string;
  recordedBy: string;
  artifactUri?: string;
  artifactHash?: string;
  notes?: string;
  componentIds: string[];
  vulnerabilityIds: string[];
  threatIds: string[];
  /** Registry controls this evidence verifies. Absent on records sealed before the field existed; readers treat that as none. */
  controlIds?: string[];
  recordDigest: string;
}

export type ChangeImpactLevel = "none" | "low" | "medium" | "high" | "critical";
export type ChangeImpactStatus = "draft" | "inReview" | "changesRequested" | "approved" | "implemented";

export interface ChangeImpactAssessment {
  id: string;
  title: string;
  summary: string;
  impact: ChangeImpactLevel;
  status: ChangeImpactStatus;
  baselineId?: string;
  componentIds: string[];
  vulnerabilityIds: string[];
  evidenceIds: string[];
  threatIds: string[];
  requiredActions: string[];
  createdBy: string;
  approvedBy?: string;
  approvalNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type ContinuousAssuranceAuditAction =
  | "continuousAssurance.initialized"
  | "continuousAssurance.upgraded"
  | "component.added"
  | "component.updated"
  | "vulnerability.added"
  | "vulnerability.updated"
  | "vex.recorded"
  | "testEvidence.recorded"
  | "changeImpact.created"
  | "changeImpact.statusChanged"
  | "knowledge.published"
  | "knowledge.applied"
  | "bom.imported"
  | "advisory.imported"
  | "monitor.created"
  | "monitor.updated"
  | "monitor.run"
  | "finding.statusChanged"
  | "integration.created"
  | "integration.statusChanged"
  | "integration.syncRecorded";

export interface ContinuousAssuranceAuditEntry {
  id: string;
  sequence: number;
  occurredAt: string;
  actorId?: string;
  action: ContinuousAssuranceAuditAction;
  entityType:
    | "continuousAssurance"
    | "component"
    | "vulnerability"
    | "vex"
    | "testEvidence"
    | "changeImpact"
    | "knowledge"
    | "knowledgeApplication"
    | "import"
    | "monitor"
    | "monitorRun"
    | "finding"
    | "integration"
    | "integrationSync";
  entityId: string;
  summary: string;
  stateHash: string;
  previousHash: string;
  hash: string;
}

export interface ContinuousAssuranceState {
  schemaVersion: 2;
  components: BomComponent[];
  vulnerabilities: VulnerabilityRecord[];
  vexStatements: VexStatement[];
  testEvidence: TestEvidenceRecord[];
  changeImpacts: ChangeImpactAssessment[];
  knowledgeRevisions: AttackKnowledgeRevision[];
  knowledgeApplications: AttackKnowledgeApplication[];
  importRecords: AssuranceImportRecord[];
  monitors: AssuranceMonitor[];
  monitorRuns: AssuranceMonitorRun[];
  monitorFindings: AssuranceMonitorFinding[];
  integrations: EcosystemIntegration[];
  integrationSyncs: IntegrationSyncReceipt[];
  auditLog: ContinuousAssuranceAuditEntry[];
}

export type AttackKnowledgeKind = "attackPattern" | "attackStep" | "control";
export type AttackKnowledgeSource = "manual" | "tara" | "capec" | "mitreAttack" | "supplier";
export type AttackKnowledgeStatus = "active" | "deprecated";

/** Immutable, versioned reusable attack/control knowledge. */
export interface AttackKnowledgeRevision {
  id: string;
  knowledgeId: string;
  revision: number;
  kind: AttackKnowledgeKind;
  status: AttackKnowledgeStatus;
  title: string;
  description: string;
  source: AttackKnowledgeSource;
  externalId?: string;
  tags: string[];
  preconditions: string[];
  attackSteps: string[];
  mitigations: string[];
  componentTypes: BomComponentType[];
  createdBy: string;
  createdAt: string;
  recordDigest: string;
}

/** Immutable evidence that a specific knowledge revision was applied to a TARA threat. */
export interface AttackKnowledgeApplication {
  id: string;
  knowledgeId: string;
  revisionId: string;
  threatId: string;
  appliedAttackSteps: string[];
  appliedMitigations: string[];
  note?: string;
  appliedBy: string;
  appliedAt: string;
  recordDigest: string;
}

export type AssuranceImportFormat = "cycloneDx" | "spdx" | "osv" | "genericAdvisory";

/** Append-only receipt for a BOM or advisory document import. */
export interface AssuranceImportRecord {
  id: string;
  format: AssuranceImportFormat;
  sourceName: string;
  integrationId?: string;
  documentDigest: string;
  recordsRead: number;
  recordsAdded: number;
  recordsUpdated: number;
  warnings: string[];
  importedBy: string;
  importedAt: string;
  recordDigest: string;
}

export type AssuranceMonitorKind = "vulnerabilityExposure" | "evidenceFreshness" | "baselineDrift" | "integrationHealth";
export type AssuranceMonitorCadence = "manual" | "daily" | "weekly";
export type AssuranceMonitorStatus = "active" | "paused";
export type AssuranceMonitorRunStatus = "healthy" | "attention" | "failed";
export type AssuranceFindingSeverity = "info" | "low" | "medium" | "high" | "critical";
export type AssuranceFindingStatus = "open" | "acknowledged" | "resolved";

export interface AssuranceMonitor {
  id: string;
  name: string;
  kind: AssuranceMonitorKind;
  cadence: AssuranceMonitorCadence;
  status: AssuranceMonitorStatus;
  thresholdDays?: number;
  integrationId?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Immutable execution receipt for one deterministic local assurance check. */
export interface AssuranceMonitorRun {
  id: string;
  monitorId: string;
  status: AssuranceMonitorRunStatus;
  summary: string;
  findingIds: string[];
  startedAt: string;
  completedAt: string;
  recordedBy: string;
  recordDigest: string;
}

export interface AssuranceMonitorFinding {
  id: string;
  monitorId: string;
  runId: string;
  fingerprint: string;
  severity: AssuranceFindingSeverity;
  status: AssuranceFindingStatus;
  title: string;
  detail: string;
  componentId?: string;
  vulnerabilityId?: string;
  evidenceId?: string;
  integrationId?: string;
  /**
   * What the condition covered when the finding was raised (for vulnerability exposure,
   * the exposed component ids). A resolution carries to later runs only while this is
   * unchanged. Absent on findings raised before it was recorded.
   */
  conditionKey?: string;
  ownerId?: string;
  decisionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type EcosystemIntegrationKind = "cycloneDx" | "spdx" | "osv" | "nvd" | "jira" | "webhook" | "sysml";
export type EcosystemIntegrationDirection = "inbound" | "outbound" | "bidirectional";
export type EcosystemIntegrationStatus = "active" | "paused";
export type IntegrationSyncStatus = "success" | "partial" | "failed";

/** Connector metadata only. Credentials are deliberately never stored here. */
export interface EcosystemIntegration {
  id: string;
  name: string;
  kind: EcosystemIntegrationKind;
  direction: EcosystemIntegrationDirection;
  status: EcosystemIntegrationStatus;
  endpoint?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Append-only receipt from an external connector or manual sync. */
export interface IntegrationSyncReceipt {
  id: string;
  integrationId: string;
  status: IntegrationSyncStatus;
  summary: string;
  recordsRead: number;
  recordsWritten: number;
  externalReference?: string;
  startedAt: string;
  completedAt: string;
  recordedBy: string;
  recordDigest: string;
}

export interface FunctionalSafetyState {
  standardVersion: string;
  status: SafetyWorkflowStatus;
  revision: number;
  owner?: string;
  reviewer?: string;
  approvalNote?: string;
  /** ISO time the baseline was approved; set by Approve, cleared when the next revision opens. Optional for older projects. */
  approvedAt?: string;
  updatedAt?: string;
  baselineFingerprint?: string;
  hazardousEvents: HazardousEvent[];
}

// ISO/SAE 21434 clause 9.4 (cybersecurity goals) and 9.5 (cybersecurity claims).
// Distinct from mitigations: a goal is a required property of the item, a claim is
// an argued assertion about the item supported by evidence and rationale.
export type Cal = "CAL1" | "CAL2" | "CAL3" | "CAL4";
export type AttackVector = "physical" | "local" | "adjacent" | "network";

export interface CybersecurityGoal {
  id: string;
  statement: string;
  securityProperties: SecProp[];
  threatScenarioIds: string[];
  cal?: Cal;
  attackVector?: AttackVector;
  owner?: string;
  createdAt: string;
}

export type CybersecurityClaimStatus = "draft" | "accepted" | "rejected";

interface ClaimContent {
  statement: string;
  goalId?: string;
  rationale: string;
  decidedBy?: string;
  decidedAt?: string;
}

export interface ClaimDecision extends ClaimContent {
  status: "accepted" | "rejected";
}

export interface CybersecurityClaim extends ClaimContent {
  id: string;
  status: CybersecurityClaimStatus;
  decisionHistory?: ClaimDecision[];
}

export interface AssuranceState {
  goals: CybersecurityGoal[];
  claims: CybersecurityClaim[];
  updatedAt?: string;
}

export type ReportAudience = "executive" | "engineering" | "audit" | "supplier";
export type ReportWorkflowStatus = "draft" | "inReview" | "approved";
export type ReportNarrativeDecision = "pending" | "accepted" | "rejected";
export type ReportSourceKind =
  | "project"
  | "item"
  | "asset"
  | "damage"
  | "threat"
  | "attackPath"
  | "control"
  | "architecture"
  | "aiEvidence"
  | "hazardousEvent"
  | "safetyGoal"
  | "cybersecurityGoal"
  | "cybersecurityClaim";

export interface ReportSourceRef {
  kind: ReportSourceKind;
  id: string;
  label: string;
}

export interface ReportNarrativeDraft {
  id: string;
  audience: ReportAudience;
  content: string;
  createdAt: string;
  source: "model" | "built-in";
  provider: AiEvidenceProviderTrace;
  assurance: AiEvidenceAssurance;
  evidenceRefs: ReportSourceRef[];
  /** Fingerprint of the analysis content and audience this narrative was generated
   * from (`narrativeSourceFingerprint`, reporting.ts). Absent on narratives drafted
   * before the field existed; acceptance and rendering treat absent as unverifiable
   * and fall back to the deterministic narrative. */
  sourceFingerprint?: string;
  decision: {
    status: ReportNarrativeDecision;
    decidedAt?: string;
    note?: string;
  };
}

export interface ReportStudioState {
  audience: ReportAudience;
  status: ReportWorkflowStatus;
  revision: number;
  templateId: string;
  templateVersion: string;
  owner?: string;
  reviewer?: string;
  approvalNote?: string;
  updatedAt?: string;
  baselineFingerprint?: string;
  narrative?: ReportNarrativeDraft;
}

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: string;
  itemCount: number;
  description: string;
  vehicleType?: string;
  /** Synthetic practice analyses stay visible but do not contribute to portfolio totals. */
  trainingExample?: Project["trainingExample"];
  assetCount?: number;
  threatCount?: number;
  attackPathCount?: number;
  controlCount?: number;
  unassessedThreatCount?: number;
  /** Damage scenarios with at least one missing or invalid impact category, regardless of path linkage. */
  incompleteDamageCount?: number;
  highRiskCount?: number;
  criticalRiskCount?: number;
  openTreatmentCount?: number;
  /** Initial attack-path risks above this project's acceptance threshold. */
  aboveThresholdPathCount?: number;
  residualAboveThresholdCount?: number;
  /** Saved decisions without a usable residual result, including incomplete initial assessments. */
  unresolvedResidualCount?: number;
  /** Above-threshold attack paths without a recorded decision and rationale. */
  pendingDecisionCount?: number;
  readinessScore?: number;
  nextAction?: string;
}

export interface ReadinessStep {
  id: "scope" | "assets" | "damage" | "threats" | "paths" | "treatment" | "treatmentDecision";
  label: string;
  detail: string;
  progress: number; // 0..1
  complete: boolean;
}

export interface ProjectReadiness {
  score: number; // 0..100
  steps: ReadinessStep[];
  nextAction: string;
  openTreatmentCount: number;
}

export type AiProviderProtocol = "offline" | "openai-compatible" | "anthropic" | "gemini" | "ollama";
export type AiRoutingMode = "manual" | "priority";

export interface AiProviderConfig {
  id: string;
  name: string;
  protocol: AiProviderProtocol;
  baseUrl: string;
  apiKey: string;
  credentialStored: boolean;
  model: string;
  enabled: boolean;
  priority: number;
  tags: string[];
}

export interface AiSettings {
  teamReview?: TeamReviewTrust;
  activeProviderId: string;
  routingMode: AiRoutingMode;
  providers: AiProviderConfig[];
  temperature: number;
  systemPrompt: string;
  theme?: "dark" | "light" | "system";
  density?: "comfortable" | "compact";
  /** Absent = on: run due assurance monitors automatically while oxTARA is open. */
  monitorScheduling?: boolean;
}

export interface ChatMsg {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface RiskCounts {
  [k: number]: number; // 1..5
}

export interface ProjectSummary {
  itemCount: number;
  assetCount: number;
  threatCount: number;
  attackPathCount: number;
  controlCount: number;
  implementedControlCount: number;
  riskCounts: RiskCounts;
  unassessedThreatCount: number;
  residualAboveThresholdCount: number;
  unresolvedResidualCount: number;
  worst: { threatTitle: string; assetName: string; risk: RiskValue }[];
  safetyGoalCount: number;
  safetyRelevantThreatCount: number; // threats linked to an ASIL C/D damage scenario
}

// Structured AI suggestion kinds
export type GenKind =
  | "assets"
  | "damage"
  | "threats"
  | "attackPaths"
  | "mitigations"
  | "feasibility"
  | "draft";

export type AiEvidenceConfidence = "low" | "medium" | "high";
export type AiEvidenceDecisionStatus = "pending" | "accepted" | "rejected";
export type AiEvidenceReviewStatus = AiEvidenceDecisionStatus | "edited";
export type AiEvidenceEntityKind = "asset" | "damage" | "threat" | "attackPath" | "mitigation";

export interface AiEvidenceAssurance {
  confidence: AiEvidenceConfidence;
  assumptions: string[];
  notChecked: string[];
  evidence: string[];
}

export interface AiEvidenceProviderTrace {
  providerId: string;
  providerName: string;
  model: string;
  protocol: AiProviderProtocol;
  routingMode: AiRoutingMode;
  attemptedProviders: string[];
  fallbackUsed: boolean;
}

export interface AiEvidenceContext {
  projectId: string;
  itemId?: string;
  itemName?: string;
  assetId?: string;
  assetName?: string;
  threatId?: string;
  threatTitle?: string;
  summary: string;
  fingerprint: string;
}

export interface AiEvidenceEntityRef {
  kind: AiEvidenceEntityKind;
  id?: string;
  parentId?: string;
  label: string;
  snapshotFingerprint: string;
}

export interface AiEvidenceRecord {
  id: string;
  createdAt: string;
  generationKind: GenKind;
  actionLabel: string;
  source: "model" | "built-in";
  provider: AiEvidenceProviderTrace;
  context: AiEvidenceContext;
  promptVersion: string;
  output: unknown[];
  rawOutput?: string;
  outputFingerprint: string;
  assurance: AiEvidenceAssurance;
  durationMs: number;
  note?: string;
  decision: {
    status: AiEvidenceDecisionStatus;
    decidedAt?: string;
    note?: string;
  };
  linkedEntities: AiEvidenceEntityRef[];
}
