# Accessibility validation

This is a scoped automated regression baseline, not a WCAG conformance statement or a completed usability study.

## Automated coverage

Run `npm run test:accessibility`. The harness builds the real application components and styles, serves them on a temporary loopback origin, and launches headless Chrome with a disposable browser profile. It creates only synthetic project data. The pinned `axe-core` development dependency runs WCAG 2.0/2.1 A and AA rules. [Rule tags and API](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md).

There are 30 scans: fifteen states in both dark and light themes. They cover empty Home, empty Trash, command palette, keyboard shortcuts, Settings, empty Reports, the training assessment, draft Reports, expanded report checks, Canvas Design, Canvas Analyze, Canvas with collapsed tools, populated portfolio, populated Trash, and paginated global search. Trash checks also assert focus enters the dialog and returns to the opener when closed. The existing DOM suite separately exercises modal traps, guided actions, practice progress, and project recovery interactions.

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

The browser scan reproduced the contrast and naming failures before the fixes. The original baseline reported zero violations and 44 incomplete contrast nodes across 24 scans. Before adding Canvas, the application with Team approvals Settings reported 42 incomplete nodes in that same twelve-state suite. A follow-up now scrolls each actual target into view and rescans it; modal-obscured background is deferred until the dialog closes. All original violations and incomplete results remain in the artifact, with separate `contrastReviews` recording outcome, target, measured colors/ratio, geometry and phase.

Four clipped Settings targets now have measured passing contrast. Thirty-eight card-content targets remain unresolved after scrolling and closing dialogs: six in the training assessment and 32 from search-background cards. Their stretched transparent primary-action buttons still cause axe to report overlap. These are not counted as passes, and the harness does not remove or restyle the buttons to obtain a result. Manual inspection remains required.

The desktop approval suite additionally checks the public-key field and the safety-review count in both themes. It reproduced a light-theme count at 4.22:1 (`#a35a06` on composited `#eee6dc`). Darkening the light and system-light warning foreground to `#915005` raises the observed count to 5.06:1; dark mode measures 8.52:1. Visible numeric counts are meaningful small text even when axe marks their content too short to classify automatically. The targeted check requires 4.5:1 for those counts and fails below it. All four targeted desktop approval checks now have measured passes.

A measured pass requires the original target's actual foreground, background and finite numeric contrast ratio. Hidden/skipped axe checks and results for other elements remain unresolved. Independent follow-up review caught the hidden-pass guard gap. A browser regression simulates pinned axe's hidden-pass result shape, reproduced the false classification before the fix, and passes after it. The fix has not received another independent re-review. Deferred measurements explicitly record `after-dialog-close` so they cannot be confused with measuring the original covered state.

Independent review found no material production-code issues. It noted that a loading/error state could be mislabeled as populated Trash by the harness. That is treated as a required coverage fix: scans now wait for loading to finish, reject errors/warnings, and assert the expected empty or synthetic project content. Expanded report sections must also exist before scanning. A deliberately missing fixture made the runner fail, verifying the state assertion; the real fixture then passed. The final guard change was not independently re-reviewed.

Local follow-up regression checks also passed: 153 frontend files / 2,601 tests, 24 accessibility scans and four desktop approval scans, production build/typecheck, style lint and whitespace checks. ESLint reports zero errors and 178 existing warnings. The earlier baseline dependency audit passed its high-severity gate with nine moderate development-tool advisories; dependencies are unchanged in this contrast follow-up. Platform runtime and hosted CI results are tracked separately from these local checks.

## Narrow-workspace follow-up

`npm run test:reflow` runs the same 30 screen/theme pairs at requested widths of 540 and 1080 CSS pixels (60 scans). The runner asserts the measured width matches the request, rejects horizontal overflow of the document, main workspace or top bar, and saves separate `reflow-540x900.json` / `reflow-1080x900.json` artifacts. The 900 in filenames is the requested Chrome window height; the measured viewport is recorded inside each file. This is a narrow-layout check, not proof of native 200% zoom or 320 CSS pixel WCAG reflow acceptance.

The first 540-pixel run reproduced Reports extending 89 pixels beyond its main workspace and analysis cards extending 104 pixels. Report tabs now wrap at narrow widths. Asset cards use available editor width, wrap long names and retain their separate delete control. That follow-up passed all 48 original reflow scans and the 1366-pixel baseline. Programmatic focus checks confirm the five Report tabs and the training asset-delete control stay horizontally inside the workspace; this does not replace trusted Tab-key or assistive-technology interaction testing. The full 2,601-test suite, build/typecheck, lint and style checks also pass.

Narrow light Reports and dark asset-card screenshots were visually inspected. All report modes and the asset name/delete control remain visible. To capture a particular state without running the whole suite:

```sh
node scripts/test-accessibility-dom.mjs --width=540 --height=900 --preview=draft-reports:light
node scripts/test-accessibility-dom.mjs --width=540 --height=900 --preview=training-assessment:dark
```

Preview captures have their own artifact and explicit output; they are not test-suite passes and cannot be combined with `--check-reflow`. Independent review found the old preview path could report success after one scan. That behavior was reproduced, then rejected by the new argument guard. Full checks additionally require every named screen/theme pair exactly once. These fixes have not received a separate independent re-review.

The shared section-tab gap is now implemented and tested across seven groups: manual activation, roving focus, named tab/panel links and disabled/removal recovery. See [keyboard validation](keyboard-validation.md) for the trusted-browser-event evidence. The three Canvas groups now use the same navigation hook, including vertical rail keys, linked panels, and collapse/reopen focus checks. No complete application-wide keyboard acceptance is claimed.

## Canvas coverage follow-up

The expanded fixture uses the actual Architecture route with the populated training model. It asserts model elements exist, verifies the selected Design/Analyze tab and its content, and checks that collapsing tools hides the panel. The runner requires all fifteen named states in both themes. These are programmatic state setup checks; trusted keyboard interaction is covered separately by `test:keyboard`.

The first expanded run failed with eleven rule/screen violations across the six new Canvas scans. The fixes are:

- Zoom buttons explicitly use a transparent background over the themed control bar instead of the browser-default gray button fill. The dark zoom readout improves from 2.17:1 to 7.83:1; light measures 7.16:1.
- Light and system-light high-risk foreground changes from `#bf4508` to `#a83b06`. The Canvas high-risk badge improves from 4.13:1 to 5.11:1; dark remains 6.56:1.
- Search derives its accessible name from its visible text and shortcut, with Canvas context in its title. Validation and Saved views names preserve their visible phrases.

The artifact stores `canvasContrast` with axe classification, target and measured check data for the zoom readout and high-risk badge. All 30 normal scans and 60 narrow-layout scans pass with zero reported violations. The expanded normal scan retains 96 incomplete contrast nodes; follow-up leaves 80 unresolved (the original 38 card targets plus 42 Canvas targets). None are counted as measured passes. The increased count reflects additional coverage, not a claim that manual inspection is complete.

The 2,603-test frontend suite, production build/typecheck, lint (zero errors; 178 warnings), style lint and ten-group trusted keyboard check pass. Independent review found no actionable issue and checked the recorded Canvas evidence. Light Analyze and dark Design screenshots were visually inspected; preview captures remain separate from full-suite results. Native WebViews, actual screen readers, dynamic system-theme switching and real beginner sessions still need acceptance evidence.

## Boundary palette follow-up

A subsequent palette review found a defect inside the unresolved Canvas overlap results:
the light-theme Vehicle perimeter label used `#2563eb` over its blue-tinted canvas
background, calculating to 4.22:1. Light and system-light information text now uses
`#1d4ed8`, raising that pair to 5.48:1; dark remains 6.83:1. This improves the shared
information foreground without changing the trust-zone fills or interaction targets.

The browser fixture records `boundaryPalettes` for all three training zones in each
Canvas state/theme. It reads actual computed text, label, region and canvas colors,
composites alpha without rounding intermediate channels, and checks the 4.5:1
small-text threshold. The runner rejects missing zone evidence and invalid ratios.
The original light palette failed this check in Design, Analyze and collapsed-tools
states before the token fix. This is a palette regression check, **not** a measured
axe pass: grid lines, overlapping zones and clipping can affect rendered pixels.
All original incomplete findings remain retained; the 80 unresolved targets have
not been reclassified as passes based on palette calculations.

Validation passed: 30 baseline and 60 narrow-layout scans, 2,603 unit tests,
production build/typecheck, style lint and ESLint (zero errors; 178 existing
warnings). Independent review found no actionable issues. The light Design
preview at 1600 × 1200 was visually inspected with the blue label visible;
the preview is separate from the full-suite evidence.

## Acceptance still required

Record OS, app commit, assistive technology/version, viewport/zoom, theme, task, observed behavior, and evidence for each session:

- Extend the trusted browser creation/edit/export/Trash and risk/treatment/practice journey to other dialogs and failure recovery; verify the same tasks in native WebViews, including visible focus, native confirmations and file dialogs. See [keyboard validation](keyboard-validation.md) for completed browser scope and remaining limits.
- VoiceOver on macOS and NVDA on Windows: labels, relationships, status/error announcements, dynamic practice steps and the analysis canvas alternatives.
- 200% text/zoom and narrow layouts: no lost controls, obscured errors or inaccessible scrolling. Inspect incomplete contrast nodes after scrolling them into view and closing overlays that obscure background content.
- System theme changes, reduced motion and high-contrast preferences in supported native WebViews.
- Real beginner sessions using the [engineer pilot](tata-engineer-pilot.md), including unassisted completion and interpretation of risk versus approval.

Use the [W3C WCAG 2.1 guidance](https://www.w3.org/TR/WCAG21/) for criterion-level evaluation. The 44 × 44 target-size criterion is Level AAA in WCAG 2.1, not an AA requirement; no blanket target-size or conformance claim is made here. [Target size guidance](https://www.w3.org/WAI/WCAG21/Understanding/target-size).
