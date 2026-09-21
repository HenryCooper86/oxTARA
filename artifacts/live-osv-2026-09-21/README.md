# Live OSV advisories + automatic monitor runs — delivery evidence (2026-09-21)

Increment: `docs/superpowers/specs/2026-09-21-live-osv-design.md` /
`docs/superpowers/plans/2026-09-21-live-osv.md`. Two Continuous-Operations flows became live:
an OSV.dev advisory fetch that seals through the existing import path, and automatic runs of
due cadence monitors while oxTARA is open.

## What was exercised

1. **OSV API contract (live network).** `POST https://api.osv.dev/v1/query` with
   `{"package":{"purl":"pkg:golang/golang.org/x/crypto@0.1.0"}}` returned
   `{"vulns":[…]}` — exactly the shape `mergeOsvResponses` consumes. The response is saved
   as `osv-api-contract-response.json` (107 KB, real advisories).
2. **OSV row, empty state.** Product assurance → Operations → Imports on the reference
   TARA: "No BOM component carries a package URL yet — import a CycloneDX/SPDX BOM first."
3. **BOM import through the real form**, then the row read
   "2 BOM components with a package URL" with the fetch button enabled
   (`ui-osv-row-after-bom.png`).
4. **Honest browser degradation.** Clicking **Fetch advisories from OSV** in the dev
   browser toasts: *"OSV fetch failed: Live OSV fetch requires the desktop app; import an
   OSV export file in the browser."* (`ui-osv-browser-degradation.png`). The live network
   path runs in the desktop shell via the Rust command (unit-tested for batching/caps;
   contract verified above).
5. **Automatic monitor run.** With governance configured (owner) and a daily
   vulnerability-exposure monitor created, reloading the app and opening the project ran the
   never-run monitor automatically ~5 s later — toast *""CVE exposure (daily)" monitor ran —
   check Continuous Operations"* and a **sealed run receipt** on the Monitoring tab
   ("healthy · No assurance findings detected") with no manual click
   (`ui-auto-run-monitor-receipt.png`). One semantic was corrected during QA and pinned by a
   test: a monitor that has never run is due immediately, not a full cadence after creation.
6. **Settings toggle.** Settings shows "Continuous operations — Run due assurance monitors
   automatically" (default on, saves immediately; `ui-settings-toggle.png`).

Both flows write only through the existing sealed, permission-gated paths — the OSV fetch
imports through `importAdvisoryDocument` (one receipt, source "OSV.dev (live)"), monitors run
through `runAssuranceMonitor`; both append to the hash-chained audit.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **103 files / 2,098 tests passed**
(6 new: scheduler due/not-due matrix incl. the never-run-is-due rule, OSV eligibility and
merge incl. failed purls, Rust `sanitize_purls` dedupe/cap/reject) · `npm run build` ·
`cargo check` + `cargo test` (16 Rust tests).
