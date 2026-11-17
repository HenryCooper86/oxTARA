# Desktop signed approvals — local validation

## Implemented

Settings stores a per-device review-service origin and Ed25519 public verification key. Governance exports the canonical assessment snapshot, opens the configured portal in the system browser, and imports a signed receipt. Upload remains an explicit portal action.

Receipt verification uses WebCrypto over the exact signed UTF-8 payload. It checks the independently configured key and issuer, completed two-decision sequence, three distinct stable GitHub IDs, and the current project ID and snapshot digest. Receipt structure is bounded to 64 KiB; at most 100 receipts can be stored per project. Native and browser pickers enforce the byte limit before returning content. Missing crypto support fails closed.

Receipts remain attached across analytical edits and undo/redo. Their signatures are rechecked on display and trust changes; a persisted `verified` flag is never trusted. Changed assessments visibly retain only an earlier-snapshot approval. The digest is computed once per project version for the collection. Local role selection does not create an authenticated approval.

## Evidence on 2026-11-17

- Frontend unit suite: 153 files, 2,601 tests passing. New checks cover exact signatures, wrong key/issuer, incomplete and non-independent decisions, bounded envelopes, invalid trust origins, stale snapshots, project/trust/Trash races, persistence scheduling, deduplication and undo protection.
- `npm run test:team-approval`: isolated headless Chrome with real application provider, Settings/Governance and browser persistence; generated Ed25519 keys and synthetic account identities. Checks invalid/saved trust, exported snapshot contents, picker cancellation, tampered/oversized receipts, import/deduplication, changed assessment, undo, key replacement, reopen, delayed file selection, stale settings validation, and 100 receipts on a 1,000-threat assessment.
- Four WCAG A/AA screen/theme scans report zero violations. The initial run left three incomplete contrast checks. Follow-up scrolling resolves the two public-key fields with measured passes; the light safety-count contrast defect was reproduced and fixed from 4.22:1 to 5.06:1. Both theme counts now have recorded measurements. See [accessibility follow-up](accessibility-validation.md). This is not a claim of full accessibility conformance.
- Review reproduced per-receipt full-project hashing: the collection took 10,809 ms before the fix and 173 ms afterward on this machine. The browser test measures server monotonic wall time, avoiding Chrome virtual-time distortion, and gates at 2,500 ms. This is a regression threshold, not a native or low-spec performance guarantee.
- Review also found a delayed Settings key validation could restore forgotten trust after navigation. The browser test failed with that behavior and passed after operation invalidation and current-trust checks. Fixes have not received a separate independent re-review.
- Rust file-reader tests pass exact byte limits, over-limit rejection, UTF-8 errors and normal round-trip. These execute helpers, not the desktop WebView or OS picker.
- Shared-service authorization, signature, persistence and bundle tests: 11 passing after the validator dependency change. Build, lint and style checks are recorded alongside the increment.

Browser evidence is generated under ignored `artifacts/team-approval/`; CI uploads the JSON. Optional `node scripts/test-team-approval-dom.mjs --screenshots` also creates light/dark previews. Both Governance previews were visually inspected at 1366 × 1200; the new controls and receipt card fit the existing theme and layout.

## Outstanding acceptance

No production review service or real GitHub OAuth registration has been verified. Hosting, a registered OAuth app, stable allowlisted account IDs and three real test accounts are still needed for live submit/review/approve acceptance. Do not infer live authentication evidence from generated test identities.

Native macOS/Windows WebCrypto, actual OS dialogs, packaged-app behavior, full keyboard/screen-reader/zoom and low-spec hardware acceptance remain outstanding. Installed local application access was previously denied; these checks did not launch it. GitHub Actions run 44046662173 still reported failed payments or a spending limit before jobs could start. The owner is restoring availability.

Key rotation, external anti-rollback checkpoints and service retention/deletion are not implemented. Receipts prove a decision signed by the configured service key about a snapshot; they do not establish compliance, independently attest GitHub's identity provider, or protect against a compromised signing key.
