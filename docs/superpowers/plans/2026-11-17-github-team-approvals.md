# GitHub-authenticated team approvals

## Design and assumptions

Keep local/offline assessments and existing governance data. Add an optional, separately hosted review service; an authenticated decision is never created by choosing a local display name. Use GitHub.com OAuth authorization-code sign-in with state and S256 PKCE. GitHub's `/user` response supplies the stable numeric account ID. A deployment-owned allowlist maps these IDs to submitter, reviewer and approver permissions; usernames are display labels only. No repository or email access is requested.

The service owns session state, role enforcement, submitted snapshots and decisions. Browser sessions are opaque HttpOnly SameSite=Lax cookies, Secure on HTTPS, stored as hashes with an eight-hour absolute expiry. OAuth attempts are browser-bound, single-use and expire after ten minutes. GitHub credentials stay on the server; access tokens are used to fetch identity and then discarded. Removed allowlist entries lose access on subsequent requests. State-changing requests require the configured Origin and a session CSRF token. Public URL and callback are fixed by deployment configuration, never forwarded headers or request-provided redirects.

A new Node service uses built-in HTTP, crypto and SQLite (Node 22.13+; SQLite is experimental in this runtime). It runs as one instance against a persistent local database behind a TLS reverse proxy. Development HTTP is explicitly restricted to loopback. Sessions and OAuth attempts are bounded and periodically pruned; request size/time limits and a proxy-level rate limit protect the public boundary. The service fails startup on missing credentials, unsafe origins or malformed account policy. No public registration or client-controlled roles.

Shared review records bind an immutable assessment snapshot to a SHA-256 digest. The requester, reviewer and approver must be distinct configured accounts. Server transitions require the assigned role, current state and exact submitted digest; decisions and audit entries commit atomically. A decision for one snapshot does not approve later edits. Exported receipts are signed by a deployment-owned key, and the app verifies them against an independently configured public key and matching snapshot. Local hash chains remain local integrity checks, not proof of authenticated identity.

The initial portal uses the same visual vocabulary and clear sign-in, account, pending-review and decision states. No GitHub tokens enter the desktop WebView. Desktop integration exports a review snapshot and opens the configured service in the system browser, then imports/verifies the resulting receipt. Upload is explicit; no project is sent merely by enabling the service.

## Implementation sequence

1. `services/team-review/`: configuration validation, SQLite session store, GitHub OAuth adapter, HTTP sign-in/session/logout boundary. Test real HTTP against fake GitHub transport: success, unknown account, stable-ID authorization, state/cookie mismatch, replay, expiry, CSRF, removed roles, logout and upstream failure. Commit the independently useful sign-in foundation after review.
2. Shared snapshot/receipt contract plus server review store: validate snapshots using application validation, enforce distinct actors and transitions, persist atomically, sign receipts. Test unauthenticated and unauthorized access, tamper, stale state/digest, concurrent/repeated decisions, restart durability and key mismatch.
3. Portal UI and desktop Governance integration: configure service and public key, explicit export/upload, sign-in and review, verify/import receipt. Clearly label local versus authenticated decisions. Test successful and failed browser flows, themes, accessibility and snapshot mismatch.
4. Document deployment/environment setup, backup/key custody, GitHub app callback and allowed accounts. Run live GitHub sign-in plus independent reviewer/approver acceptance after the owner provides a registered OAuth app and hosting configuration. Test doubles do not constitute deployment acceptance.

## Evidence still needed

Implemented locally: sign-in/session boundary; canonical validated snapshot contract;
optional authenticated review API; assigned three-account transitions; signed revision
history and approval receipts; a themed review portal with complete evidence inspection.
The service tests include real HTTP and SQLite with fake GitHub transport; browser
workflows use synthetic sessions. Desktop trust configuration, snapshot export and signed receipt verification/import are implemented with local unit and browser evidence. Native runtime and live service acceptance remain outstanding. Review
findings about bundle portability and canonical size expansion were reproduced and fixed.

No service is currently deployed and no OAuth application credentials have been provided. Live provider and multi-account acceptance cannot be claimed from local tests. GitHub Actions run 44040459774 for 403a9db still could not start due to the account billing/spending restriction; the owner is restoring availability.

References: [GitHub authorization-code flow, state and PKCE](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps), [Node SQLite runtime documentation](https://nodejs.org/docs/latest-v22.x/api/sqlite.html).
