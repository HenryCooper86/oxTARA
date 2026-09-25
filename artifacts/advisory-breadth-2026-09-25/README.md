# Advisory breadth (NVD + OSV pagination) — delivery evidence (2026-09-25)

Phase 9 of the improvement plan (`docs/superpowers/plans/2026-09-25-improvement-phases.md`).

## Browser verification (reference TARA, dev server localhost:1420)

Operations → Imports renders the new **Live fetch — NVD** card beside the OSV card
(`nvd-card.png`): the honest empty state ("No BOM component carries a CPE yet — pin a CPE on
a component in Product assurance to query the NVD CVE feed") and, once CPEs exist, the count
with its caps named ("first 50 records each · no API key, rate limits apply"). The OSV card
is unchanged and still reads "2 BOM components with a package URL".

## What is unit-pinned instead of network-driven

The live round-trips need the desktop shell (the dev browser has no proxy), so the substance
is pinned at the mapping and sealing level:

- **NVD → generic advisory**: a real NVD-shaped CVE body maps to the generic
  `{vulnerabilities:[…]}` shape — English description preferred, CVSS v3.1/v3.0/v2 score and
  severity with honest fallback to "unknown", the queried CPE carried as the correlation key,
  failed CPEs reported; the mapped document flows through the sealed import path
  (`importAdvisoryDocument`, source "NVD (live)") and correlates to the component by CPE —
  the matcher's new CPE arm, tested end-to-end through the audited chain (the fixture itself
  was caught hand-injecting a component without an audit entry, exactly as the chain should).
- **OSV pagination**: the Rust command follows `page_token` (≤3 pages/purl) and returns one
  merged `{"vulns":[…]}` body per purl; the TS contract is unchanged. Rust unit tests pin the
  page-merge helper, CPE sanitization (dedupe, 2.2/2.3 prefix check, 50-CPE cap) and the
  query-string encoding.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **121 files / 2,164 tests passed**
(4 new) · `npm run build` · `cargo test` (19 passed, 3 new).
