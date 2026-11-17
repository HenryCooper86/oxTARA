# Team sign-in service

This increment provides GitHub authentication and server-owned sessions. Review submission, approval decisions, signed receipts and desktop integration are **not enabled yet**. Local governance names are not authenticated identities. No live GitHub deployment has been verified.

## Run

Use Node 22.13 or later (the repository tests use Node 22). This service has no third-party runtime dependencies. The built-in SQLite API is experimental in Node 22. Run `npm run test:team-auth` for isolated real-HTTP/SQLite tests; the upstream GitHub transport is replaced only through test code, never an environment switch.

Register a dedicated [GitHub OAuth application](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps), with callback `https://YOUR-REVIEW-HOST/auth/callback`. Configure these variables in the deployment's secret/environment manager, then run `npm run team-review`:

| Variable | Meaning |
| --- | --- |
| `REVIEW_PUBLIC_URL` | Exact HTTPS origin, with no path, query or credentials |
| `GITHUB_CLIENT_ID` | Registered OAuth application client ID |
| `GITHUB_CLIENT_SECRET` | Server-only OAuth client secret |
| `REVIEW_MEMBERS` | JSON mapping stable GitHub numeric account IDs to role arrays; e.g. `{"101":["submitter"],"202":["reviewer"],"303":["approver"]}` |
| `REVIEW_DATABASE` | Absolute SQLite path in a private, persistent directory |
| `REVIEW_PORT` | Optional loopback listener port; default `3040` |
| `REVIEW_ALLOW_HTTP_LOOPBACK` | `true` only for explicit local development with a loopback public URL |

Usernames are display labels. Resolve account IDs through the GitHub user API and verify ownership before adding them. Policy is loaded on startup; restart after changing it. Every request checks the loaded policy, so removed accounts lose access after that restart, even with an existing session. There is no client-accessible role editor or public enrollment.

The process binds only `127.0.0.1`; expose it through your TLS reverse proxy. Preserve the configured Host header. Do not trust or rewrite public origin decisions using forwarded headers. Apply per-client rate limits at the proxy: the service's additional 30 login starts/minute cap uses the direct socket address, so requests behind one proxy share that fallback limit. Do not log cookies, authorization headers, OAuth callback query strings or bodies. Configure proxy body/time limits and monitor 429/503 responses.

Use one service instance and a local persistent volume, not an ephemeral or network filesystem. The process creates files with a private umask; ensure existing database files and the parent directory are also restricted to its OS account. SQLite uses WAL and full synchronous commits. Back up the database using SQLite-aware backup or while the service is stopped, including pending WAL data. OAuth attempts and sessions contain short-lived credentials and must be protected in backups. There is no assessment data stored by this increment.

## Security behavior

- Authorization code flow uses random, browser-bound state plus S256 PKCE. Attempts expire after ten minutes and are consumed atomically before contacting GitHub.
- No repository/email scope is requested. The adapter fetches `/user` after every code exchange, validates the stable ID, and discards the GitHub token.
- Sessions expire after eight hours without extension. Opaque cookie values are stored only as SHA-256 hashes. Cookies are HttpOnly, SameSite=Lax and Secure with `__Host-` names on HTTPS. Reauthentication replaces the prior browser session; logout deletes it.
- POST logout requires exact configured Origin and a session CSRF token. Both JSON API and normal HTML-form logout are available. No CORS permission is emitted.
- Responses are non-cacheable, framed content is forbidden, and provider failures never include provider tokens or raw error details. Fixed provider URLs reject redirects and enforce timeout/response-size bounds.
- Expired records are pruned during store access; pending attempts and sessions are capped. The service fails closed when storage or provider calls fail.

Test evidence covers accepted/denied identities, state/cookie mismatch, expiry, replay/concurrent callbacks, PKCE binding, session rotation, CSRF/logout, cookie ambiguity, host validation, rate limits, sanitized upstream errors and SQLite restart/expiry. It does not prove production TLS/proxy configuration, real GitHub registration, account recovery, multi-account approval or desktop behavior. Those remain acceptance tasks in the [implementation plan](../../docs/superpowers/plans/2026-11-17-github-team-approvals.md).
