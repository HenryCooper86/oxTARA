import type { AiSettings, Project } from "./types";
import { MAX_TEAM_APPROVALS, normalizeTeamReviewTrust, parseApprovalEnvelope, verifyTeamApproval } from "./team-approval";
import { createReviewSnapshot } from "./team-review-snapshot";

interface ApprovalPorts {
  currentRef: { current: Project | null };
  settingsRef: { current: AiSettings };
  applyCurrent: (project: Project) => void;
  scheduleSave: (project: Project) => void;
  isLocked: (id: string) => boolean;
}
/** The selection's project object also guards time spent in the file picker. */
export async function commitTeamApproval(ports: ApprovalPorts, text: string, expected: Project): Promise<void> {
  if (ports.currentRef.current !== expected || ports.isLocked(expected.id)) throw new Error("The project changed while choosing the receipt. Try importing again.");
  const trust = normalizeTeamReviewTrust(ports.settingsRef.current.teamReview);
  if (!trust) throw new Error("Configure your review service in Settings first");
  const envelope = parseApprovalEnvelope(text);
  const { record } = await verifyTeamApproval(envelope, trust);
  const current = ports.currentRef.current;
  if (current !== expected || ports.isLocked(expected.id) || JSON.stringify(normalizeTeamReviewTrust(ports.settingsRef.current.teamReview)) !== JSON.stringify(trust)) throw new Error("The project or trusted service changed during verification. Try importing again.");
  if (record.projectId !== current.id || record.digest !== createReviewSnapshot(current).digest) throw new Error("This approval is for a different assessment snapshot. Export and review the current assessment first.");
  const existing = current.teamApprovals ?? [];
  if (existing.some(item => item.payload === envelope.payload && item.signature === envelope.signature)) return;
  if (existing.length >= MAX_TEAM_APPROVALS) throw new Error("This project already contains 100 approval receipts");
  const next = { ...current, teamApprovals: [...existing, envelope], updatedAt: new Date().toISOString() };
  ports.applyCurrent(next);
  ports.scheduleSave(next);
}
