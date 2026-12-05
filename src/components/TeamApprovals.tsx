import React, { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../lib/store-context";
import { APPROVAL_RECEIPT_LIMIT, normalizeTeamReviewTrust, reviewKeyFingerprint, verifyTeamApproval } from "../lib/team-approval";
import { createReviewSnapshot } from "../lib/team-review-snapshot";
import { pickTextFile, saveTextFile } from "../lib/file-exchange";
import { openExternalLink } from "../lib/markdown-links";
import type { TeamApprovalEnvelope, TeamReviewRecord, TeamReviewTrust } from "../lib/team-review-contract";
import { Button, Card, Field, TextArea, TextInput } from "./ui";

const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

export function TeamReviewSettings() {
  const app = useApp();
  const configured = app.settings.teamReview;
  const generation = useRef(0);
  const latestTrust = useRef(configured);
  latestTrust.current = configured;
  useEffect(() => () => { generation.current++; }, []);
  const [origin, setOrigin] = useState(configured?.origin ?? "");
  const [publicKey, setPublicKey] = useState(configured?.publicKey ?? "");
  const [previousKeysText, setPreviousKeysText] = useState((configured?.previousPublicKeys ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const configuredPreviousText = (configured?.previousPublicKeys ?? []).join("\n");
  useEffect(() => {
    setOrigin(configured?.origin ?? "");
    setPublicKey(configured?.publicKey ?? "");
    setPreviousKeysText(configuredPreviousText);
  }, [configured?.origin, configured?.publicKey, configuredPreviousText]);
  async function save() {
    const operation = ++generation.current;
    setBusy(true); setMessage("");
    try {
      const trimmedPrev = previousKeysText.trim();
      const previousPublicKeys = trimmedPrev
        ? (trimmedPrev.match(/-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/g) ?? [trimmedPrev])
        : undefined;
      const trust = normalizeTeamReviewTrust({ origin, publicKey, ...(previousPublicKeys ? { previousPublicKeys } : {}) });
      if (!trust) throw new Error("Enter an HTTPS service origin (for example https://reviews.example.com) and valid PEM public key(s). HTTP is allowed only on localhost for testing.");
      const fingerprint = await reviewKeyFingerprint(trust);
      if (generation.current !== operation || latestTrust.current !== configured) return;
      app.updateSettings({ teamReview: trust });
      const saved = await app.saveSettingsNow();
      if (generation.current !== operation) return;
      setMessage(saved ? `Review service saved. Key fingerprint (SHA-256): ${fingerprint}` : "The service is configured for this session, but settings could not be saved. Try again.");
    } catch (error) { if (generation.current === operation) setMessage(reason(error)); }
    finally { if (generation.current === operation) setBusy(false); }
  }
  return <Card title="Team approvals" subtitle="Use GitHub sign-in in your team's review portal. Configure trust separately on each device.">
    <p>Ask your review-service administrator for its address and Ed25519 public verification key. Confirm the key fingerprint through a trusted channel before importing approvals. No GitHub secret belongs here.</p>
    <div className="team-approval-fields">
      <Field label="Review service address"><TextInput value={origin} onChange={event => setOrigin(event.target.value)} disabled={busy} placeholder="https://reviews.example.com" /></Field>
      <Field label="Public verification key"><TextArea value={publicKey} onChange={event => setPublicKey(event.target.value)} disabled={busy} rows={4} spellCheck={false} placeholder="-----BEGIN PUBLIC KEY-----" /></Field>
      <Field label="Previous verification keys (optional, for key rotation)" hint="Paste one or more retired Ed25519 PEM public keys to keep verifying historical receipts after rotating the active signing key.">
        <TextArea value={previousKeysText} onChange={event => setPreviousKeysText(event.target.value)} disabled={busy} rows={3} spellCheck={false} placeholder="-----BEGIN PUBLIC KEY-----" />
      </Field>
      <div className="team-approval-actions"><Button disabled={busy} onClick={() => void save()}>{busy ? "Checking key…" : "Save review service"}</Button>
        {configured && <Button variant="ghost" disabled={busy} onClick={async () => { setBusy(true); app.updateSettings({ teamReview: undefined }); try { await app.saveSettingsNow(); setMessage("Service trust removed from this session. Stored receipts will be unverified until a trusted key is configured."); } finally { setBusy(false); } }}>Forget service</Button>}
      </div>
      <p role="status" className="team-approval-message">{message}</p>
    </div>
  </Card>;
}

function Receipt({ envelope, trust, projectId, digest }: { envelope: TeamApprovalEnvelope; trust?: TeamReviewTrust; projectId: string; digest?: string }) {
  const [verification, setVerification] = useState<{ envelope: TeamApprovalEnvelope; trust: TeamReviewTrust; record?: TeamReviewRecord; error?: string; fingerprint?: string }>();
  useEffect(() => {
    let active = true;
    if (trust) void verifyTeamApproval(envelope, trust).then(result => {
      if (active) setVerification({ envelope, trust, ...result });
    }, error => { if (active) setVerification({ envelope, trust, error: reason(error) }); });
    return () => { active = false; };
  }, [envelope, trust]);
  // Never display a previous key's result during the render before the effect runs.
  const result = verification?.envelope === envelope && verification.trust === trust ? verification : undefined;
  if (!trust || !result?.record) return <li className="team-approval-receipt"><b>{trust && !result ? "Checking approval…" : "Unverified receipt"}</b><p>{!trust ? "Configure a trusted service in Settings to verify this receipt." : result?.error}</p></li>;
  const record = result.record;
  const matches = record.projectId === projectId && record.digest === digest;
  return <li className="team-approval-receipt">
    <h3>{record.title}</h3>
    <p><strong>{matches ? "Verified approval · current snapshot" : "Verified signature · earlier or different snapshot"}</strong></p>
    {!matches && <p>This receipt does not approve the current assessment. Export a new snapshot for review.</p>}
    <p>Requested by @{record.requester.login} (GitHub ID {record.requester.id}). Reviewed by @{record.decisions[0].actor.login} (ID {record.reviewerId}); approved by @{record.decisions[1].actor.login} (ID {record.approverId}).</p>
    <details><summary>Decision evidence and verification details</summary>
      <p>Service: {record.issuer}</p><p>Review: {record.id}</p>
      {record.decisions.map(decision => <div key={decision.action}><b>{decision.action === "recommend" ? "Review recommendation" : "Approval"} · {new Date(decision.occurredAt).toLocaleString()}</b><p className="team-approval-note">{decision.note}</p></div>)}
      <p>Snapshot SHA-256: <code>{record.digest}</code></p><p>Key SHA-256: <code>{result.fingerprint}</code></p>
    </details>
  </li>;
}

export function TeamApprovalsPanel() {
  const app = useApp(); const project = app.current;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const digest = useMemo(() => {
    if (!project?.teamApprovals?.length) return undefined;
    try { return createReviewSnapshot(project).digest; } catch { return undefined; }
  }, [project]);
  if (!project) return null;
  const trust = app.settings.teamReview;
  async function run(task: () => Promise<string>) {
    setBusy(true); setMessage("");
    try { setMessage(await task()); } catch (error) { setMessage(reason(error)); }
    finally { setBusy(false); }
  }
  return <Card title="Authenticated team approvals" subtitle="Review an exact assessment snapshot with three distinct GitHub accounts: submitter, reviewer, and approver.">
    <ol className="team-approval-steps"><li>Export the assessment snapshot.</li><li>Upload it to your review portal, then have your assigned reviewer and approver sign in and decide.</li><li>Download the signed approval receipt and import it here.</li></ol>
    {!trust && <p>Start by configuring your team's service address and public verification key in Settings.</p>}
    {trust && <p>Review service: <strong>{trust.origin}</strong></p>}
    <div className="team-approval-actions">
      <Button disabled={busy} onClick={() => void run(async () => {
        const snapshot = createReviewSnapshot(project);
        return await saveTextFile("assessment.review.json", snapshot.text, "json", "Review snapshot") ? "Snapshot exported. Upload this file to your team review portal." : "Export cancelled.";
      })}>Export review snapshot</Button>
      <Button disabled={busy || !trust} onClick={() => void run(async () => {
        const normalized = normalizeTeamReviewTrust(trust); if (!normalized) throw new Error("Configure a valid review service first");
        await openExternalLink(normalized.origin); return "Review portal opened in your browser.";
      })}>Open review portal</Button>
      <Button disabled={busy || !trust} onClick={() => void run(async () => {
        const file = await pickTextFile("Signed approval receipt", ["json"], APPROVAL_RECEIPT_LIMIT);
        if (!file) return "Import cancelled.";
        await app.importTeamApproval(file.text, project); return "Approval verified and attached. The project save indicator shows persistence status.";
      })}>Import approval receipt</Button>
      <Button variant="ghost" disabled={busy} onClick={() => app.setView("settings")}>Review service settings</Button>
    </div>
    <p role="status" className="team-approval-message">{busy ? "Working…" : message}</p>
    {project.teamApprovals?.length ? <ul className="team-approval-list">{project.teamApprovals.map((receipt, index) => <Receipt key={index} envelope={receipt} trust={trust} projectId={project.id} digest={digest} />)}</ul> : <p>No authenticated approvals attached yet.</p>}
    <p>Local role selection and review history below do not authenticate a team member. Signed receipts are verified again whenever you open them or change the trusted service.</p>
  </Card>;
}
