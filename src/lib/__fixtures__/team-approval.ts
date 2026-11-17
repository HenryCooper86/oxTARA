import { newProject } from "../engine";
import { createReviewSnapshot } from "../team-review-snapshot";
import type { TeamReviewRecord } from "../team-review-contract";
export async function approvalFixture() {
  const keys = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const bytes = new Uint8Array(await crypto.subtle.exportKey("spki", keys.publicKey));
  const publicKey = `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...bytes))}\n-----END PUBLIC KEY-----`;
  const trust = { origin: "https://reviews.example.com", publicKey };
  const project = newProject({ feasibilityMethod: "max" });
  const record: TeamReviewRecord = {
    kind: "oxtara-team-decision", version: 1, issuer: trust.origin,
    id: crypto.randomUUID(), title: "Release approval", projectId: project.id, name: project.name,
    digest: createReviewSnapshot(project).digest, requester: { id: "1", login: "author" },
    reviewerId: "2", approverId: "3", createdAt: "2026-11-17T10:00:00.000Z", revision: 2,
    status: "approved", previous: "a".repeat(64), decisions: [
      { actor: { id: "2", login: "reviewer" }, action: "recommend", note: "Reviewed", occurredAt: "2026-11-17T10:01:00.000Z" },
      { actor: { id: "3", login: "approver" }, action: "approve", note: "Approved", occurredAt: "2026-11-17T10:02:00.000Z" },
    ],
  };
  const sign = async (value = record) => {
    const payload = JSON.stringify(value);
    const signature = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(payload))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return { version: 1 as const, algorithm: "Ed25519" as const, payload, signature };
  };
  return { trust, project, record, sign };
}
