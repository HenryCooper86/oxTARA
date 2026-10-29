import type {
  GovernanceAuditEntry,
  GovernanceMember,
  GovernancePermission,
  GovernanceReview,
  GovernanceReviewStatus,
  GovernanceRole,
  Project,
  ProjectBaselineSnapshot,
  ProjectGovernance,
} from "./types";

export const GOVERNANCE_SCHEMA_VERSION = 1 as const;
export const GOVERNANCE_GENESIS_HASH = "0".repeat(64);

export const GOVERNANCE_ROLE_LABELS: Record<GovernanceRole, string> = {
  owner: "Owner",
  manager: "Governance manager",
  analyst: "TARA analyst",
  reviewer: "Independent reviewer",
  approver: "Approver",
  observer: "Observer",
};

export const GOVERNANCE_REVIEW_STATUS_LABELS: Record<GovernanceReviewStatus, string> = {
  open: "Open",
  inReview: "In review",
  changesRequested: "Changes requested",
  approved: "Approved",
  cancelled: "Cancelled",
};

const ROLE_PERMISSIONS: Record<GovernanceRole, readonly GovernancePermission[]> = {
  owner: ["manageMembers", "manageReviews", "reviewWork", "approveWork", "createBaselines", "viewHistory", "manageInventory", "triageVulnerabilities", "recordEvidence", "assessChanges", "manageKnowledge", "importAssuranceData", "runMonitoring", "manageIntegrations"],
  manager: ["manageMembers", "manageReviews", "reviewWork", "createBaselines", "viewHistory", "manageInventory", "triageVulnerabilities", "recordEvidence", "assessChanges", "manageKnowledge", "importAssuranceData", "runMonitoring", "manageIntegrations"],
  analyst: ["manageReviews", "viewHistory", "manageInventory", "triageVulnerabilities", "recordEvidence", "assessChanges", "manageKnowledge", "importAssuranceData", "runMonitoring"],
  reviewer: ["reviewWork", "viewHistory", "recordEvidence", "runMonitoring"],
  approver: ["approveWork", "createBaselines", "viewHistory", "assessChanges"],
  observer: ["viewHistory"],
};

export class GovernanceAuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GovernanceAuthorizationError";
  }
}

export function governancePermissions(role: GovernanceRole): GovernancePermission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function governanceMemberCan(
  governance: ProjectGovernance,
  memberId: string | undefined,
  permission: GovernancePermission,
): boolean {
  if (!memberId) return false;
  const member = governance.members.find((candidate) => candidate.id === memberId && candidate.active);
  return !!member && ROLE_PERMISSIONS[member.role].includes(permission);
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => entry === undefined ? null : canonicalValue(entry));
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) sorted[key] = canonicalValue(entry);
    }
    return sorted;
  }
  return value;
}

/** Deterministic JSON for baseline digests and audit hashes. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value));
}

/**
 * Small synchronous SHA-256 implementation. Governance changes are synchronous
 * project mutations, so Web Crypto's promise-only digest API cannot protect the
 * chain before it is committed to state. This follows FIPS 180-4's 32-bit rounds.
 */
let cachedInitialHash: number[] | undefined;
let cachedRoundConstants: number[] | undefined;

export function sha256(message: string): string {
  const rightRotate = (value: number, amount: number) => (value >>> amount) | (value << (32 - amount));
  const maxWord = 2 ** 32;
  const words: number[] = [];
  const ascii = unescape(encodeURIComponent(message));
  const bitLength = ascii.length * 8;

  let hash = cachedInitialHash?.slice() ?? [];
  const constants = cachedRoundConstants?.slice() ?? [];
  if (hash.length === 0 || constants.length === 0) {
    const isComposite: Record<number, boolean> = {};
    let candidate = 2;
    while (constants.length < 64) {
      if (!isComposite[candidate]) {
        for (let multiple = candidate * candidate; multiple < 313; multiple += candidate) isComposite[multiple] = true;
        hash.push((Math.sqrt(candidate) * maxWord) | 0);
        constants.push((Math.cbrt(candidate) * maxWord) | 0);
      }
      candidate += 1;
    }
    cachedInitialHash = hash.slice(0, 8);
    cachedRoundConstants = constants.slice();
    hash = hash.slice(0, 8);
  }

  let padded = `${ascii}\x80`;
  while (padded.length % 64 !== 56) padded += "\x00";
  for (let index = 0; index < padded.length; index += 1) {
    const code = padded.charCodeAt(index);
    words[index >> 2] = (words[index >> 2] ?? 0) | (code << ((3 - index) % 4) * 8);
  }
  words.push((bitLength / maxWord) | 0, bitLength | 0);

  for (let offset = 0; offset < words.length; offset += 16) {
    const schedule = words.slice(offset, offset + 16);
    const previous = hash.slice();
    for (let index = 16; index < 64; index += 1) {
      const w15 = schedule[index - 15];
      const w2 = schedule[index - 2];
      const s0 = rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3);
      const s1 = rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10);
      schedule[index] = (schedule[index - 16] + s0 + schedule[index - 7] + s1) | 0;
    }
    for (let index = 0; index < 64; index += 1) {
      const s1 = rightRotate(hash[4], 6) ^ rightRotate(hash[4], 11) ^ rightRotate(hash[4], 25);
      const choose = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
      const temp1 = (hash[7] + s1 + choose + constants[index] + schedule[index]) | 0;
      const s0 = rightRotate(hash[0], 2) ^ rightRotate(hash[0], 13) ^ rightRotate(hash[0], 22);
      const majority = (hash[0] & hash[1]) ^ (hash[0] & hash[2]) ^ (hash[1] & hash[2]);
      const temp2 = (s0 + majority) | 0;
      hash = [(temp1 + temp2) | 0, hash[0], hash[1], hash[2], (hash[3] + temp1) | 0, hash[4], hash[5], hash[6]];
    }
    hash = hash.map((value, index) => (value + previous[index]) | 0);
  }

  return hash.map((value) => (value >>> 0).toString(16).padStart(8, "0")).join("");
}

function generatedId(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : Math.random().toString(36).slice(2, 18);
  return `${prefix}_${random}`;
}

function auditHash(entry: Omit<GovernanceAuditEntry, "hash">): string {
  return sha256(canonicalJson(entry));
}

function governedStateHash(governance: ProjectGovernance): string {
  return sha256(canonicalJson({
    schemaVersion: governance.schemaVersion,
    members: governance.members,
    reviews: governance.reviews,
    baselines: governance.baselines,
  }));
}

export interface GovernanceVerification {
  valid: boolean;
  brokenAt?: number;
  reason?: string;
}

export function verifyGovernanceHistory(governance: ProjectGovernance): GovernanceVerification {
  if (governance.auditLog.length === 0) return { valid: false, brokenAt: 1, reason: "The genesis entry is missing." };
  const ids = new Set<string>();
  let previousHash = GOVERNANCE_GENESIS_HASH;
  for (let index = 0; index < governance.auditLog.length; index += 1) {
    const entry = governance.auditLog[index];
    if (ids.has(entry.id)) return { valid: false, brokenAt: index + 1, reason: "An audit entry id is duplicated." };
    ids.add(entry.id);
    if (entry.sequence !== index + 1) return { valid: false, brokenAt: index + 1, reason: "The audit sequence is not contiguous." };
    if (entry.previousHash !== previousHash) return { valid: false, brokenAt: index + 1, reason: "The audit hash chain is broken." };
    const { hash, ...unsigned } = entry;
    if (hash !== auditHash(unsigned)) return { valid: false, brokenAt: index + 1, reason: "An audit entry was modified." };
    previousHash = hash;
  }
  const finalEntry = governance.auditLog[governance.auditLog.length - 1];
  if (finalEntry.stateHash !== governedStateHash(governance)) {
    return { valid: false, brokenAt: finalEntry.sequence, reason: "The governed project state no longer matches the sealed history." };
  }
  return { valid: true };
}

export function verifyProjectBaseline(baseline: { digest: string; snapshot: ProjectBaselineSnapshot }): boolean {
  return baseline.digest === sha256(canonicalJson(baseline.snapshot));
}

/**
 * Storage/store boundary guard. Existing audit entries and baselines must be an
 * exact prefix of the next state; a governance edit other than switching the
 * local acting identity must append a valid audit record.
 */
export function assertGovernanceTransition(previous: Project, next: Project): void {
  const before = previous.governance;
  const after = next.governance;
  if (!before || !after) throw new Error("A governance commit must preserve initialized governance state.");
  const beforeVerification = verifyGovernanceHistory(before);
  const afterVerification = verifyGovernanceHistory(after);
  if (!beforeVerification.valid) throw new Error(`Existing immutable history is invalid: ${beforeVerification.reason}`);
  if (!afterVerification.valid) throw new Error(`New immutable history is invalid: ${afterVerification.reason}`);
  if (after.auditLog.length < before.auditLog.length) throw new Error("Immutable audit history cannot be shortened.");
  for (let index = 0; index < before.auditLog.length; index += 1) {
    if (canonicalJson(before.auditLog[index]) !== canonicalJson(after.auditLog[index])) {
      throw new Error("Existing immutable audit entries cannot be changed.");
    }
  }
  if (after.baselines.length < before.baselines.length) throw new Error("Immutable baselines cannot be removed.");
  for (let index = 0; index < before.baselines.length; index += 1) {
    if (canonicalJson(before.baselines[index]) !== canonicalJson(after.baselines[index])) {
      throw new Error("Existing immutable baselines cannot be changed.");
    }
  }
  if (!after.baselines.every(verifyProjectBaseline)) throw new Error("A baseline snapshot failed SHA-256 verification.");

  const stableBefore = { ...before, activeMemberId: undefined, auditLog: [], baselines: [] };
  const stableAfter = { ...after, activeMemberId: undefined, auditLog: [], baselines: [] };
  const governedRecordsChanged = canonicalJson(stableBefore) !== canonicalJson(stableAfter)
    || after.baselines.length !== before.baselines.length;
  if (governedRecordsChanged && after.auditLog.length === before.auditLog.length) {
    throw new Error("Governance record changes must append an immutable audit entry.");
  }
}

function appendAudit(
  governance: ProjectGovernance,
  entry: Omit<GovernanceAuditEntry, "sequence" | "previousHash" | "stateHash" | "hash">,
  previousGovernance?: ProjectGovernance,
): ProjectGovernance {
  if (governance.auditLog.length > 0) {
    const verification = verifyGovernanceHistory(previousGovernance ?? governance);
    if (!verification.valid) throw new Error(`Immutable governance history failed verification: ${verification.reason}`);
  }
  const previousHash = governance.auditLog[governance.auditLog.length - 1]?.hash ?? GOVERNANCE_GENESIS_HASH;
  const unsigned: Omit<GovernanceAuditEntry, "hash"> = {
    ...entry,
    sequence: governance.auditLog.length + 1,
    previousHash,
    stateHash: governedStateHash(governance),
  };
  return { ...governance, auditLog: [...governance.auditLog, { ...unsigned, hash: auditHash(unsigned) }] };
}

function emptyGovernance(): ProjectGovernance {
  return { schemaVersion: GOVERNANCE_SCHEMA_VERSION, members: [], reviews: [], baselines: [], auditLog: [] };
}

export function ensureProjectGovernance(
  project: Project,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("audit"),
): Project {
  if (project.governance) {
    const existing = project.governance;
    const stateBound = existing.auditLog.every((entry) => typeof entry.stateHash === "string" && entry.stateHash.length === 64);
    if (stateBound) return project;
    // Development builds briefly wrote a genesis-only Phase 4 draft before
    // stateHash was added. That empty state is exactly reconstructable, so it
    // can be upgraded without inventing history. Any non-empty legacy state is
    // deliberately left untouched and will fail verification visibly.
    const [legacyGenesis] = existing.auditLog;
    if (existing.members.length === 0 && existing.reviews.length === 0 && existing.baselines.length === 0
      && existing.auditLog.length === 1 && legacyGenesis.action === "governance.initialized") {
      const upgraded = appendAudit(emptyGovernance(), {
        id: legacyGenesis.id,
        occurredAt: legacyGenesis.occurredAt,
        actorId: legacyGenesis.actorId,
        action: legacyGenesis.action,
        entityType: legacyGenesis.entityType,
        entityId: legacyGenesis.entityId,
        summary: legacyGenesis.summary,
      });
      return { ...project, governance: upgraded };
    }
    return project;
  }
  const governance = appendAudit(emptyGovernance(), {
    id: auditId,
    occurredAt,
    action: "governance.initialized",
    entityType: "governance",
    entityId: project.id,
    summary: "Enterprise governance controls initialized",
  });
  return { ...project, governance };
}

function governanceOf(project: Project): ProjectGovernance {
  const governance = project.governance;
  if (!governance) throw new Error("Project governance has not been initialized.");
  return governance;
}

function activeMember(governance: ProjectGovernance, actorId: string | undefined): GovernanceMember | undefined {
  return governance.members.find((member) => member.id === actorId && member.active);
}

function requirePermission(governance: ProjectGovernance, actorId: string | undefined, permission: GovernancePermission): GovernanceMember {
  const actor = activeMember(governance, actorId);
  if (!actor || !ROLE_PERMISSIONS[actor.role].includes(permission)) {
    throw new GovernanceAuthorizationError(`The active role is not permitted to ${permission.replace(/([A-Z])/g, " $1").toLowerCase()}.`);
  }
  return actor;
}

function withGovernance(project: Project, governance: ProjectGovernance, updatedAt: string): Project {
  return { ...project, governance, updatedAt };
}

export function selectGovernanceActor(project: Project, memberId: string): Project {
  const governance = governanceOf(project);
  if (!activeMember(governance, memberId)) throw new Error("The selected governance member is not active.");
  return { ...project, governance: { ...governance, activeMemberId: memberId } };
}

export function addGovernanceMember(
  project: Project,
  input: Pick<GovernanceMember, "name" | "role"> & { email?: string },
  actorId?: string,
  occurredAt = new Date().toISOString(),
  memberId = generatedId("member"),
  auditId = generatedId("audit"),
): Project {
  const governance = governanceOf(project);
  if (governance.members.length > 0) requirePermission(governance, actorId, "manageMembers");
  if (governance.members.length === 0 && input.role !== "owner") throw new Error("The first governance member must be an owner.");
  const name = input.name.trim();
  if (!name) throw new Error("Member name is required.");
  if (governance.members.some((member) => member.id === memberId)) throw new Error("Governance member id already exists.");
  const member: GovernanceMember = {
    id: memberId,
    name,
    email: input.email?.trim() || undefined,
    role: input.role,
    active: true,
    createdAt: occurredAt,
  };
  const next = appendAudit({
    ...governance,
    activeMemberId: governance.activeMemberId ?? memberId,
    members: [...governance.members, member],
  }, {
    id: auditId,
    occurredAt,
    actorId,
    action: "member.added",
    entityType: "member",
    entityId: memberId,
    summary: `${name} added as ${GOVERNANCE_ROLE_LABELS[input.role]}`,
  }, governance);
  return withGovernance(project, next, occurredAt);
}

export function changeGovernanceMemberRole(
  project: Project,
  memberId: string,
  role: GovernanceRole,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("audit"),
): Project {
  const governance = governanceOf(project);
  requirePermission(governance, actorId, "manageMembers");
  const member = governance.members.find((candidate) => candidate.id === memberId);
  if (!member || !member.active) throw new Error("Active governance member not found.");
  if (member.role === role) return project;
  const members = governance.members.map((candidate) => candidate.id === memberId ? { ...candidate, role } : candidate);
  if (!members.some((candidate) => candidate.active && candidate.role === "owner")) throw new Error("At least one active owner is required.");
  const next = appendAudit({ ...governance, members }, {
    id: auditId,
    occurredAt,
    actorId,
    action: "member.roleChanged",
    entityType: "member",
    entityId: memberId,
    summary: `${member.name} changed from ${GOVERNANCE_ROLE_LABELS[member.role]} to ${GOVERNANCE_ROLE_LABELS[role]}`,
  }, governance);
  return withGovernance(project, next, occurredAt);
}

export function deactivateGovernanceMember(
  project: Project,
  memberId: string,
  actorId?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("audit"),
): Project {
  const governance = governanceOf(project);
  requirePermission(governance, actorId, "manageMembers");
  const member = governance.members.find((candidate) => candidate.id === memberId);
  if (!member || !member.active) throw new Error("Active governance member not found.");
  const members = governance.members.map((candidate) => candidate.id === memberId ? { ...candidate, active: false } : candidate);
  if (!members.some((candidate) => candidate.active && candidate.role === "owner")) throw new Error("At least one active owner is required.");
  const replacementActor = governance.activeMemberId === memberId
    ? members.find((candidate) => candidate.active)?.id
    : governance.activeMemberId;
  const next = appendAudit({ ...governance, members, activeMemberId: replacementActor }, {
    id: auditId,
    occurredAt,
    actorId,
    action: "member.deactivated",
    entityType: "member",
    entityId: memberId,
    summary: `${member.name} deactivated`,
  }, governance);
  return withGovernance(project, next, occurredAt);
}

export function createGovernanceReview(
  project: Project,
  input: Pick<GovernanceReview, "title" | "scope" | "reviewerId"> & { approverId?: string; dueAt?: string },
  actorId?: string,
  occurredAt = new Date().toISOString(),
  reviewId = generatedId("review"),
  auditId = generatedId("audit"),
): Project {
  const governance = governanceOf(project);
  const actor = requirePermission(governance, actorId, "manageReviews");
  const reviewer = activeMember(governance, input.reviewerId);
  if (!reviewer || !ROLE_PERMISSIONS[reviewer.role].includes("reviewWork")) throw new Error("Assign an active member with review permission.");
  const approver = input.approverId ? activeMember(governance, input.approverId) : undefined;
  if (input.approverId && (!approver || !ROLE_PERMISSIONS[approver.role].includes("approveWork"))) {
    throw new Error("Assign an active member with approval permission.");
  }
  if (input.approverId === input.reviewerId) throw new Error("Reviewer and approver must be independent members.");
  const title = input.title.trim();
  if (!title) throw new Error("Review title is required.");
  const review: GovernanceReview = {
    id: reviewId,
    title,
    scope: input.scope,
    reviewerId: input.reviewerId,
    approverId: input.approverId,
    dueAt: input.dueAt || undefined,
    status: "open",
    createdBy: actor.id,
    createdAt: occurredAt,
    updatedAt: occurredAt,
  };
  const next = appendAudit({ ...governance, reviews: [...governance.reviews, review] }, {
    id: auditId,
    occurredAt,
    actorId: actor.id,
    action: "review.created",
    entityType: "review",
    entityId: reviewId,
    summary: `${title} assigned to ${reviewer.name}`,
  }, governance);
  return withGovernance(project, next, occurredAt);
}

const REVIEW_TRANSITIONS: Record<GovernanceReviewStatus, readonly GovernanceReviewStatus[]> = {
  open: ["inReview", "cancelled"],
  inReview: ["changesRequested", "approved", "cancelled"],
  changesRequested: ["inReview", "cancelled"],
  approved: [],
  cancelled: [],
};

export function setGovernanceReviewStatus(
  project: Project,
  reviewId: string,
  status: GovernanceReviewStatus,
  actorId?: string,
  decisionNote?: string,
  occurredAt = new Date().toISOString(),
  auditId = generatedId("audit"),
): Project {
  const governance = governanceOf(project);
  const review = governance.reviews.find((candidate) => candidate.id === reviewId);
  if (!review) throw new Error("Governance review not found.");
  if (!REVIEW_TRANSITIONS[review.status].includes(status)) throw new Error(`Review cannot move from ${review.status} to ${status}.`);

  if (status === "approved") {
    if (!review.approverId) throw new GovernanceAuthorizationError("An independent approver must be assigned before approval.");
    if (actorId !== review.approverId || !governanceMemberCan(governance, actorId, "approveWork")) {
      throw new GovernanceAuthorizationError("Only the assigned approver may approve this review.");
    }
  } else if (status === "inReview" || status === "changesRequested") {
    if (actorId !== review.reviewerId || !governanceMemberCan(governance, actorId, "reviewWork")) {
      throw new GovernanceAuthorizationError("Only the assigned reviewer may perform this review transition.");
    }
  } else {
    requirePermission(governance, actorId, "manageReviews");
  }
  const note = decisionNote?.trim() || undefined;
  if ((status === "changesRequested" || status === "approved") && !note) throw new Error("A decision note is required.");

  const reviews = governance.reviews.map((candidate) => candidate.id === reviewId
    ? { ...candidate, status, decisionNote: note ?? candidate.decisionNote, updatedAt: occurredAt }
    : candidate);
  const next = appendAudit({ ...governance, reviews }, {
    id: auditId,
    occurredAt,
    actorId,
    action: "review.statusChanged",
    entityType: "review",
    entityId: reviewId,
    summary: `${review.title} moved from ${GOVERNANCE_REVIEW_STATUS_LABELS[review.status]} to ${GOVERNANCE_REVIEW_STATUS_LABELS[status]}`,
  }, governance);
  return withGovernance(project, next, occurredAt);
}

export function createProjectBaseline(
  project: Project,
  input: { name: string; note?: string },
  actorId?: string,
  occurredAt = new Date().toISOString(),
  baselineId = generatedId("baseline"),
  auditId = generatedId("audit"),
): Project {
  const governance = governanceOf(project);
  const actor = requirePermission(governance, actorId, "createBaselines");
  const name = input.name.trim();
  if (!name) throw new Error("Baseline name is required.");
  const snapshot = structuredClone(project) as Project;
  delete snapshot.governance;
  const digest = sha256(canonicalJson(snapshot));
  const baseline = {
    id: baselineId,
    name,
    note: input.note?.trim() || undefined,
    createdBy: actor.id,
    createdAt: occurredAt,
    digest,
    snapshot,
  };
  const next = appendAudit({ ...governance, baselines: [...governance.baselines, baseline] }, {
    id: auditId,
    occurredAt,
    actorId: actor.id,
    action: "baseline.created",
    entityType: "baseline",
    entityId: baselineId,
    summary: `${name} sealed with SHA-256 ${digest.slice(0, 12)}`,
  }, governance);
  return withGovernance(project, next, occurredAt);
}

export function governanceSummary(governance: ProjectGovernance) {
  return {
    activeMembers: governance.members.filter((member) => member.active).length,
    openReviews: governance.reviews.filter((review) => !["approved", "cancelled"].includes(review.status)).length,
    approvedReviews: governance.reviews.filter((review) => review.status === "approved").length,
    baselines: governance.baselines.length,
    auditEntries: governance.auditLog.length,
    integrity: verifyGovernanceHistory(governance),
  };
}
