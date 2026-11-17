async function jsonResponse(response) {
  if (!response.ok) throw new Error("GitHub request failed");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("GitHub response missing");
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) throw new Error("GitHub response too large");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { await reader.cancel(); }
}

export async function githubIdentity({ config, code, verifier, fetchImpl = fetch }) {
  const token = await jsonResponse(await fetchImpl("https://github.com/login/oauth/access_token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, code, redirect_uri: `${config.origin}/auth/callback`, code_verifier: verifier }),
  }));
  if (token.error || token.token_type !== "bearer" || typeof token.access_token !== "string" || token.access_token.length > 4096 || !/^[A-Za-z0-9._~+/-]+=*$/.test(token.access_token)) throw new Error("GitHub token response invalid");
  const user = await jsonResponse(await fetchImpl("https://api.github.com/user", {
    redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token.access_token}`, "User-Agent": "oxTARA-team-review", "X-GitHub-Api-Version": "2022-11-28" },
  }));
  if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.login !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(user.login)) throw new Error("GitHub identity response invalid");
  // Never persist or return the upstream access token.
  return { id: String(user.id), login: user.login };
}
