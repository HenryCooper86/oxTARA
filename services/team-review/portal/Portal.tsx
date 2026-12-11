import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { parseReviewSnapshot, REVIEW_SNAPSHOT_LIMIT } from "../../../src/lib/team-review-snapshot";
import { summarizeProject, threatRisk, FEAS_METRIC_LABELS } from "../../../src/lib/engine";
import { RISK_NAMES } from "../../../src/lib/risk-labels";
import { riskModelOf } from "../../../src/lib/risk-model";
import { RecordReader } from "./RecordReader";
import type { Project } from "../../../src/lib/types";
import type { TeamIdentity, TeamReviewRecord, TeamReviewStatus } from "../../../src/lib/team-review-contract";
import "../../../src/styles/tokens.css";
import "./portal.css";

interface Session { identity: TeamIdentity & { roles: string[] }; csrfToken: string }
interface Member { id: string; roles: string[]; login?: string }
type Snapshot = ReturnType<typeof parseReviewSnapshot>;
type Theme = "system" | "dark" | "light";
const statuses: Record<TeamReviewStatus, string> = { submitted: "Awaiting review", reviewed: "Awaiting approval", approved: "Approved", changesRequested: "Changes requested" };
class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
async function request<T>(path: string, options: RequestInit = {}, text = false): Promise<T> {
  let response: Response;
  try { response = await fetch(path, { credentials: "same-origin", signal: AbortSignal.timeout(15000), ...options }); }
  catch { throw new ApiError("The review service could not be reached. Check your connection and try again.", 0); }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error || "The review service could not complete this request. Try again.", response.status);
  }
  return (response.status === 204 ? undefined : text ? await response.text() : await response.json()) as T;
}
const selectedFromUrl = () => { const id = new URL(location.href).searchParams.get("review"); return id && /^[a-f0-9-]{36}$/.test(id) ? id : null; };
const account = (id: string, members: Member[]) => { const member = members.find(member => member.id === id); return member?.login ? `@${member.login} · GitHub ID ${id}` : `GitHub ID ${id}`; };
const shortDate = (value: string) => new Date(value).toLocaleString();

function Assessment({ project }: { project: Project }) {
  const [itemId, setItemId] = useState(project.items[0]?.id ?? "");
  const item = project.items.find(item => item.id === itemId) ?? project.items[0];
  const [assetId, setAssetId] = useState("");
  const asset = item?.assets.find(asset => asset.id === assetId) ?? item?.assets[0];
  const [page, setPage] = useState(0);
  const threats = asset?.threatScenarios ?? [];
  const pageCount = Math.max(1, Math.ceil(threats.length / 20));
  const summary = useMemo(() => summarizeProject(project, project.feasibilityMethod!), [project]);
  return <section className="review-assessment" data-snapshot-ready="true" aria-label="Submitted assessment">
    <h2>Submitted assessment</h2>
    <p>{summary.assetCount} assets · {summary.threatCount} threats · {summary.attackPathCount} attack paths. Feasibility method: {project.feasibilityMethod}.</p>
    <p className="preserve-lines">{project.description || "No project description supplied."}</p>
    {item ? <>
      <div className="form-pair">
        <label>Item<select aria-label="Assessment item" value={item.id} onChange={event => { setItemId(event.target.value); setAssetId(""); setPage(0); }}>{project.items.map(item => <option key={item.id} value={item.id}>{item.name || "Unnamed item"}</option>)}</select></label>
        <label>Asset<select aria-label="Assessment asset" value={asset?.id ?? ""} onChange={event => { setAssetId(event.target.value); setPage(0); }}>{item.assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name || "Unnamed asset"}</option>)}</select></label>
      </div>
      <p className="preserve-lines">{item.description}</p>
      {asset ? <><h3>{asset.name || "Unnamed asset"}</h3><p className="preserve-lines">{asset.description}</p>
        <details><summary>Damage scenarios ({asset.damageScenarios.length})</summary>{asset.damageScenarios.map(damage => <article key={damage.id}><h4>{damage.title || "Untitled damage"}</h4><p>{damage.description}</p><p>Impact ratings: {Object.entries(damage.impact).map(([key, rating]) => `${key} ${rating ?? "unassessed"}`).join(" · ")}</p><p>{damage.impactRationale}</p></article>)}</details>
        <h3>Threat scenarios</h3>
        {!threats.length && <p>No threats recorded for this asset.</p>}
        {threats.slice(page * 20, page * 20 + 20).map(threat => {
          const risk = threatRisk(asset, threat, project.feasibilityMethod!, riskModelOf(project));
          return <details key={threat.id} className="threat-detail"><summary>{threat.title || "Untitled threat"}</summary><p className="preserve-lines">{threat.description}</p><p>Category: {threat.stride} · Initial risk: {risk === null ? "Unassessed" : RISK_NAMES[risk]}</p>{threat.attackPaths.map(path => <article key={path.id}><h4>{path.title || "Untitled attack path"}</h4><p className="preserve-lines">{path.description}</p><p>Feasibility: {Object.entries(path.feasibility).map(([key, rating]) => `${FEAS_METRIC_LABELS[key as keyof typeof FEAS_METRIC_LABELS] ?? key} ${rating ?? "unassessed"}`).join(" · ")}</p><p>{path.feasibilityRationale || "No feasibility rationale supplied."}</p>{path.treatment && <RecordReader value={path.treatment} name="Treatment decision" />}</article>)}<h4>Linked controls</h4>{(threat.controlLinks ?? []).length ? (threat.controlLinks ?? []).map(link => { const control = project.controls?.find(control => control.id === link.controlId); return <p key={link.controlId}>{control ? `${control.title} (${control.status})` : `Missing control ${link.controlId}`}</p>; }) : <p>No linked controls.</p>}</details>;
        })}
        {pageCount > 1 && <div className="pager" aria-label="Threat pages"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous threats</button><span>Page {page + 1} of {pageCount}</span><button disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>Next threats</button></div>}
      </> : <p>No assets recorded for this item.</p>}
    </> : <p>No items are recorded in this assessment.</p>}
    <h3>Complete assessment evidence</h3><p className="hint">Expand the records below to inspect architecture, controls, safety, assurance and report context. Large lists show 20 records per page.</p><RecordReader value={project} name="All assessment records" />
  </section>;
}

export function TeamReviewPortal() {
  const [theme, setTheme] = useState<Theme>(() => { try { const value = localStorage.getItem("oxtara.review-theme"); return value === "dark" || value === "light" ? value : "system"; } catch { return "system"; } });
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [members, setMembers] = useState<Member[]>([]);
  const [queue, setQueue] = useState<TeamReviewRecord[]>([]);
  const [selected, setSelected] = useState<string | null>(selectedFromUrl);
  const [record, setRecord] = useState<TeamReviewRecord | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState({ title: "", reviewerId: "", approverId: "" });
  const [upload, setUpload] = useState<Snapshot | null>(null);
  const [fileName, setFileName] = useState("");
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState("");
  const fileVersion = useRef(0);
  const submissionKey = useRef({ intent: "", key: "" });
  const scope = useRef({ generation: 0, accountId: "" });
  const heading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { scope.current = { generation: scope.current.generation + 1, accountId: session?.identity.id ?? "" }; }, [selected, session?.identity.id, refresh]);
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem("oxtara.review-theme", theme); } catch { /* theme still applies */ } }, [theme]);
  useEffect(() => { const update = () => { setSelected(selectedFromUrl()); setNote(""); }; window.addEventListener("popstate", update); return () => window.removeEventListener("popstate", update); }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    void request<Session>("/api/session").then(async value => {
      if (!active) return;
      setSession(value);
      try {
        const [people, rows] = await Promise.all([request<Member[]>("/api/members"), request<TeamReviewRecord[]>("/api/reviews")]);
        if (active) { setMembers(people); setQueue(rows); setEnabled(true); }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 404) setEnabled(false);
        else throw error;
      }
    }).catch(error => {
      if (!active) return;
      if (error instanceof ApiError && error.status === 401) setSession(null);
      else setError(error instanceof Error ? error.message : "Could not load team reviews.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);
  useEffect(() => {
    let active = true;
    setRecord(null); setSnapshot(null); setError("");
    if (!selected || !session || !enabled) return;
    setLoading(true);
    void Promise.all([request<TeamReviewRecord>(`/api/reviews/${selected}`), request<string>(`/api/reviews/${selected}/snapshot`, {}, true)]).then(([value, text]) => {
      const parsed = parseReviewSnapshot(text);
      if (parsed.digest !== value.digest || parsed.projectId !== value.projectId) throw new Error("The downloaded snapshot does not match this review. Reload before deciding.");
      if (active) { setRecord(value); setSnapshot(parsed); }
    }).catch(error => {
      if (active) {
        if (error instanceof ApiError && error.status === 401) setSession(null);
        setError(error instanceof Error ? error.message : "Could not load this review.");
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selected, session, enabled, refresh]);
  // Layout effect: focus moves in the same commit that renders the review, so there is
  // no painted frame where the review is shown but focus is still elsewhere.
  useLayoutEffect(() => { if (record) reviewHeading.current?.focus(); }, [record]);
  function open(id: string | null) {
    const url = new URL(location.href); if (id) url.searchParams.set("review", id); else url.searchParams.delete("review");
    history.pushState(null, "", url); setSelected(id); setNote(""); setError("");
    if (!id) requestAnimationFrame(() => heading.current?.focus());
  }
  const post = <T,>(path: string, body?: unknown, headers: Record<string, string> = {}) => request<T>(path, { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": session!.csrfToken, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  function failed(error: unknown) {
    if (error instanceof ApiError && error.status === 401) setSession(null);
    setError(error instanceof Error ? error.message : "The request failed. Try again.");
  }
  async function selectFile(file?: File) {
    const version = ++fileVersion.current;
    setUpload(null); setFileName(""); setError("");
    if (!file) return;
    try {
      if (file.size > REVIEW_SNAPSHOT_LIMIT) throw new Error("Choose a snapshot smaller than 20 MiB.");
      const parsed = parseReviewSnapshot(await file.text());
      if (version === fileVersion.current) { setUpload(parsed); setFileName(file.name); }
    } catch { if (version === fileVersion.current) setError("This file is not a valid review snapshot. Export a new snapshot from oxTARA and choose it again."); }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (!upload || busy) return;
    const started = scope.current;
    setBusy(true); setError("");
    try {
      const intent = JSON.stringify([session!.identity.id, draft.title, draft.reviewerId, draft.approverId, upload.digest]);
      if (submissionKey.current.intent !== intent) submissionKey.current = { intent, key: crypto.randomUUID() };
      const result = await post<TeamReviewRecord>("/api/reviews", { ...draft, snapshot: upload.text }, { "Idempotency-Key": submissionKey.current.key });
      submissionKey.current = { intent: "", key: "" };
      if (scope.current.accountId === started.accountId) setQueue(rows => [result, ...rows.filter(row => row.id !== result.id)]);
      if (scope.current.generation === started.generation) { setUpload(null); setFileName(""); open(result.id); }
    }
    catch (error) { if (scope.current.generation === started.generation) failed(error); } finally { setBusy(false); }
  }
  async function decide(action: string) {
    if (!record || !snapshot || busy || !note.trim()) return;
    const started = scope.current;
    setBusy(true); setError("");
    try {
      const result = await post<TeamReviewRecord>(`/api/reviews/${record.id}/decisions`, { action, note, revision: record.revision, digest: snapshot.digest });
      if (scope.current.accountId === started.accountId) setQueue(rows => rows.map(row => row.id === result.id ? result : row));
      if (scope.current.generation === started.generation) { setRecord(result); setNote(""); }
    }
    catch (error) { if (scope.current.generation === started.generation) failed(error); } finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true);
    try { await post("/api/logout"); setSession(null); setQueue([]); setRecord(null); setSnapshot(null); setUpload(null); }
    catch (error) { failed(error); } finally { setBusy(false); }
  }
  const signInUrl = selected ? `/auth/start?review=${encodeURIComponent(selected)}` : "/auth/start";
  const ready = !loading && !busy;
  const reviewer = !!record && record.status === "submitted" && record.reviewerId === session?.identity.id && session.identity.roles.includes("reviewer");
  const approver = !!record && record.status === "reviewed" && record.approverId === session?.identity.id && session.identity.roles.includes("approver");
  const canSubmit = session?.identity.roles.includes("submitter");
  const filtered = queue.filter(row => `${row.title} ${row.name} ${statuses[row.status]}`.toLowerCase().includes(filter.toLowerCase()));
  return <>
    <a className="skip-link" href="#main">Skip to reviews</a>
    <header className="portal-header"><a className="brand" href="/" aria-label="oxTARA team reviews">ox<span>TARA</span></a><span className="portal-label">Team reviews</span><div className="header-actions"><label>Theme<select aria-label="Theme" value={theme} onChange={event => setTheme(event.target.value as Theme)}><option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option></select></label>{session && <><span>@{session.identity.login} <small>GitHub ID {session.identity.id}</small></span><button disabled={busy} onClick={() => void logout()}>Sign out</button></>}</div></header>
    <main id="main" className="portal-main">
      {error && <div className="error-banner" role="alert"><p>{error}</p><button disabled={busy} onClick={() => setRefresh(value => value + 1)}>Reload reviews</button>{session !== null && <a href={signInUrl}>Sign in again</a>}</div>}
      {loading && <p role="status">Loading team reviews…</p>}
      {session === null && <section className="welcome"><h1>Review with your team.</h1><p>Sign in with your registered GitHub account to review a shared assessment or record an approval.</p><a className="primary button" href={signInUrl}>Sign in with GitHub</a><p className="hint">Your administrator controls who can submit, review and approve. Signing in does not upload a local assessment.</p></section>}
      {session && !enabled && <section><h1>Team reviews need setup</h1><p>Sign-in is working. Ask your service administrator to configure the review signing key and build the review service.</p></section>}
      {session && enabled && !selected && <>
        <div className="page-title"><div><h1 ref={heading} tabIndex={-1}>Your review queue</h1><p>Review the submitted evidence, then record a decision for that exact assessment.</p></div><button disabled={!ready} onClick={() => setRefresh(value => value + 1)}>Refresh</button></div>
        <div className="queue-layout"><section aria-label="Your reviews"><label>Find a review<input aria-label="Find a review" placeholder="Project, title or status" value={filter} onChange={event => setFilter(event.target.value)} /></label>
          {!loading && !filtered.length && <div className="empty-state"><h2>{queue.length ? "No matching reviews" : "No reviews assigned yet"}</h2><p>{queue.length ? "Try a different project name or status." : canSubmit ? "Choose an exported snapshot to start an independent review." : "A submitter can assign a review to your GitHub account."}</p></div>}
          <ul className="review-queue">{filtered.map(row => <li key={row.id}><button className="queue-link" onClick={() => open(row.id)}><span><b>{row.title}</b><small>{row.name}</small></span><span className={`review-status ${row.status}`}>{statuses[row.status]}</span></button><p>{row.status === "submitted" ? `Reviewer: ${account(row.reviewerId, members)}` : row.status === "reviewed" ? `Approver: ${account(row.approverId, members)}` : `Submitted ${shortDate(row.createdAt)}`}</p></li>)}</ul><p className="hint">Showing up to 100 recent reviews involving your account. An older review remains available through its saved link.</p>
        </section>{canSubmit && <form className="submission-panel" onSubmit={event => void submit(event)}><h2>Start an independent review</h2><p>Export a review snapshot from oxTARA. Choose a reviewer and a different approver.</p><label>Assessment snapshot<input type="file" accept=".json" aria-label="Assessment snapshot" disabled={busy} onChange={event => void selectFile(event.target.files?.[0])} /></label>{upload && <div className="upload-preview"><b>{upload.name}</b><p>{summarizeProject(upload.project, upload.project.feasibilityMethod!).threatCount} threats · {fileName}</p><small>Selected locally. Upload happens when you submit.</small></div>}<label>Review title<input aria-label="Review title" required maxLength={200} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label><label>Reviewer<select aria-label="Reviewer" required value={draft.reviewerId} onChange={event => setDraft({ ...draft, reviewerId: event.target.value })}><option value="">Choose a reviewer</option>{members.filter(member => member.id !== session.identity.id && member.roles.includes("reviewer")).map(member => <option key={member.id} value={member.id}>{account(member.id, members)}</option>)}</select></label><label>Approver<select aria-label="Approver" required value={draft.approverId} onChange={event => setDraft({ ...draft, approverId: event.target.value })}><option value="">Choose an approver</option>{members.filter(member => member.id !== session.identity.id && member.id !== draft.reviewerId && member.roles.includes("approver")).map(member => <option key={member.id} value={member.id}>{account(member.id, members)}</option>)}</select></label><p className="hint">Submitting uploads the complete snapshot to this team service. The reviewer and approver can download it.</p><button className="primary" disabled={!ready || !upload || !draft.title.trim() || !draft.reviewerId || !draft.approverId || draft.reviewerId === draft.approverId}>{busy ? "Submitting…" : "Submit for review"}</button></form>}</div>
      </>}
      {session && enabled && selected && <><button className="back-link" onClick={() => open(null)}>Back to reviews</button>{record && snapshot && <>
        <div className="page-title"><div><h1 ref={reviewHeading} tabIndex={-1}>{record.title}</h1><p>{record.name}</p></div><span className={`review-status ${record.status}`} data-review-status={record.status}>{statuses[record.status]}</span></div>
        <ol className="review-progress" aria-label="Review stages"><li>Submitted by @{record.requester.login}</li><li>Reviewer: {account(record.reviewerId, members)}</li><li>Approver: {account(record.approverId, members)}</li></ol>
        <div className="snapshot-strip"><div><b>Snapshot SHA-256</b><code>{record.digest}</code></div><a href={`/api/reviews/${record.id}/snapshot`} download>Download full snapshot</a>{record.status === "approved" && <a href={`/api/reviews/${record.id}/receipt`} download={`approval-${record.id}.json`}>Download signed approval</a>}</div>
        <div className="detail-layout"><Assessment key={record.id} project={snapshot.project} /><aside className="decision-panel"><h2>Decision</h2>{reviewer || approver ? <><p>{reviewer ? "Inspect the snapshot and record your recommendation. The assigned approver makes the final decision." : "Check the reviewer's findings and the submitted assessment before approving this snapshot."}</p><label>Decision note<textarea aria-label="Decision note" rows={5} maxLength={4000} value={note} onChange={event => setNote(event.target.value)} disabled={busy} placeholder="Evidence checked, remaining conditions and rationale" /></label><div className="decision-actions"><button className="primary" disabled={!ready || !note.trim()} onClick={() => void decide(reviewer ? "recommend" : "approve")}>{reviewer ? "Recommend approval" : "Approve snapshot"}</button><button disabled={!ready || !note.trim()} onClick={() => void decide("requestChanges")}>Request changes</button></div></> : <p>{record.status === "approved" ? "This snapshot has an authenticated approval. Changes to the assessment require a new review." : record.status === "changesRequested" ? "Changes were requested. Update the assessment in oxTARA and submit a new snapshot." : "Waiting for the assigned colleague to record their decision."}</p>}<p className="hint">A decision records professional judgment about this snapshot. It does not establish compliance by itself.</p><h3>Decision history</h3>{record.decisions.length ? <ol className="decision-history">{record.decisions.map((decision, index) => <li key={index}><b>@{decision.actor.login}</b><span>{decision.action === "recommend" ? "Recommended approval" : decision.action === "approve" ? "Approved" : "Requested changes"}</span><p className="preserve-lines">{decision.note}</p><small>{shortDate(decision.occurredAt)}</small></li>)}</ol> : <p>No decisions recorded yet.</p>}</aside></div>
      </>}</>}
    </main>
  </>;
}
