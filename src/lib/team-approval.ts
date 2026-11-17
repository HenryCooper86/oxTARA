import type { TeamApprovalEnvelope, TeamReviewRecord, TeamReviewTrust } from "./team-review-contract";

export const APPROVAL_RECEIPT_LIMIT = 64 * 1024;
export const MAX_TEAM_APPROVALS = 100;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const bounded = (value: unknown, max: number): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const hex = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const accountId = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value) && Number.isSafeInteger(Number(value));
const identity = (value: unknown) => object(value) && accountId(value.id) && typeof value.login === "string" && /^[a-zA-Z0-9-]{1,39}$/.test(value.login);
const date = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

/** Trust is configured on this device, never supplied by an assessment or receipt. */
export function normalizeTeamReviewTrust(raw: unknown): TeamReviewTrust | undefined {
  if (!object(raw) || typeof raw.origin !== "string" || typeof raw.publicKey !== "string" || raw.publicKey.length > 1024) return undefined;
  try {
    const url = new URL(raw.origin.trim());
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) return undefined;
    const key = raw.publicKey.trim();
    if (!/^-----BEGIN PUBLIC KEY-----\s+[A-Za-z0-9+/=\s]+\s+-----END PUBLIC KEY-----$/.test(key)) return undefined;
    return { origin: url.origin, publicKey: key };
  } catch { return undefined; }
}

export function approvalEnvelopeProblem(value: unknown): string | null {
  if (!object(value) || value.version !== 1 || value.algorithm !== "Ed25519" ||
    Object.keys(value).some(key => !["version", "algorithm", "payload", "signature"].includes(key)) ||
    !bounded(value.payload, APPROVAL_RECEIPT_LIMIT) || typeof value.signature !== "string" || !/^[A-Za-z0-9_-]{85}[AQgw]$/.test(value.signature)) return "Not a supported signed approval receipt";
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > APPROVAL_RECEIPT_LIMIT) return "Approval receipt exceeds 64 KiB";
  return null;
}

export function parseApprovalEnvelope(text: string): TeamApprovalEnvelope {
  if (new TextEncoder().encode(text).byteLength > APPROVAL_RECEIPT_LIMIT) throw new Error("Approval receipt exceeds 64 KiB");
  const value: unknown = JSON.parse(text);
  const problem = approvalEnvelopeProblem(value);
  if (problem) throw new Error(problem);
  return value as TeamApprovalEnvelope;
}

async function trustedKey(raw: TeamReviewTrust) {
  const trust = normalizeTeamReviewTrust(raw);
  if (!trust) throw new Error("Configure the review service address and public verification key in Settings first");
  if (!globalThis.crypto?.subtle) throw new Error("This runtime cannot verify approvals. Update oxTARA or use a supported secure browser.");
  try {
    const base64 = trust.publicKey.replace(/-----[A-Z ]+-----/g, "").replace(/\s/g, "");
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const key = await crypto.subtle.importKey("spki", bytes, "Ed25519", false, ["verify"]);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return { trust, key, fingerprint: Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") };
  } catch { throw new Error("Cannot use this verification key. Check that it is an Ed25519 public key and that your runtime supports Ed25519."); }
}
export async function reviewKeyFingerprint(trust: TeamReviewTrust) { return (await trustedKey(trust)).fingerprint; }

export async function verifyTeamApproval(envelope: TeamApprovalEnvelope, rawTrust: TeamReviewTrust) {
  const problem = approvalEnvelopeProblem(envelope);
  if (problem) throw new Error(problem);
  const { trust, key, fingerprint } = await trustedKey(rawTrust);
  const signature = Uint8Array.from(atob(envelope.signature.replace(/-/g, "+").replace(/_/g, "/") + "=="), char => char.charCodeAt(0));
  if (!await crypto.subtle.verify("Ed25519", key, signature, new TextEncoder().encode(envelope.payload))) throw new Error("Approval signature does not match the trusted verification key");
  const record: unknown = JSON.parse(envelope.payload);
  if (!object(record) || record.kind !== "oxtara-team-decision" || record.version !== 1 || record.status !== "approved" || record.revision !== 2 ||
    !bounded(record.id, 36) || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(record.id) ||
    !bounded(record.title, 200) || !bounded(record.projectId, 200) || !bounded(record.name, 500) || !hex(record.digest) || !hex(record.previous) ||
    !identity(record.requester) || !accountId(record.reviewerId) || !accountId(record.approverId) || !date(record.createdAt) ||
    !Array.isArray(record.decisions) || record.decisions.length !== 2) throw new Error("Receipt does not contain a complete approved review");
  if (record.issuer !== trust.origin) throw new Error("Approval belongs to a different review service");
  const requester = record.requester as { id: string };
  if (new Set([requester.id, record.reviewerId, record.approverId]).size !== 3) throw new Error("Approval requires three independent GitHub accounts");
  let previousDate = record.createdAt;
  for (const [index, decision] of record.decisions.entries()) {
    if (!object(decision) || !identity(decision.actor) || (decision.actor as { id: string }).id !== (index === 0 ? record.reviewerId : record.approverId) ||
      decision.action !== (index === 0 ? "recommend" : "approve") || !bounded(decision.note, 4000) || !date(decision.occurredAt) || decision.occurredAt < previousDate) throw new Error("Receipt has invalid or out-of-order approval decisions");
    previousDate = decision.occurredAt;
  }
  return { record: record as unknown as TeamReviewRecord, fingerprint };
}
