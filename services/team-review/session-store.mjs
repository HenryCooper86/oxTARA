import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

const hash = value => createHash("sha256").update(value).digest("hex");

export class SessionStore {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS oauth_attempts (state_hash TEXT PRIMARY KEY, binding_hash TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, github_id TEXT NOT NULL, login TEXT NOT NULL, csrf TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS oauth_expiry ON oauth_attempts(expires);
      CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);`);
  }
  prune(now) {
    this.db.prepare("DELETE FROM oauth_attempts WHERE expires <= ?").run(now);
    this.db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now);
  }
  addAttempt(state, binding, verifier, expires, now) {
    this.prune(now);
    if (this.db.prepare("SELECT count(*) AS n FROM oauth_attempts").get().n >= 1024) throw new Error("Login capacity exceeded");
    this.db.prepare("INSERT INTO oauth_attempts VALUES (?, ?, ?, ?)").run(hash(state), hash(binding), verifier, expires);
  }
  consumeAttempt(state, binding, now) {
    this.prune(now);
    // DELETE RETURNING makes consumption atomic, including between processes.
    return this.db.prepare("DELETE FROM oauth_attempts WHERE state_hash = ? AND binding_hash = ? RETURNING verifier").get(hash(state), hash(binding));
  }
  addSession(token, identity, csrf, expires, now) {
    this.prune(now);
    if (this.db.prepare("SELECT count(*) AS n FROM sessions").get().n >= 10000) throw new Error("Session capacity exceeded");
    this.db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?)").run(hash(token), identity.id, identity.login, csrf, expires);
  }
  session(token, now) {
    this.prune(now);
    return this.db.prepare("SELECT github_id AS githubId, login, csrf, expires FROM sessions WHERE token_hash = ?").get(hash(token));
  }
  removeSession(token) { this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(token)); }
  close() { this.db.close(); }
}
