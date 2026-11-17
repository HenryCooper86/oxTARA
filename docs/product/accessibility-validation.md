# Accessibility validation

This is a scoped automated regression baseline, not a WCAG conformance statement or a completed usability study.

## Automated coverage

Run `npm run test:accessibility`. The harness builds the real application components and styles, serves them on a temporary loopback origin, and launches headless Chrome with a disposable browser profile. It creates only synthetic project data. The pinned `axe-core` development dependency runs WCAG 2.0/2.1 A and AA rules. [Rule tags and API](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md).

There are 24 scans: twelve states in both dark and light themes. They cover empty Home, empty Trash, command palette, keyboard shortcuts, Settings, empty Reports, the training assessment, draft Reports, expanded report checks, populated portfolio, populated Trash, and paginated global search. Trash checks also assert focus enters the dialog and returns to the opener when closed. The existing DOM suite separately exercises modal traps, guided actions, practice progress, and project recovery interactions.

Animations and transitions are disabled in this scan so contrast is measured after a theme change has settled. This does not test motion accessibility. The default test window is 1366 × 900; the artifact records the actual browser viewport. It is not a 200% zoom/reflow or native WebView test.

The runner fails on reported violations and saves all violations **and incomplete/manual-review results** to `artifacts/accessibility/results.json`. CI uploads that artifact even after a failed scan. A passing exit code means only that the selected automated rules found no violations in those states.

## Findings fixed

| Finding | Effect | Change |
| --- | --- | --- |
| Broad caption selectors overrode status-pill colors and sizes | The Analysis progress pill measured 4.40:1 in dark mode; the Reports blocker pill measured 4.46:1 in light mode | Excluded status pills from caption rules so their existing semantic styles apply |
| Command button accessible name omitted its visible shortcut | Visible and accessible names differed | Included the platform shortcut in the name; kept shortcut metadata |
| Report inspection names replaced their visible explanation | Visible text could not consistently be used as a voice-control command | Derive names from the visible button content; show Assign/Edit reviewer directly |
| Trash deletion name reversed the visible words | “Delete permanently” did not match “Permanently delete …” | Preserve the visible phrase before the project name |
| Trash content had a label without a semantic role | The label was not reliably supported | Identify the content as a named region |
| Selected search context text used reduced opacity | Light-theme contrast measured 3.51:1 | Preserve the selected foreground color at full opacity |

The browser scan reproduced the contrast and naming failures before the fixes. The latest local run reports zero violations across 24 scans. Forty-four contrast nodes remain **incomplete**, repeated across themes: three on Settings, three in the training assessment, and sixteen background nodes obscured by the search overlay per theme. The scanner cannot determine their background because they are overlapped or clipped. These are unresolved manual-review items, not confirmed passes or confirmed defects.

Independent review found no material production-code issues. It noted that a loading/error state could be mislabeled as populated Trash by the harness. That is treated as a required coverage fix: scans now wait for loading to finish, reject errors/warnings, and assert the expected empty or synthetic project content. Expanded report sections must also exist before scanning. A deliberately missing fixture made the runner fail, verifying the state assertion; the real fixture then passed. The final guard change was not independently re-reviewed.

Local regression checks also passed: 149 frontend files / 2,583 tests, the existing browser DOM interaction suite, production build/typecheck, style lint and whitespace checks. ESLint reports zero errors and 178 existing warnings. The high-severity npm audit gate passes; nine pre-existing moderate development-tool advisories remain. Platform runtime and hosted CI results are tracked separately from these local checks.

## Acceptance still required

Record OS, app commit, assistive technology/version, viewport/zoom, theme, task, observed behavior, and evidence for each session:

- Keyboard-only creation, editing, risk inspection, report export, Trash restore, and every opened dialog: order, visible focus, Escape, traps and return focus.
- VoiceOver on macOS and NVDA on Windows: labels, relationships, status/error announcements, dynamic practice steps and the analysis canvas alternatives.
- 200% text/zoom and narrow layouts: no lost controls, obscured errors or inaccessible scrolling. Inspect incomplete contrast nodes after scrolling them into view and closing overlays that obscure background content.
- System theme changes, reduced motion and high-contrast preferences in supported native WebViews.
- Real beginner sessions using the [engineer pilot](tata-engineer-pilot.md), including unassisted completion and interpretation of risk versus approval.

Use the [W3C WCAG 2.1 guidance](https://www.w3.org/TR/WCAG21/) for criterion-level evaluation. The 44 × 44 target-size criterion is Level AAA in WCAG 2.1, not an AA requirement; no blanket target-size or conformance claim is made here. [Target size guidance](https://www.w3.org/WAI/WCAG21/Understanding/target-size).
