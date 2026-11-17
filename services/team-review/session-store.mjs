import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

const hash = value => createHash("sha256").update(value).digest("hex");

export class SessionStore {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS oauth_attempts (state_hash TEXT PRIMARY KEY, binding_hash TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL, review_id TEXT);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, github_id TEXT NOT NULL, login TEXT NOT NULL, csrf TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS seen_accounts (github_id TEXT PRIMARY KEY, login TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS oauth_expiry ON oauth_attempts(expires);
      CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);`);
    if (!this.db.prepare("PRAGMA table_info(oauth_attempts)").all().some(column => column.name === "review_id")) this.db.exec("ALTER TABLE oauth_attempts ADD COLUMN review_id TEXT");
  }
  prune(now) {
    this.db.prepare("DELETE FROM oauth_attempts WHERE expires <= ?").run(now);
    this.db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now);
  }
  addAttempt(state, binding, verifier, expires, now, reviewId = null) {
    this.prune(now);
    if (this.db.prepare("SELECT count(*) AS n FROM oauth_attempts").get().n >= 1024) throw new Error("Login capacity exceeded");
    this.db.prepare("INSERT INTO oauth_attempts (state_hash, binding_hash, verifier, expires, review_id) VALUES (?, ?, ?, ?, ?)").run(hash(state), hash(binding), verifier, expires, reviewId);
  }
  consumeAttempt(state, binding, now) {
    this.prune(now);
    // DELETE RETURNING makes consumption atomic, including between processes.
    return this.db.prepare("DELETE FROM oauth_attempts WHERE state_hash = ? AND binding_hash = ? RETURNING verifier, review_id AS reviewId").get(hash(state), hash(binding));
  }
  addSession(token, identity, csrf, expires, now) {
    this.prune(now);
    if (this.db.prepare("SELECT count(*) AS n FROM sessions").get().n >= 10000) throw new Error("Session capacity exceeded");
    this.db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?)").run(hash(token), identity.id, identity.login, csrf, expires);
    this.db.prepare("INSERT INTO seen_accounts VALUES (?, ?) ON CONFLICT(github_id) DO UPDATE SET login = excluded.login").run(identity.id, identity.login);
  }
  session(token, now) {
    this.prune(now);
    return this.db.prepare("SELECT github_id AS githubId, login, csrf, expires FROM sessions WHERE token_hash = ?").get(hash(token));
  }
  removeSession(token) { this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(token)); }
  knownLogin(id) { return this.db.prepare("SELECT login FROM seen_accounts WHERE github_id = ?").get(id)?.login; }
  close() { this.db.close(); }
}
