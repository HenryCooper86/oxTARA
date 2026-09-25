# Advisory breadth — design

Date: 2026-09-25. Phase 9 of the improvement plan
(`2026-09-25-improvement-phases.md`): close the two deferred monitoring gaps — the NVD
feed and OSV pagination.

**Behaviour.** *NVD:* a new Rust transport command `fetch_nvd_advisories(cpes)` mirrors the
OSV command's posture — sequential, capped (50 CPEs, one request each, 1 s spacing, plain
per-CPE error sentences; NVD's no-key rate limit is honoured by reporting 403s honestly).
Eligibility in TS is a CPE filter over BOM components (mirroring the purl filter), and
`nvdToGenericAdvisory` maps each NVD CVE record into the **generic advisory** shape
(`{vulnerabilities:[…]}`) so the sealed import path (`importAdvisoryDocument`, source
"NVD (live)") runs unchanged: correlation, receipt, permission and audit are the file-import
code. *Correlation:* the advisory matcher gains a CPE arm — a generic advisory entry may
carry `cpes`, matched against `BomComponent.cpe` — because NVD results key on CPE, not purl.
*OSV pagination:* the Rust command follows `page_token` (up to 3 pages per purl) and returns
one merged `{"vulns":[…]}` body per purl, so the TS contract is unchanged. *UI:* the
Operations Imports tab gains a **Live fetch — NVD** card mirroring the OSV card (components
with a CPE, honest empty state, fetch+seal through the same button flow).

**Honesty constraints.** NVD is queried without an API key: rate-limit refusals surface as
per-CPE errors, never as silently empty results; the card copy says so. One results page
per CPE (50 records) is fetched — the copy says "first 50 per component". Severity derives
from CVSS v3.1/v3.0/v2 when present, else "unknown" — never invented. Presets seeded from
platform packs carry no CPE and are honestly ineligible until the analyst pins one.

**Non-goals.** No NVD API-key setting or CPE search by name; no other NVD endpoints (CPE
dictionary, changes); no changes to monitor scheduling (monitors keep targeting purls);
OSV pagination capped at 3 pages per purl rather than unbounded crawling.

**Validation.** Rust unit test for the page-merge helper; TS tests for CPE eligibility,
NVD→generic mapping (CVE id, English description, CVSS severity fallbacks, CPE correlation
field, failed-CPE reporting) and the matcher's new CPE arm. Gates as usual; browser run:
the NVD card renders with the honest empty state on the reference analysis (no CPEs) and
the OSV card still seals.
