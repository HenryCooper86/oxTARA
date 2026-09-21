# AI whole-project review draft — delivery evidence (2026-09-21)

Increment: `docs/superpowers/specs/2026-09-21-review-draft-design.md` /
`docs/superpowers/plans/2026-09-21-review-draft.md`. A fourth Risk register tab —
**Review draft** — collecting the day's judgement items deterministically, with an optional
AI summary paragraph.

## What was exercised (browser run, reference TARA)

- The tab opened with the summary tiles **3 High · 0 advisories · 3 Missing rationale** and
  ordered findings: three undecided treatments (AP-001/002/003, initial risks 4/3/… each with
  its plain-language sentence), then the three missing rationales
  (`ui-review-findings.png`).
- **Draft review summary** (no provider configured) produced the built-in deterministic
  paragraph — correct counts, "Start with AP-002 …", provenance line "Deterministic built-in
  summary — no model configured · advisory only, inserts nothing" (`ui-review-narrative.png`).
- The first finding's **Open** button navigated the TARA workspace straight onto **AP-002
  Diagnostic session routed to safety domain** (selected row shown).

Every finding reuses a population the app already computes once (`treatmentDecisionRows`'
rule, the register's unassessed/rationale rules, `controlEvidenceAdvisories`,
`compareAssessmentBaseline`'s `decisionNeedsReview`); the module adds no second definition.
Nothing persists: no stored fields, fingerprint, gate or readiness changes; the narrative is
advisory like the assistant chat.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **104 files / 2,105 tests passed**
(7 new: each finding kind incl. the stale-decision matrix over a sealed baseline, ordering,
jump-target shape, clean-project empty case, deterministic narrative wording) ·
`npm run build`.
