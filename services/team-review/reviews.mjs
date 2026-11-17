import { createHash, createPrivateKey, createPublicKey, randomUUID, sign, verify } from "node:crypto";
import { parseReviewSnapshot } from "./generated/snapshot.mjs";

const digest = text => createHash("sha256").update(text).digest("hex");
export class ReviewError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const requireValue = (condition, status, message) => { if (!condition) throw new ReviewError(status, message); };
const knownFields = (input, fields) => input && typeof input === "object" && !Array.isArray(input) && Object.keys(input).every(key => fields.includes(key));

export class ReviewStore {
  constructor({ db, members, privateKey, origin, now = () => new Date().toISOString() }) {
    this.db = db; this.members = members; this.origin = origin; this.now = now;
    this.privateKey = privateKey?.type === "private" ? privateKey : createPrivateKey(privateKey);
    if (this.privateKey.asymmetricKeyType !== "ed25519") throw new Error("Team review signing key must use Ed25519");
    this.publicKey = createPublicKey(this.privateKey);
    db.exec(`CREATE TABLE IF NOT EXISTS team_reviews (id TEXT PRIMARY KEY, requester TEXT NOT NULL, reviewer TEXT NOT NULL, approver TEXT NOT NULL, snapshot TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS team_review_events (review_id TEXT NOT NULL REFERENCES team_reviews(id), revision INTEGER NOT NULL, envelope TEXT NOT NULL, PRIMARY KEY (review_id, revision));
      CREATE TABLE IF NOT EXISTS team_review_submissions (requester TEXT NOT NULL, request_key TEXT NOT NULL, review_id TEXT NOT NULL REFERENCES team_reviews(id), PRIMARY KEY (requester, request_key));
      CREATE INDEX IF NOT EXISTS review_requester ON team_reviews(requester);
      CREATE INDEX IF NOT EXISTS review_reviewer ON team_reviews(reviewer);
      CREATE INDEX IF NOT EXISTS review_approver ON team_reviews(approver);`);
  }
  hasRole(id, role) { return this.members.get(id)?.includes(role) === true; }
  envelope(record) {
    const payload = JSON.stringify(record);
    return { version: 1, algorithm: "Ed25519", payload, signature: sign(null, Buffer.from(payload), this.privateKey).toString("base64url") };
  }
  transaction(action) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = action(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  read(id) {
    const rows = this.db.prepare("SELECT revision, envelope FROM team_review_events WHERE review_id = ? ORDER BY revision").all(id);
    requireValue(rows.length > 0, 404, "Review not found");
    let previous = "", record, envelope;
    try {
      rows.forEach((row, index) => {
        envelope = JSON.parse(row.envelope);
        if (row.revision !== index || envelope.version !== 1 || envelope.algorithm !== "Ed25519" || typeof envelope.payload !== "string" || typeof envelope.signature !== "string" || !verify(null, Buffer.from(envelope.payload), this.publicKey, Buffer.from(envelope.signature, "base64url"))) throw new Error("Signature mismatch");
        record = JSON.parse(envelope.payload);
        if (record.id !== id || record.issuer !== this.origin || record.revision !== index || record.previous !== previous) throw new Error("Chain mismatch");
        previous = digest(row.envelope);
      });
    } catch { throw new ReviewError(409, "Review history integrity verification failed"); }
    return { record, envelope, previous };
  }
  authorize(actor, record) {
    requireValue(this.members.has(actor.id) && [record.requester.id, record.reviewerId, record.approverId].includes(actor.id), 404, "Review not found");
  }
  get(actor, id) { const { record } = this.read(id); this.authorize(actor, record); return record; }
  list(actor) {
    requireValue(this.members.has(actor.id), 403, "Account has no team review permission");
    return this.db.prepare("SELECT id FROM team_reviews WHERE requester = ? OR reviewer = ? OR approver = ? ORDER BY rowid DESC LIMIT 100").all(actor.id, actor.id, actor.id).map(({ id }) => this.get(actor, id));
  }
  snapshot(actor, id) {
    const record = this.get(actor, id);
    const row = this.db.prepare("SELECT snapshot FROM team_reviews WHERE id = ?").get(id);
    requireValue(row && digest(row.snapshot) === record.digest, 409, "Review snapshot integrity verification failed");
    return { text: row.snapshot, digest: record.digest };
  }
  create(actor, input, requestKey) {
    requireValue(this.hasRole(actor.id, "submitter"), 403, "Account has no submission permission");
    requireValue(knownFields(input, ["title", "snapshot", "reviewerId", "approverId"]), 400, "Unknown submission fields");
    requireValue(typeof input.title === "string" && input.title.trim().length > 0 && input.title.length <= 200, 400, "Review title is required (up to 200 characters)");
    requireValue(new Set([actor.id, input.reviewerId, input.approverId]).size === 3, 400, "Requester, reviewer and approver must be distinct accounts");
    requireValue(this.hasRole(input.reviewerId, "reviewer") && this.hasRole(input.approverId, "approver"), 400, "Assign configured reviewer and approver accounts");
    let snapshot;
    try { snapshot = parseReviewSnapshot(input.snapshot); } catch (error) { throw new ReviewError(400, `Invalid review snapshot: ${error.message}`); }
    requireValue(snapshot.projectId.length <= 200 && snapshot.name.length <= 500, 400, "Project ID or name is too long for team review");
    requireValue(requestKey === undefined || (typeof requestKey === "string" && /^[a-f0-9-]{36}$/.test(requestKey)), 400, "Invalid submission key");
    return this.transaction(() => {
      if (requestKey) {
        const prior = this.db.prepare("SELECT review_id FROM team_review_submissions WHERE requester = ? AND request_key = ?").get(actor.id, requestKey);
        if (prior) {
          const record = this.get(actor, prior.review_id);
          requireValue(record.title === input.title.trim() && record.digest === snapshot.digest && record.reviewerId === input.reviewerId && record.approverId === input.approverId, 409, "Submission key was already used for different content");
          return record;
        }
      }
      requireValue(this.db.prepare("SELECT count(*) AS n FROM team_reviews").get().n < 10000, 503, "Review capacity reached; contact the service administrator");
      const record = { kind: "oxtara-team-decision", version: 1, issuer: this.origin, id: randomUUID(), title: input.title.trim(), projectId: snapshot.projectId, name: snapshot.name, digest: snapshot.digest, requester: { id: actor.id, login: actor.login }, reviewerId: input.reviewerId, approverId: input.approverId, createdAt: this.now(), revision: 0, status: "submitted", decisions: [], previous: "" };
      this.db.prepare("INSERT INTO team_reviews VALUES (?, ?, ?, ?, ?)").run(record.id, actor.id, input.reviewerId, input.approverId, snapshot.text);
      this.db.prepare("INSERT INTO team_review_events VALUES (?, ?, ?)").run(record.id, 0, JSON.stringify(this.envelope(record)));
      if (requestKey) this.db.prepare("INSERT INTO team_review_submissions VALUES (?, ?, ?)").run(actor.id, requestKey, record.id);
      return record;
    });
  }
  decide(actor, id, input) {
    requireValue(knownFields(input, ["revision", "digest", "action", "note"]), 400, "Unknown decision fields; identity comes from the session");
    requireValue(typeof input.note === "string" && input.note.trim().length > 0 && input.note.length <= 4000, 400, "Decision note is required (up to 4000 characters)");
    return this.transaction(() => {
      const { record, previous } = this.read(id);
      requireValue(this.members.has(actor.id), 403, "Account has no decision permission");
      this.authorize(actor, record);
      requireValue(Number.isSafeInteger(input.revision) && input.revision === record.revision && input.digest === record.digest, 409, "Review changed or snapshot digest does not match; reload it");
      requireValue(["submitted", "reviewed"].includes(record.status), 409, "This review is closed; submit a new snapshot");
      const reviewer = actor.id === record.reviewerId && this.hasRole(actor.id, "reviewer");
      const approver = actor.id === record.approverId && this.hasRole(actor.id, "approver");
      let status;
      if (input.action === "recommend") { requireValue(reviewer && record.status === "submitted", 403, "Only the assigned reviewer may recommend this submission"); status = "reviewed"; }
      else if (input.action === "approve") { requireValue(approver && record.status === "reviewed", 403, "Only the assigned approver may approve after independent review"); status = "approved"; }
      else if (input.action === "requestChanges") { requireValue((reviewer && record.status === "submitted") || (approver && record.status === "reviewed"), 403, "Only the assigned reviewer or approver may request changes at this stage"); status = "changesRequested"; }
      else throw new ReviewError(400, "Unsupported review action");
      // Refuse decisions if the submitted bytes have been lost or modified.
      this.snapshot(actor, id);
      const next = { ...record, revision: record.revision + 1, status, previous, decisions: [...record.decisions, { actor: { id: actor.id, login: actor.login }, action: input.action, note: input.note.trim(), occurredAt: this.now() }] };
      this.db.prepare("INSERT INTO team_review_events VALUES (?, ?, ?)").run(id, next.revision, JSON.stringify(this.envelope(next)));
      return next;
    });
  }
  receipt(actor, id) {
    const { record, envelope } = this.read(id);
    this.authorize(actor, record);
    requireValue(record.status === "approved", 409, "Only approved reviews have approval receipts");
    this.snapshot(actor, id);
    return envelope;
  }
}
