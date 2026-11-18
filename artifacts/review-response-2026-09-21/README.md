# Review-response exchange — delivery evidence (2026-09-21)

Increment: `docs/superpowers/specs/2026-09-21-review-response-design.md` /
`docs/superpowers/plans/2026-09-21-review-response.md`. The return leg of review-by-file:
load a returned package, diff the reviewer's treatment decisions, adopt the accepted ones.

## What was exercised (browser run, reference TARA)

Built a reviewer's returned copy (same analysis id, one decision added: *Reduce — gateway
allow-list…* on AP-001), loaded it via **Changes since baseline → Load review response…**
with the documented file-chooser substitution (the in-app browser cannot open a native
picker; the app's own pick → parse → diff path ran unchanged):

- Diff panel: "reviewer-response.json — 1 decision from the reviewer · no other changes",
  the decision listed with **New decision** pill, before ("No decision recorded") / after
  sentences, and an Open jump (`ui-response-diff.png`).
- **Adopt 1 decision** → toast "Adopted 1 reviewer decision"; the register row for
  TS-001/AP-001 then reads **Decision recorded · Reduce** with its Review decision action
  (`ui-after-adopt-register-row.png`).

The unit tests covered different-analysis rejection, selective adoption and digest verification
of a snapshot changed after an in-memory baseline was created. The digest test did not verify
the integrity of the returned file in transit.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **114 files / 2,112 tests passed**
(7 new) · `npm run build`.
