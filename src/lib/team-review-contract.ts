export interface TeamIdentity { id: string; login: string; roles?: string[] }
export type TeamReviewStatus = "submitted" | "reviewed" | "approved" | "changesRequested";
export interface TeamReviewRecord {
  kind: "oxtara-team-decision";
  version: 1;
  issuer: string;
  id: string;
  title: string;
  projectId: string;
  name: string;
  digest: string;
  requester: TeamIdentity;
  reviewerId: string;
  approverId: string;
  createdAt: string;
  revision: number;
  status: TeamReviewStatus;
  previous: string;
  decisions: { actor: TeamIdentity; action: "recommend" | "approve" | "requestChanges"; note: string; occurredAt: string }[];
}
export interface TeamApprovalEnvelope { version: 1; algorithm: "Ed25519"; payload: string; signature: string }
/** Device configuration; never trust a key embedded in a project or receipt. */
export interface TeamReviewTrust {
  origin: string;
  publicKey: string;
  /** Optional retired Ed25519 public PEMs retained to verify historical receipts after key rotation. */
  previousPublicKeys?: string[];
}
