# AI whole-project review draft — design

Date: 2026-09-21. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Fifth increment: the reviewer-shaped
AI. Every morning the engineer asks "what needs my judgement today?" — today that answer is
scattered across the pulse, the register filters and the baseline comparison.

## 1. Goal

**Analysis → Risk register → Review draft**: one on-demand panel that walks the whole project
and drafts the day's review agenda — a deterministic, navigable findings list plus an
optional AI summary paragraph that names what to fix first and why.

Success: an engineer opens the tab, sees every open judgement item in one ordered list
(undecided treatments, potentially stale decisions since the last sealed baseline, unassessed
threats, controls claiming implementation without passing evidence, missing rating
rationales), jumps straight from any finding to its record, and can draft a one-paragraph
prioritized summary with provenance — model-backed when a provider is configured, built-in
deterministic otherwise. Nothing is inserted into the project by doing any of this.

## 2. Findings (deterministic, reusing existing computations)

| Kind | Severity | Source (already exported, single definition) |
|---|---|---|
| Undecided treatment (path above threshold without a complete decision) | high | the `treatmentDecisionRows` population |
| Potentially stale decision (recorded decision unchanged while its assessment changed since the latest sealed baseline) | high | `compareAssessmentBaseline(...).changes` with `decisionNeedsReview` |
| Unassessed threat (missing paths/damage, broken links, invalid ratings) | high | the `projectReadiness` unassessed population |
| Control evidence advisory (implemented/verified without passing evidence; latest evidence failed) | medium | `controlEvidenceAdvisories` |
| Missing rating rationale (feasibility on a path, impact on a linked damage scenario) | low | the register's rationale-gap rules |

Ordering: severity, then initial risk (most severe first), then label. Every finding carries
a `SearchHit` target so the existing navigation opens its record. Findings assert gaps, never
risk values; the same population rules as the register apply (a partially assessed threat
stays unassessed overall).

## 3. The AI layer

`draftProjectReviewNarrative` mirrors `generateReportNarrative`: an evidence pack (counts +
top findings) goes to the configured provider with the app's standing guardrails (use only
supplied evidence; never claim compliance, testing or implementation; no invented numbers),
~120–180 words, ordered by what to fix first; with no provider (or on failure) a
deterministic summary is used and the provenance line says so. Provenance is always shown
(provider · model, or built-in). **The narrative is advisory only** — like the assistant
chat, it inserts nothing and is not sealed; the deterministic findings list is the
substantive content and is recomputed on every open, so nothing can go stale.

## 4. Non-goals (deliberate)

- No persistence, no new project fields, no fingerprint/baseline/readiness changes; no
  accept/reject ceremony (there is nothing to accept into — display-only advisory).
- No new AI capability plumbing (reuses `streamChat`, provider pool, offline fallback).
- No changes to the pulse, dashboard or reports (the review draft complements them).

## 5. Validation

Unit tests: every finding kind fires and only when it should (fixtures incl. a sealed
baseline with a changed decision for stale); ordering and counts; targets carry the
navigation ids; deterministic narrative wording. Browser run: the tab on the reference
project (empty-ish state), then on the QA project from the live-OSV run (BOM, monitor,
governance) plus injected gaps; narrative provenance with no provider (built-in). Gates
before commit as always; evidence under `artifacts/review-draft-2026-09-21/`.
