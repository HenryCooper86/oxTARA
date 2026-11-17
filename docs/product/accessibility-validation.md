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

The browser scan reproduced the contrast and naming failures before the fixes. The original baseline reported zero violations and 44 incomplete contrast nodes across 24 scans. The current application, including Team approvals Settings, reports 42 incomplete nodes in this same suite. A follow-up now scrolls each actual target into view and rescans it; modal-obscured background is deferred until the dialog closes. All original violations and incomplete results remain in the artifact, with separate `contrastReviews` recording outcome, target, measured colors/ratio, geometry and phase.

Four clipped Settings targets now have measured passing contrast. Thirty-eight card-content targets remain unresolved after scrolling and closing dialogs: six in the training assessment and 32 from search-background cards. Their stretched transparent primary-action buttons still cause axe to report overlap. These are not counted as passes, and the harness does not remove or restyle the buttons to obtain a result. Manual inspection remains required.

The desktop approval suite additionally checks the public-key field and the safety-review count in both themes. It reproduced a light-theme count at 4.22:1 (`#a35a06` on composited `#eee6dc`). Darkening the light and system-light warning foreground to `#915005` raises the observed count to 5.06:1; dark mode measures 8.52:1. Visible numeric counts are meaningful small text even when axe marks their content too short to classify automatically. The targeted check requires 4.5:1 for those counts and fails below it. All four targeted desktop approval checks now have measured passes.

A measured pass requires the original target's actual foreground, background and finite numeric contrast ratio. Hidden/skipped axe checks and results for other elements remain unresolved. Independent follow-up review caught the hidden-pass guard gap. A browser regression simulates pinned axe's hidden-pass result shape, reproduced the false classification before the fix, and passes after it. The fix has not received another independent re-review. Deferred measurements explicitly record `after-dialog-close` so they cannot be confused with measuring the original covered state.

Independent review found no material production-code issues. It noted that a loading/error state could be mislabeled as populated Trash by the harness. That is treated as a required coverage fix: scans now wait for loading to finish, reject errors/warnings, and assert the expected empty or synthetic project content. Expanded report sections must also exist before scanning. A deliberately missing fixture made the runner fail, verifying the state assertion; the real fixture then passed. The final guard change was not independently re-reviewed.

Local follow-up regression checks also passed: 153 frontend files / 2,601 tests, 24 accessibility scans and four desktop approval scans, production build/typecheck, style lint and whitespace checks. ESLint reports zero errors and 178 existing warnings. The earlier baseline dependency audit passed its high-severity gate with nine moderate development-tool advisories; dependencies are unchanged in this contrast follow-up. Platform runtime and hosted CI results are tracked separately from these local checks.

## Narrow-workspace follow-up

`npm run test:reflow` runs the same 24 screen/theme pairs at requested widths of 540 and 1080 CSS pixels (48 scans). The runner asserts the measured width matches the request, rejects horizontal overflow of the document, main workspace or top bar, and saves separate `reflow-540x900.json` / `reflow-1080x900.json` artifacts. The 900 in filenames is the requested Chrome window height; the measured viewport is recorded inside each file. This is a narrow-layout check, not proof of native 200% zoom or 320 CSS pixel WCAG reflow acceptance.

The first 540-pixel run reproduced Reports extending 89 pixels beyond its main workspace and analysis cards extending 104 pixels. Report tabs now wrap at narrow widths. Asset cards use available editor width, wrap long names and retain their separate delete control. All 48 reflow scans now pass, as does the 1366-pixel baseline. Programmatic focus checks confirm the five Report tabs and the training asset-delete control stay horizontally inside the workspace; this does not replace trusted Tab-key or assistive-technology interaction testing. The full 2,601-test suite, build/typecheck, lint and style checks also pass.

Narrow light Reports and dark asset-card screenshots were visually inspected. All report modes and the asset name/delete control remain visible. To capture a particular state without running the whole suite:

```sh
node scripts/test-accessibility-dom.mjs --width=540 --height=900 --preview=draft-reports:light
node scripts/test-accessibility-dom.mjs --width=540 --height=900 --preview=training-assessment:dark
```

Preview captures have their own artifact and explicit output; they are not test-suite passes and cannot be combined with `--check-reflow`. Independent review found the old preview path could report success after one scan. That behavior was reproduced, then rejected by the new argument guard. Full checks additionally require every named screen/theme pair exactly once. These fixes have not received a separate independent re-review.

The shared section-tab gap is now implemented and tested across seven groups: manual activation, roving focus, named tab/panel links and disabled/removal recovery. See [keyboard validation](keyboard-validation.md) for the trusted-browser-event evidence. The three Canvas groups now use the same navigation hook, including vertical rail keys, linked panels, and collapse/reopen focus checks. No complete application-wide keyboard acceptance is claimed.

## Acceptance still required

Record OS, app commit, assistive technology/version, viewport/zoom, theme, task, observed behavior, and evidence for each session:

- Keyboard-only creation, editing, risk inspection, report export, Trash restore, and every opened dialog: order, visible focus, Escape, traps and return focus.
- VoiceOver on macOS and NVDA on Windows: labels, relationships, status/error announcements, dynamic practice steps and the analysis canvas alternatives.
- 200% text/zoom and narrow layouts: no lost controls, obscured errors or inaccessible scrolling. Inspect incomplete contrast nodes after scrolling them into view and closing overlays that obscure background content.
- System theme changes, reduced motion and high-contrast preferences in supported native WebViews.
- Real beginner sessions using the [engineer pilot](tata-engineer-pilot.md), including unassisted completion and interpretation of risk versus approval.

Use the [W3C WCAG 2.1 guidance](https://www.w3.org/TR/WCAG21/) for criterion-level evaluation. The 44 × 44 target-size criterion is Level AAA in WCAG 2.1, not an AA requirement; no blanket target-size or conformance claim is made here. [Target size guidance](https://www.w3.org/WAI/WCAG21/Understanding/target-size).
