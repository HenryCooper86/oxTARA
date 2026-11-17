# Team sign-in service

This service provides GitHub authentication and server-owned sessions, with an optional authenticated review API and signed approval receipts. The review portal and desktop integration are **not available yet**. Local governance names are not authenticated identities. No live GitHub deployment has been verified.

## Run

Use Node 22.13 or later (the repository tests use Node 22). This service has no third-party runtime dependencies. The built-in SQLite API is experimental in Node 22. Run `npm run test:team-auth` for isolated real-HTTP/SQLite tests; the upstream GitHub transport is replaced only through test code, never an environment switch.

For the review API, run `npm run build:team-review` before starting/deploying. This builds the same snapshot validator used by the application into `services/team-review/generated/snapshot.mjs`; ship that directory with the service. Run `npm run test:team-reviews` for authorization, signed-history, persistence and real-HTTP review tests.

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
| `REVIEW_SIGNING_KEY_FILE` | Optional private Ed25519 PEM file. Providing it enables the authenticated review API; omitting it leaves sign-in only |

Usernames are display labels. Resolve account IDs through the GitHub user API and verify ownership before adding them. Policy is loaded on startup; restart after changing it. Every request checks the loaded policy, so removed accounts lose access after that restart, even with an existing session. There is no client-accessible role editor or public enrollment.

The process binds only `127.0.0.1`; expose it through your TLS reverse proxy. Preserve the configured Host header. Do not trust or rewrite public origin decisions using forwarded headers. Apply per-client rate limits at the proxy: the service's additional 30 login starts/minute cap uses the direct socket address, so requests behind one proxy share that fallback limit. Do not log cookies, authorization headers, OAuth callback query strings or bodies. Configure proxy body/time limits and monitor 429/503 responses.

Use one service instance and a local persistent volume, not an ephemeral or network filesystem. The process creates files with a private umask; ensure existing database files and the parent directory are also restricted to its OS account. SQLite uses WAL and full synchronous commits. Back up the database using SQLite-aware backup or while the service is stopped, including pending WAL data. OAuth attempts and sessions contain short-lived credentials and must be protected in backups. When the review API is enabled, the database also stores complete assessment snapshots and decision notes; apply the team's retention and access policy. There is no automatic deletion.

## Security behavior

- Authorization code flow uses random, browser-bound state plus S256 PKCE. Attempts expire after ten minutes and are consumed atomically before contacting GitHub.
- No repository/email scope is requested. The adapter fetches `/user` after every code exchange, validates the stable ID, and discards the GitHub token.
- Sessions expire after eight hours without extension. Opaque cookie values are stored only as SHA-256 hashes. Cookies are HttpOnly, SameSite=Lax and Secure with `__Host-` names on HTTPS. Reauthentication replaces the prior browser session; logout deletes it.
- POST logout requires exact configured Origin and a session CSRF token. Both JSON API and normal HTML-form logout are available. No CORS permission is emitted.
- Responses are non-cacheable, framed content is forbidden, and provider failures never include provider tokens or raw error details. Fixed provider URLs reject redirects and enforce timeout/response-size bounds.
- Expired records are pruned during store access; pending attempts and sessions are capped. The service fails closed when storage or provider calls fail.

Test evidence covers accepted/denied identities, state/cookie mismatch, expiry, replay/concurrent callbacks, PKCE binding, session rotation, CSRF/logout, cookie ambiguity, host validation, rate limits, sanitized upstream errors and SQLite restart/expiry. It does not prove production TLS/proxy configuration, real GitHub registration, account recovery, multi-account approval or desktop behavior. Those remain acceptance tasks in the [implementation plan](../../docs/superpowers/plans/2026-11-17-github-team-approvals.md).

## Authenticated review API

Every endpoint below requires a session. POST requests additionally require the exact configured Origin, the `X-CSRF-Token` returned by `/api/session`, and JSON content. Unknown actor/role fields in request bodies are rejected; the session supplies the identity.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/members` | Configured numeric account IDs and roles for assignment |
| `GET /api/signing-key` | Public SPKI PEM and issuer; verify this key through an independent administrator channel before trusting receipts |
| `GET /api/reviews` | Most recent 100 reviews in which the signed-in account participates |
| `POST /api/reviews` | Submit `{title, snapshot, reviewerId, approverId}`; `snapshot` is the exported JSON string |
| `GET /api/reviews/:id` | Participant-only signed record content and current revision |
| `GET /api/reviews/:id/snapshot` | Participant-only immutable snapshot download |
| `POST /api/reviews/:id/decisions` | `{revision, digest, action, note}`; action is `recommend`, `approve` or `requestChanges` |
| `GET /api/reviews/:id/receipt` | Ed25519-signed envelope for an approved review |

The submitter, assigned reviewer and assigned approver must be three different configured accounts. A reviewer recommends a submitted snapshot; only then can its assigned approver approve it. Either actor may request changes at their own stage, closing the review. An approved or changes-requested review is terminal; further work needs a new submission. Roles are rechecked at each decision. Listing is bounded, but participants can retrieve older reviews by ID.

Snapshot format is `{kind:"oxtara-team-review",version:1,project:...}`. The project must pass the application's import validator and state its feasibility method. Local governance, the top-level save timestamp and stored approval receipts are excluded. All other snapshot content is retained, sorted deterministically and hashed with SHA-256. Maximum snapshot size is 20 MiB, nesting depth 80, project ID 200 characters and project name 500 characters. Requests are capped at 21 MiB including their wrapper. The current service caps total reviews at 10,000 and fails closed at that limit.

Every persisted revision is signed, links to the previous signed revision and commits in a SQLite transaction. Reads verify signatures and sequence; decisions also verify the stored snapshot digest. Stale revision/digest requests and duplicate decisions are rejected. A failed write leaves the prior state intact. Receipts contain the exact signed UTF-8 `payload`, a base64url `signature`, algorithm `Ed25519` and envelope version `1`. The payload identifies the issuer, snapshot, three accounts, decisions and times. Approval records a human decision about that snapshot; it does not establish compliance or completeness by itself.

Keep the private signing key outside the repository, under the service OS account's exclusive access. Preserve it across restarts; silently replacing it makes existing records fail verification. Key rotation/migration is not implemented. Back up the key separately and distribute its public counterpart through a trusted channel. A receipt cannot establish trust in a key bundled with that same receipt. Signed records detect altered data and missing intermediate events, but do not prevent an administrator from rolling back the entire database to an older valid backup or acting with a stolen signing key. External archival/checkpointing and key custody are deployment responsibilities.

Additional local evidence covers three-account transitions, unauthorized access, rejected client actor fields, CSRF/content/body-size checks, stale state, snapshot/signature/history tampering, wrong keys, write-failure rollback and approved-receipt persistence across restart. Independent review found a deployment dependency leak and canonical snapshot expansion beyond the input-size cap. Both were reproduced and fixed: the generated module is tested outside the repository without dependencies, and both input and canonical byte lengths are bounded. Numeric overflow is rejected rather than normalized to null. GitHub responses are still test doubles; production multi-account acceptance remains outstanding.
