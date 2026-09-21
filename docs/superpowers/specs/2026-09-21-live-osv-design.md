# Live OSV advisories + automatic monitor runs — design

Date: 2026-09-21. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Fourth increment of the operations
track: Continuous Operations already *records* imports, monitors and syncs — this increment
makes two of them **live**, so the view becomes a dashboard the engineer opens every morning
rather than a ledger they must feed by hand.

## 1. Goal

1. **Fetch advisories from OSV.dev**: one button in Continuous Operations queries
   `api.osv.dev` for every BOM component that carries a package URL, and feeds the results
   through the **existing sealed advisory-import path** — one receipt, hash-chained,
   correlated to components by purl exactly as a file import is. No API key, no new account.
2. **Run due monitors automatically**: while oxTARA is open, active monitors whose cadence
   (daily/weekly) has elapsed since their last sealed run execute on their own — through the
   same permission-gated, sealed `runAssuranceMonitor` path — with a toast per run so nothing
   happens invisibly. A Settings toggle (default on) turns this off.

Success: an engineer opens the app in the morning; due monitors have run and their findings
are on screen; clicking "Fetch advisories from OSV" pulls the day's CVEs against the BOM and
seals them; both land in the same immutable audit chain as manual actions, and the browser
(dev) degrades with an honest message instead of a silent failure.

## 2. Scope

1. **Rust: `fetch_osv_advisories` command.** Async (the `test_provider` pattern), reqwest
   with rustls, 15 s per-request timeout. Input: deduplicated purls, **capped at 100** —
   more is refused with a plain sentence naming the count, because a 10,000-component
   monorepo SBOM is not a browser-side daily fetch. Sequential requests, one result per
   purl: `{ purl, ok, body?, error? }` — raw JSON body, no interpretation in Rust (transport
   only, like `ai_stream_chat`). POST `https://api.osv.dev/v1/query` with `{"package":{"purl":…}}`;
   a non-2xx or a body without a `vulns` array is a per-purl error, never a whole-batch
   failure. A pure `sanitize_purls` helper (dedupe, trim, cap, shape-check) is unit-tested.
2. **`src/lib/osv-fetch.ts` (pure core + thin invoke).** `osvEligibleComponents(state)` —
   components with a purl, deduplicated; `mergeOsvResponses(results, {skip, fail})` —
   combines per-purl bodies into **one** OSV document `{"vulns":[…]}` (the existing parser
   accepts exactly that shape) plus `{fetchedPurls, advisories, failedPurls}` numbers for the
   toast; `fetchOsvAdvisories(components)` — the Tauri invoke wrapper (browser → throws
   "requires the desktop app"). Importing is **not** this module's job: the view calls the
   existing `importAdvisoryDocument` with `sourceName: "OSV.dev (live)"`, so correlation,
   sealing, permission and audit are the code that already runs for file imports.
3. **`src/lib/monitor-scheduler.ts` (pure).** `dueAssuranceMonitors(state, nowIso)` — active
   monitors with cadence `daily`/`weekly` whose latest sealed run's `completedAt` (else
   `createdAt`) is older than the cadence; `manual`-cadence and paused monitors are never due.
   `CADENCE_MS` constant; no timers here.
4. **Wiring (store.tsx AppProvider).** One interval (15 min) plus a delayed check after each
   project open (~5 s): if `settings.monitorScheduling !== false` and due monitors exist and
   the acting member `governanceMemberCan(…, "runMonitoring")`, run each through
   `commitContinuousAssurance(runAssuranceMonitor(…))` and toast `“{name}” monitor ran — {summary}`.
   Permission missing → skip silently (the manual path still works and explains why).
   The effect is inert under `renderToStaticMarkup` (effects never run there), so component
   tests are unaffected.
5. **UI.** Continuous Operations: in the advisories card, **Fetch advisories from OSV**
   (enabled when ≥1 eligible component and running under Tauri; a hint line states both
   preconditions). Settings: toggle **"Run due assurance monitors automatically"** bound to
   `settings.monitorScheduling` (absent = on; written only when off, then deleted on re-enable
   — the same write-only-when-different discipline as the risk model).

## 3. Non-goals (deliberate)

- No NVD (needs a key; separate increment if ever), no other ecosystems, no changelog
  pagination beyond OSV's first page per purl, no background execution when oxTARA is closed
  (monitors are JS over project state; a closed app has no state — the cadence model already
  catches up on open).
- No new monitor kinds, no changes to sealed shapes, no new permissions, no unsealed writes:
  both features land in the existing immutable audit, or they don't land.
- No CSP change: network stays in Rust, as with AI streaming.

## 4. Validation

Rust: `sanitize_purls` unit tests (dedupe/cap/reject). Vitest: scheduler due/not-due matrix
(never-run, just-ran, boundary crossing, manual/paused), OSV eligibility + merge (including
failed purls and empty `vulns`), settings default. Full gates; browser-run evidence under
`artifacts/live-osv-2026-09-21/` (scheduler via the dev browser with a due monitor; the OSV
fetch is exercised in the desktop shell only if available in-session — otherwise documented
as desktop-only with the Rust unit + merge tests as cover).
