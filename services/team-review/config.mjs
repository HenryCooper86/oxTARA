import path from "node:path";

export function parseConfig(env) {
  const url = new URL(env.REVIEW_PUBLIC_URL ?? "");
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("REVIEW_PUBLIC_URL must be an origin without credentials, path or query");
  const secureCookies = url.protocol === "https:";
  if (!secureCookies && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && env.REVIEW_ALLOW_HTTP_LOOPBACK === "true")) throw new Error("HTTPS is required except explicitly enabled loopback development");
  if (!env.GITHUB_CLIENT_ID?.trim() || !env.GITHUB_CLIENT_SECRET?.trim()) throw new Error("GitHub OAuth client ID and secret are required");
  const policy = JSON.parse(env.REVIEW_MEMBERS ?? "{}");
  if (!policy || typeof policy !== "object" || Array.isArray(policy) || !Object.keys(policy).length) throw new Error("At least one configured GitHub account is required");
  const members = new Map();
  for (const [id, roles] of Object.entries(policy)) {
    if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id)) || !Array.isArray(roles) || !roles.length || new Set(roles).size !== roles.length || !roles.every(role => ["submitter", "reviewer", "approver"].includes(role))) throw new Error("Member policy must map numeric GitHub IDs to submitter/reviewer/approver roles");
    members.set(id, roles);
  }
  const database = env.REVIEW_DATABASE;
  if (!database || (database !== ":memory:" && !path.isAbsolute(database))) throw new Error("REVIEW_DATABASE must be an absolute persistent database path");
  return { origin: url.origin, secureCookies, clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET, members, database };
}
