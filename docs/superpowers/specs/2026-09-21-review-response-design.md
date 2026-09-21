# Review-response exchange — design

Date: 2026-09-21. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Sixth increment: team review without
a server. Exporting a project package already exists; what is missing is the **return leg** —
a colleague records treatment decisions in their copy and sends the file back, and the
original engineer needs to see exactly what the reviewer decided and adopt it, without
hand-merging and without trusting the file blindly.

## 1. Goal

**Changes since baseline → Load review response…**: pick a returned oxTARA package file; the
panel verifies it is the same analysis (project id), digests its snapshot, and lists every
treatment decision the reviewer added or changed (before/after, plain language, jump to the
record) with checkboxes; **Adopt N decisions** applies the selected ones in one undo-able
edit. A sentence names how many other assessment records changed since export (the register
and baseline comparison remain the full diff).

Success: engineer A exports a package, B decides three paths, sends it back; A loads the
response, sees the three decisions with their rationales, adopts two, and the register shows
them recorded — decisions only, never ratings, feasibility or scope; a file from a different
analysis is refused with a plain sentence; a tampered file fails digest verification.

## 2. Mechanics

- **Transient baseline, no stored fields.** The returned project becomes an in-memory
  `ProjectBaseline` ({id, name: "Review response", digest: sha256(canonicalJson(snapshot))})
  — exactly the sealed shape `compareAssessmentBaseline` already validates and normalises
  both sides of, so the diff reuses the single existing comparison definition. Nothing is
  written to the project unless decisions are adopted.
- **Decision diff.** Paths are matched by id (stable across package exchange). A change is
  `added` (returned has a treatment, current does not) or `changed` (option or rationale
  differs); residual-rating differences count as changed too. Labels reuse `TREATMENT_LABELS`.
- **Adopt.** `applyReviewerDecisions` copies the returned path's `treatment` (option,
  rationale, residual ratings) onto the current path — decisions only. One mutation, label
  `Adopt reviewer decisions`; undo works; no fingerprint or gate logic changes (a decision
  arriving is ordinary project data, exactly as if typed).

## 3. Non-goals (deliberate)

- No merge of ratings, feasibility, scope, controls or architecture (the reviewer's job is
  judgement; content edits flow through the existing import-with-confirm replace).
- No signatures/identity: the digest proves integrity (untampered bytes), provenance is the
  file's provenance — consistent with the app's local-first, no-account posture.
- No new stored fields, review-round history, or server anything.

## 4. Validation

Unit tests: same-id enforcement, digest failure on a hand-edited snapshot, added/changed
decision detection incl. rationale-only and residual-only changes, adopt semantics (decisions
only, deep-copied, idempotent on re-adopt), the other-changes count. Browser run: export the
reference package, clear a decision in-app, load the package as the response, adopt, verify
the decision returns. Gates as always; evidence under `artifacts/review-response-2026-09-21/`.
