# Architecture workbench design QA

## Visual review (Phase 2 re-verification, 2026-08-23)

The comparison below against Microsoft Threat Modeling Tool's Analysis view (source capture
`/var/folders/v7/lc0lq3l531x8nrwngrhxvxfr0000gn/T/tara-microsoft-tmt-study/02-analysis-view.png`)
was Phase 1's design-target methodology. That source capture lived in a temp directory and was
not re-verified to still exist; re-running the external-reference comparison is out of scope
for this pass. What follows is a direct visual audit of the current implementation — six-import
token stylesheet, Tara Sans/Tara Mono, light theme, `--diagram-matrix-*` and `--risk-*` token
families — against itself, in both themes, at 1920×936. Captured via headless Chrome + CDP
against the reference project ("Zonal Gateway Reference TARA", 1 item, 1 asset, 4 threats, 3
damage scenarios, 12 generated STRIDE findings), Analyze mode, `AUTO-R-001` selected.

- Runtime capture, dark, 1920×936: `artifacts/design-qa/architecture-analyze-dark.png`
- Runtime capture, light, 1920×936: `artifacts/design-qa/architecture-analyze-light.png`
- Runtime capture, Design mode, dark, 1920×936: `artifacts/design-qa/architecture-design-dark.png`

Findings, from directly viewing all three captures:

- Layout and information architecture are unchanged from the original comparison's verdict:
  diagram, interaction-focus banner, generated-threat review table and detail inspector all
  read in the same order, in both themes.
- Diagram-to-finding context still works visually: selecting `AUTO-R-001` highlights the
  `Connected services cloud → Telematics control unit · mTLS/HTTPS` flow and dims the rest of
  the diagram (visible in both dark and light captures), and the right-hand detail panel shows
  the matching STRIDE category pill, priority pill, generation rationale and credible attack
  method.
- Tara Sans and Tara Mono are live and legible at every size observed, from the page h1 down to
  the `AUTO-R-001` mono ID and the STRIDE pill labels; no clipped or overlapping text in either
  theme.
- Light theme: background, panel, pill and diagram-trust-zone colors all read correctly —
  `VEHICLE PERIMETER` / `SAFETY DOMAIN` zone labels stay legible over the pale zone tint, STRIDE
  pills (`Repudiation`, `Information disclosure`, `Denial of service`) keep sufficient contrast
  against their pale fills, and the sidebar nav's active-item highlight is visible without
  looking washed out. No light-theme legibility regression was found.
- Design mode (stencil list, canvas, model-messages banner, diagram inspector) renders cleanly
  in dark; the automotive stencil icons, trust-boundary dashed outlines and the "Cross-boundary
  sender is not authenticated" advisory are all legible.
- Narrow-window behavior: **this claim was wrong and has been corrected below.** This section
  previously asserted the 1180px/900px breakpoints were "not touched by Phase 2 and out of
  scope." That was false: Phase 2 moved those exact rules from `styles.css:1072-1174` into
  `layout.css:133-235`, and the move landed `layout.css` *before* `views.css`/`report.css` in
  `src/styles.css`'s import order — since media queries add zero specificity, the later
  unconditional rules in `views.css`/`report.css` won at every viewport, silently disabling
  roughly half of the moved rules (including the `.architecture-*` and `.threat-review-toolbar`
  rules this document's own iteration history below credits as the original P2 fix). See the
  "Narrow-window re-verification" section for the corrected, actually-checked result.

No visual defect was found in either theme at the captured viewport (1920×936; narrow viewports
were not covered by that capture — see below).

## Narrow-window re-verification (2026-08-23, post-fix)

Re-run after the import-order fix (`src/styles/responsive.css` now imports last, after
`report.css`, so the breakpoint rules win the cascade again). Captured via headless Chrome + CDP
against the same reference project, Architecture view, at 1440×900 (the app's default window
size), 1180×900 and 900×900 — the three widths the stylesheet actually defines breakpoints for.

- Runtime capture, Analyze mode, dark, 1440×900: `artifacts/design-qa/architecture-analyze-1440.png`
- Runtime capture, Analyze mode, dark, 1180×900: `artifacts/design-qa/architecture-analyze-1180.png`
- Runtime capture, Analyze mode, dark, 900×900: `artifacts/design-qa/architecture-analyze-900.png`
- Runtime capture, Design mode, dark, 900×900: `artifacts/design-qa/architecture-design-900.png`

Findings:

- At 1440 (above every breakpoint except the 1500px report-studio one, which this view doesn't
  use): layout is unchanged from the 1920×936 capture — diagram, generated-threat-review list
  and detail inspector all in their full desktop arrangement, no overflow.
- At 1180: `.architecture-analysis-grid` picks up its `minmax(0,1fr) 300px` override — the
  finding-detail inspector narrows to 300px and stays beside the list rather than disappearing.
  `.architecture-toolbar` wraps the mode tabs onto one row and the action buttons onto a second.
  No horizontal overflow (`document.body.scrollWidth === document.body.clientWidth === 1180`,
  verified via CDP, not just eyeballed).
- At 900: `.architecture-analysis-grid` collapses to a single column — the detail inspector
  moves below the finding list instead of beside it. In Design mode at the same width, the
  automotive-stencil list reflows from one column to a two-column grid
  (`.architecture-stencil-list`). No horizontal overflow at this width either.
- This confirms the fix: before it, half of these rules (the ones views.css's unconditional
  layer also targeted) were dead regardless of viewport; now every breakpoint checked produces
  the collapse the rule text describes, with zero horizontal scroll at any of the three widths.

## Interaction verification

- Opened a migrated reference TARA and entered Architecture without a data migration error.
- Switched between Design and Analyze modes.
- Selected a diagram flow and verified the inspector reports its route, protocol, boundary status and 0/7 control coverage.
- Opened the flow editor, toggled `Source authenticated`, verified its checked state, then cancelled without mutating the project.
- Filtered 12 generated findings down to the spoofing candidate with the search field.
- Selected `AUTO-S-001` and verified the Central gateway → CAN FD → Braking ECU interaction became the active focus.
- Verified all primary controls expose accessible roles/names in the browser snapshot.
- Production TypeScript/Vite build and Rust `cargo check` both completed successfully.

## Iteration history

1. Initial implementation comparison found one P2 resilience gap: the new three-column workbench had no narrow-window adaptation.
2. Added responsive two-column and single-column layouts, including stacked threat review/detail and compact stencil handling.
3. Rebuilt, recaptured and repeated the reference-versus-implementation comparison. No P0, P1 or P2 issues remain for the implemented desktop workflow.
4. Phase 2 visual overhaul (2026-08-23): the stylesheet, typefaces and light theme changed underneath this workbench. Interaction verification above stays valid — no workflow changed. The visual-review section above was replaced with a direct re-capture of the current implementation in both themes; see that section for what changed and what was checked.
5. Final-review fix wave (2026-08-23): step 4's re-verification incorrectly asserted the narrow-window breakpoints were out of scope, when Phase 2 had in fact moved and partially broken them (`@import` order put the breakpoint rules before the unconditional rules they were meant to override, so roughly half were dead at every viewport). Fixed the import order (`src/styles/responsive.css` now imports last) and re-verified at 1440/1180/900 with captures — see "Narrow-window re-verification" above. All three widths now collapse as the rule text describes, with no horizontal overflow.

final result: passed
