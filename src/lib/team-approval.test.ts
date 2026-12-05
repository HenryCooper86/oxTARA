import { approvalFixture as fixture } from "./__fixtures__/team-approval";
import { describe, expect, it } from "vitest";
import { normalizeTeamReviewTrust, parseApprovalEnvelope, verifyTeamApproval, reviewKeyFingerprint } from "./team-approval";
import type { TeamReviewRecord } from "./team-review-contract";


describe("trusted team approvals", () => {
  it("verifies exact signed payload bytes and a separate trusted key", async () => {
    const f = await fixture();
    expect((await verifyTeamApproval(await f.sign(), f.trust)).record).toEqual(f.record);
    expect(await reviewKeyFingerprint(f.trust)).toMatch(/^[a-f0-9]{64}$/);
    const receipt = await f.sign();
    await expect(verifyTeamApproval({ ...receipt, payload: receipt.payload + " " }, f.trust)).rejects.toThrow(/signature/i);
    await expect(verifyTeamApproval(receipt, (await fixture()).trust)).rejects.toThrow(/signature/i);
    await expect(verifyTeamApproval(receipt, { ...f.trust, origin: "https://other.example.com" })).rejects.toThrow(/service/i);
  });
  it("rejects signed incomplete, ambiguous, or non-independent decisions", async () => {
    const f = await fixture();
    for (const patch of [
      { status: "reviewed" }, { revision: 1 }, { reviewerId: "1" }, { approverId: "2" },
      { decisions: f.record.decisions.slice(1) }, { digest: "invalid" }, { previous: "" },
      { decisions: [...f.record.decisions].reverse() },
      { decisions: f.record.decisions.map(d => ({ ...d, occurredAt: "invalid" })) },
      { decisions: f.record.decisions.map(d => ({ ...d, note: "" })) },
    ]) await expect(verifyTeamApproval(await f.sign({ ...f.record, ...patch } as TeamReviewRecord), f.trust)).rejects.toThrow();
  });
  it("bounds envelopes and rejects unexpected fields and noncanonical signatures", async () => {
    const f = await fixture(); const receipt = await f.sign();
    expect(parseApprovalEnvelope(JSON.stringify(receipt))).toEqual(receipt);
    for (const bad of [{ ...receipt, publicKey: f.trust.publicKey }, { ...receipt, signature: receipt.signature + "=" }, { ...receipt, payload: "x".repeat(65536) }, { ...receipt, version: 2 }]) expect(() => parseApprovalEnvelope(JSON.stringify(bad))).toThrow();
  });
  it("accepts only explicit service origins and public keys", async () => {
    const f = await fixture();
    expect(normalizeTeamReviewTrust({ ...f.trust, origin: f.trust.origin + "/" })?.origin).toBe(f.trust.origin);
    for (const origin of ["javascript:alert(1)", "https://user@example.com", "https://example.com/path", "https://example.com?q=1", "http://example.com", "https://example.com/#x"]) expect(normalizeTeamReviewTrust({ ...f.trust, origin })).toBeUndefined();
    expect(normalizeTeamReviewTrust({ ...f.trust, publicKey: "private or malformed" })).toBeUndefined();
    expect(normalizeTeamReviewTrust({ ...f.trust, origin: "http://127.0.0.1:3040" })).toBeDefined();
  });
  it("verifies historical receipts signed by a retired key listed in previousPublicKeys", async () => {
    const oldFixture = await fixture();
    const newFixture = await fixture();
    const oldReceipt = await oldFixture.sign();
    await expect(verifyTeamApproval(oldReceipt, newFixture.trust)).rejects.toThrow(/signature/i);
    const rotatedTrust = { ...newFixture.trust, previousPublicKeys: [oldFixture.trust.publicKey] };
    const verified = await verifyTeamApproval(oldReceipt, rotatedTrust);
    expect(verified.record).toEqual(oldFixture.record);
    expect(verified.fingerprint).toBe(await reviewKeyFingerprint(oldFixture.trust));
    expect(normalizeTeamReviewTrust({ ...newFixture.trust, previousPublicKeys: ["not a pem"] })).toBeUndefined();
  });
});
