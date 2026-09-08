# Evidence per control verification — 8 September 2026

A sealed test-evidence record now names the registry controls it verifies (`controlIds`, chosen
at record time, validated against the registry and hashed into the record digest). Every
control shows its evidence count and latest outcome on the Controls view, the threat card, the
report appendix and the Markdown report; a "Record evidence…" action on each control row opens
the shared evidence form pre-filled with that control; an advisory readiness check "Control
evidence" warns about implemented or verified controls without passing evidence and about
controls whose latest evidence failed.

## Verification

- `npx tsc --noEmit` — clean.
- `npm run lint:styles` — "Styles OK."
- `npm run test:run` — 97 files / 1,973 tests passed (baseline before this branch: 95 files /
  1,925 tests).
- `npm run build` — production build succeeded.

## Browser walkthrough

Vite dev server, Chrome, browser (localStorage) persistence, project "Zonal Gateway (colleague
copy)" with the governance owner "Walkthrough owner" acting. Selects and inputs were driven
through their native setters plus `input`/`change` events; everything else is the real app.

1. `01-controls-view-evidence-column-and-action.jpg` — Controls view with the new **Evidence**
   column ("1 · Passed" on MT-004 after step 2, "—" elsewhere) and the "Record evidence…" action
   on every row; seven columns fit without horizontal scrolling.
2. `02-record-evidence-modal-locked-control.jpg` — the modal from a control row: the shared form
   with the "Linked controls" list, the row's control (MT-002) checked and locked, the other
   registry controls selectable.
3. Sealing from the modal (title "IDS rule regression run", outcome Passed) closed it, toasted
   "Test evidence sealed", and the row's Evidence cell read "1 · Passed" on the next render
   (visible in screenshot 01).
4. `04-threat-card-evidence-pill.jpg` — TS-001's control row for MT-004 shows the "1 · Passed"
   pill inside the title cell; status and owner stay on the same row.
5. `05-readiness-control-evidence-warning.jpg` — after marking MT-001 Implemented without
   evidence: Report Studio readiness shows the advisory "Control evidence — 1 control marked
   implemented or verified without passing evidence; 0 with failing latest evidence."
6. `06-report-appendix-evidence.jpg` — the engineering Controls appendix with its Evidence column
   (MT-004 "1 · Passed", the rest "—").
7. `07-continuous-assurance-form-and-list.jpg` — Product assurance → Test evidence: the sealed
   record lists MT-004 in its meta, and the shared form shows "Linked controls" with all eight
   registry controls.
8. `08-search-evidence-context.jpg` — ⌘F "IDS rule": the evidence hit's context ends with
   "MT-004".

Also verified without a screenshot: the seal button stays disabled until a title is typed; a
project without a governance actor cannot seal; the Continuous Assurance history still verifies
after sealing a record with control links.

## Effects

- No migration, no fingerprint or baseline effect, no Rust change. Records sealed before this
  change carry no `controlIds` and keep verifying (no key is written onto them).
- The readiness score gains one check for every project: a project with no advisories scores
  slightly higher than before, one with an implemented control never tested slightly lower. The
  check is advisory and never blocks.
- Evidence links cannot be edited after sealing; a correction is a new evidence record.
- Merging a control keeps its sealed evidence attributed to the survivor (`Control.mergedIds`
  tracks the merged-away id) instead of leaving it orphaned; deleting a control with sealed
  evidence (linked or not) now asks for confirmation naming the record count, the same as
  deleting one with linked threats.
