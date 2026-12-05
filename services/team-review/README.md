# Team review service

This service provides GitHub authentication, a browser review portal, server-owned sessions and signed approval receipts. The desktop Governance view exports snapshots and imports verified approval receipts. Local governance names are not authenticated identities. No live GitHub deployment has been verified.

## Run

Use Node 22.13 or later (the repository tests use Node 22). The server uses Node built-ins; browser dependencies are bundled during the build. The built-in SQLite API is experimental in Node 22. Run `npm run test:team-auth` for isolated real-HTTP/SQLite tests; the upstream GitHub transport is replaced only through test code, never an environment switch.

Run `npm run build:team-review` before **every** startup/deployment, including sign-in-only mode. This builds the shared snapshot validator and the portal into `services/team-review/generated/`; ship that entire directory with the service modules. It includes bundled fonts and their license. No repository `node_modules` is needed on the runtime server. Run `npm run test:team-reviews` for authorization, signed-history, persistence, asset isolation and real-HTTP review tests. Run `npm run test:team-portal` for the real browser workflow and screenshots.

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
| `REVIEW_PREVIOUS_PUBLIC_KEYS_FILE` | Optional PEM bundle of retired Ed25519 public keys used to verify historical review chains after key rotation |

Usernames are display labels. Resolve account IDs through the GitHub user API and verify ownership before adding them. Policy is loaded on startup; restart after changing it. Every request checks the loaded policy, so removed accounts lose access after that restart, even with an existing session. There is no client-accessible role editor or public enrollment.

The portal displays known usernames beside stable IDs. Names are populated from successful GitHub sign-ins and cached for display; accounts that have not signed in yet appear by ID. Cached names never grant permissions. Saved review links carry only a validated review ID through the browser-bound OAuth attempt; arbitrary return destinations are not accepted.

The process binds only `127.0.0.1`; expose it through your TLS reverse proxy. Preserve the configured Host header. Do not trust or rewrite public origin decisions using forwarded headers. Apply per-client rate limits at the proxy: the service's additional 30 login starts/minute cap uses the direct socket address, so requests behind one proxy share that fallback limit. Do not log cookies, authorization headers, OAuth callback query strings or bodies. Configure proxy body/time limits and monitor 429/503 responses.

Use one service instance and a local persistent volume, not an ephemeral or network filesystem. The process creates files with a private umask; ensure existing database files and the parent directory are also restricted to its OS account. SQLite uses WAL and full synchronous commits. Back up the database using SQLite-aware backup or while the service is stopped, including pending WAL data. OAuth attempts and sessions contain short-lived credentials and must be protected in backups. When the review API is enabled, the database also stores complete assessment snapshots and decision notes; apply the team's retention and access policy. There is no automatic deletion.

## Security behavior

- Authorization code flow uses random, browser-bound state plus S256 PKCE. Attempts expire after ten minutes and are consumed atomically before contacting GitHub.
- No repository/email scope is requested. The adapter fetches `/user` after every code exchange, validates the stable ID, and discards the GitHub token.
- Sessions expire after eight hours without extension. Opaque cookie values are stored only as SHA-256 hashes. Cookies are HttpOnly, SameSite=Lax and Secure with `__Host-` names on HTTPS. Reauthentication replaces the prior browser session; logout deletes it.
- POST logout requires exact configured Origin and a session CSRF token. Both JSON API and normal HTML-form logout are available. No CORS permission is emitted.
- Responses are non-cacheable, framed content is forbidden, and provider failures never include provider tokens or raw error details. Fixed provider URLs reject redirects and enforce timeout/response-size bounds.
- Expired records are pruned during store access; pending attempts and sessions are capped. The service fails closed when storage or provider calls fail.

Test evidence covers accepted/denied identities, state/cookie mismatch, expiry, replay/concurrent callbacks, PKCE binding, session rotation, CSRF/logout, cookie ambiguity, host validation, rate limits, sanitized upstream errors and SQLite restart/expiry. It does not prove production TLS/proxy configuration, real GitHub registration, account recovery, multi-account approval or native desktop runtime behavior. Those remain acceptance tasks in the [implementation plan](../../docs/superpowers/plans/2026-11-17-github-team-approvals.md).

## Authenticated review API

Every endpoint below requires a session. POST requests additionally require the exact configured Origin, the `X-CSRF-Token` returned by `/api/session`, and JSON content. Unknown actor/role fields in request bodies are rejected; the session supplies the identity.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/members` | Configured numeric account IDs and roles for assignment |
| `GET /api/signing-key` | Public SPKI PEM and issuer; verify this key through an independent administrator channel before trusting receipts |
| `GET /api/reviews` | Most recent 100 reviews in which the signed-in account participates |
| `POST /api/reviews` | Submit `{title, snapshot, reviewerId, approverId}`; `snapshot` is the exported JSON string. An optional UUID `Idempotency-Key` header makes retries return the same review; changed content under that key is rejected |
| `GET /api/reviews/:id` | Participant-only signed record content and current revision |
| `GET /api/reviews/:id/snapshot` | Participant-only immutable snapshot download |
| `POST /api/reviews/:id/decisions` | `{revision, digest, action, note}`; action is `recommend`, `approve` or `requestChanges` |
| `GET /api/reviews/:id/receipt` | Ed25519-signed envelope for an approved review |

The submitter, assigned reviewer and assigned approver must be three different configured accounts. A reviewer recommends a submitted snapshot; only then can its assigned approver approve it. Either actor may request changes at their own stage, closing the review. An approved or changes-requested review is terminal; further work needs a new submission. Roles are rechecked at each decision. Listing is bounded, but participants can retrieve older reviews by ID.

Snapshot format is `{kind:"oxtara-team-review",version:1,project:...}`. The project must pass the application's import validator and state its feasibility method. Local governance, the top-level save timestamp and stored approval receipts are excluded. All other snapshot content is retained, sorted deterministically and hashed with SHA-256. Maximum snapshot size is 20 MiB, nesting depth 80, project ID 200 characters and project name 500 characters. Requests are capped at 21 MiB including their wrapper. The current service caps total reviews at 10,000 and fails closed at that limit.

Every persisted revision is signed, links to the previous signed revision and commits in a SQLite transaction. Reads verify signatures and sequence; decisions also verify the stored snapshot digest. Stale revision/digest requests and duplicate decisions are rejected. A failed write leaves the prior state intact. Receipts contain the exact signed UTF-8 `payload`, a base64url `signature`, algorithm `Ed25519` and envelope version `1`. The payload identifies the issuer, snapshot, three accounts, decisions and times. Approval records a human decision about that snapshot; it does not establish compliance or completeness by itself.

Keep the private signing key outside the repository, under the service OS account's exclusive access. When rotating the signing key, place the retired public SPKI PEM(s) in `REVIEW_PREVIOUS_PUBLIC_KEYS_FILE` so historical review chains still verify while new decisions are signed with the active key (`GET /api/signing-key` exposes both the active key and `previousPublicKeys`). To apply a retention policy without losing immutable records, run `node services/team-review/main.mjs --prune-closed-days=180 --archive-out=/secure/archive.json` (add `--dry-run` first) — only verified terminal (`approved` / `changesRequested`) reviews older than the cutoff are archived and pruned; active reviews are never deleted, and tampered records fail closed. Back up keys separately and distribute public counterparts through a trusted channel. A receipt cannot establish trust in a key bundled with that same receipt. Signed records detect altered data and missing intermediate events, but do not prevent an administrator from rolling back the entire database to an older valid backup or acting with a stolen signing key. External archival/checkpointing and key custody remain deployment responsibilities.

Additional local evidence covers three-account transitions, unauthorized access, rejected client actor fields, CSRF/content/body-size checks, stale state, snapshot/signature/history tampering, wrong keys, write-failure rollback and approved-receipt persistence across restart. Independent review found a deployment dependency leak and canonical snapshot expansion beyond the input-size cap. Both were reproduced and fixed: the generated module is tested outside the repository without dependencies, and both input and canonical byte lengths are bounded. Numeric overflow is rejected rather than normalized to null. GitHub responses are still test doubles; production multi-account acceptance remains outstanding.

## Portal workflow and local evidence

The portal offers light, dark and system themes using the application's existing tokens and fonts. File selection is local; only **Submit for review** transfers a snapshot. Reviewers can inspect the threat hierarchy, ratings, linked controls, and every submitted record through a lazy, paged evidence reader. Only the assigned actor sees the decision action for the current stage. Decisions require a note and a downloaded snapshot matching the server's digest. Approved reviews offer a signed receipt download; requested changes require a new snapshot.

The browser harness uses the real portal components, HTTP routes and SQLite store in a disposable headless Chrome profile, with synthetic sessions issued by a test-only wrapper. It exercises malformed files, lost successful submission responses without duplicate creation, review/recommendation/approval, retained notes on failure, snapshot failure/retry, changes requested, expiry/logout, legacy missing control links, complete-record paging and delayed decisions during navigation. It stores JSON and light/dark/narrow screenshots in `artifacts/team-review/`; CI uploads them.

The local run passes 12 axe WCAG 2.0/2.1 A/AA scans across six states and both themes, with zero reported violations or incomplete nodes in those scans. Rendered previews have no horizontal overflow at 1366 and 500 CSS pixels. Review headings receive focus on entry. These checks do not establish full accessibility conformance: manual screen-reader, full keyboard, zoom and native WebView acceptance remain outstanding. Visual inspection covered both desktop themes and the narrow layout.

Independent portal review reproduced two important defects: a valid legacy snapshot could dereference missing control links, and a delayed decision could overwrite the record for another selected snapshot. The browser fixture failed before each fix and passed afterward. Rendering now accepts the validated legacy shape; async writes are scoped to the current navigation/account generation. Review also identified saved-link loss at OAuth and outdated deployment instructions; both are corrected. No further independent review of those fixes is claimed.


## Desktop connection

1. In **Settings → Team approvals**, enter the service origin and its Ed25519 public PEM key. Obtain both from the administrator and compare the displayed SHA-256 key fingerprint through an independent trusted channel. Keep private keys and OAuth secrets on the service.
2. In **Governance → Authenticated team approvals**, export the review snapshot and open the portal. Upload the file explicitly. The service requires three distinct GitHub accounts to submit, recommend and approve.
3. Download the approved receipt, then use **Import approval receipt** in Governance. The app verifies the exact signed payload bytes, configured issuer and key, ordered independent decisions, project ID and current snapshot digest before attaching it. Files are limited to 64 KiB and projects to 100 receipts.
4. Save status remains visible in the app. Reopening a project verifies receipts again; trust is device configuration and is never accepted from an imported project. Later assessment edits show the approval as an earlier or different snapshot. Ordinary undo preserves receipts and recalculates whether they match.

Local governance role selection is independent of authenticated approvals. No network upload occurs during export, import or verification. The service origin opens in the system browser for GitHub sign-in. Current receipts use Ed25519 WebCrypto; runtimes without support fail closed with an update/key-check message. Native WebView support and OS picker flows still need platform acceptance.

Run `npm run test:team-approval` for the isolated real-Chrome desktop flow; see [desktop approval validation](../../docs/product/team-approval-validation.md). The test uses generated keys and synthetic accounts, not live GitHub identities. It does not replace deployment acceptance.
