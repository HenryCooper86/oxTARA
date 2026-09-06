# Risk register verification — 7 September 2026

Scope: daily TARA engineering in **Analysis → Risk register**.

## Automated checks

- Frontend production build passed; existing large-chunk and mixed Tauri import warnings remain.
- Style-token lint and `git diff --check` passed.
- Full Vitest suite: **81 files, 1,671 tests passed**.
- Eleven new tests cover incomplete paths, missing/broken damage references, feasibility-method and linked-impact calculations, treatment rationale, explicit/invalid residual ratings, source-record navigation targets, non-mutation, ordering, combined filters, CSV quoting/formula neutralization, and treatment-tab routing.
- After the final compact-header CSS adjustment, the 45 shell/responsive tests passed and the production build/style lint passed again.

## Browser checks

- Fresh development and production loads render correctly. A shared-context hot-reload session failed during development; reloading restored it, and a fresh production session reported no browser errors.
- Reference project: register shows six attack paths. Opening a specific path expands its threat and highlights the correct `.path-row.is-selected` in the editor.
- A non-first row's treatment action opens Assurance's Treatment tab on the correct path. Saving its rationale and returning to the register changes the counts from six outstanding/zero recorded to five outstanding/one recorded.
- Search `  USB  ` returns two rows. Clicking Export visible CSV produces a `text/csv;charset=utf-8` blob with one header and those two rows, excluding the nonmatching forged-update path.
- Production fixture: derived from `src/lib/__fixtures__/pre-phase-3-project.json`, with an added pathless threat and one explicit treatment/residual-feasibility record. It shows all three assets across two boundaries, an unassessed row, outstanding decisions, and a recorded decision.
- Combining unassessed initial risk with recorded decisions produces an empty state and disables export. Clear filters restores all seven fixture rows.
- Dark 1440 × 960 and light 1080 × 800 layouts inspected. At 1080 pixels, the page remains 1080 pixels wide; the 720-pixel table scrolls within its own 542-pixel region. The header title remains on one line.
- Register toggle exposes `aria-pressed="true"` when active. Search and filter inputs have accessible names; table headers and source/treatment actions are labeled.

## Evidence

- [Dark register, 1440 × 960](register-dark.png)
- [Light compact register, 1080 × 800](register-light-compact.png)
- [Combined filters with no matches](no-matches.png)

Native save-dialog cancellation and filesystem errors are handled in code but were not exercised in a packaged Tauri application. The native package was not rebuilt. Browser QA used isolated automation storage and did not alter the user's native projects.
