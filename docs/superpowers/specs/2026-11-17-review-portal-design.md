# Team review portal

Continue the existing oxTARA visual language: canvas #0f0f0f, raised surface
#141414, primary text #e8e6e1, secondary text #aaa59e, interactive accent #c8b560.
Use the existing light-theme overrides rather than a second palette. Reuse bundled
Tara Sans for interface text and Tara Mono only for snapshot identifiers. Labels
and explanations remain left-aligned; controls use established focus tokens.

The portal is a work queue, not a marketing page. A narrow header contains the
product name, signed-in account, theme selector and sign out. The main area lists
reviews involving that account, with state, project and next responsible person.
A clearly labeled new-review form accepts a local exported snapshot, title,
reviewer and approver. File selection alone never uploads it; a separate submit
button explains the transfer.

Opening a review shows a three-stage progress strip, immutable project name and
snapshot digest, assigned accounts, decision history, and the read-only submitted
assessment. Item/asset selection and bounded threat pages keep large assessments
usable. Full snapshot download preserves access to all data. The decision form
appears only for the assigned actor at the current stage, and is enabled only
after the snapshot has loaded and matched the server record. A required note
records rationale; approval and requested changes are terminal for that snapshot.

Session expiration, disabled service, empty queues, cancelled uploads, invalid
files, failed requests and stale decisions have explicit recovery instructions.
Requests use the existing authenticated API and server CSRF token. Untrusted
project text is rendered as text, never HTML. All browser assets are served by
an exact allowlist under a restrictive same-origin CSP.

Verify with isolated browser workflows against the real HTTP/SQLite service,
synthetic sessions, both themes, axe scans, keyboard/focus checks, upload/decision
failures and receipt download. This is not live GitHub or native desktop evidence.
