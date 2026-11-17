# oxTARA GUI family alignment review

Date: 2026-11-17. This records the source comparison before implementation. The approved alignment and subsequent appearance utilities are tracked in [the implementation plan](../superpowers/plans/2026-11-17-gui-family-alignment.md).

## Recommendation

Use oxAudit as the baseline for the shared shell and controls, and oxFuzz as the reference for task-oriented workflow presentation. Keep oxTARA's domain model and guided analysis, but make the surrounding interface compact, flat, and consistent with those sibling products.

The palette is already largely aligned. All three define the same dark canvas (`#0f0f0f`), primary text (`#e8e6e1`), and gold accent (`#c8b560`). The visual mismatch comes mainly from proportions, surface placement, typography, selection treatment, and repeated containers. Another palette-only pass would leave most of the mismatch intact.

## Evidence and limitations

Reviewed the current local frontend source in all three repositories, oxAudit's design-system document, and these saved screenshots:

- [oxFuzz dashboard](../../../../oxfuzz/docs/screenshots/hero.png) and [crash triage](../../../../oxfuzz/docs/screenshots/triage.png).
- [oxAudit source results, October 10](../../../../oxAudit/docs/qa/assets/source-paging-desktop-dark-2026-10-10.png).
- [oxTARA Home, October 26](../../artifacts/usability-improvements-2026-10-26/01-home.jpg) and [guided analysis, October 26](../../artifacts/usability-review-2026-10-26/03-guided-analysis.jpg).

Live inspection was unavailable: browser access was unavailable and native oxTARA access was not approved. These are saved visual references, not newly captured evidence of the installed apps. Current source takes precedence where it differs: for example, oxFuzz's current sidebar is organized around targets and workspace groups, while its saved dashboard screenshot shows an older navigation arrangement. An older teal oxTARA screenshot was also inspected and excluded from the current-state comparison.

The collapsed oxTARA sidebar in the October screenshots is a saved preference, not the default: `readSidebarCollapsed()` defaults to expanded. This review does not propose fixing a nonexistent default-collapse issue.

## What the comparison shows

| Area | oxTARA today | Reference and proposed alignment |
|---|---|---|
| Surface hierarchy | Dark sidebar is `#0a0a0a`, darker than the `#0f0f0f` workspace. Light workspace is `#faf9f7`. | Both siblings use a `#141414` sidebar over a `#0f0f0f` workspace; light uses a white workspace and `#f5f4f1` sidebar. Adopt those roles, not just their color names. |
| Window proportions | 232px expanded sidebar, 60px header; no shared bottom status bar. | Use oxAudit's 240px sidebar, 52px header, and 28px status bar. Keep collapse available and retain responsive behavior. |
| Navigation | 42px main rows, 21px icons, gold label/tint/outline on selection. | Use approximately 34–36px rows, 18px outline icons, neutral active fill, primary-color label, and gold icon. oxAudit omits the decorative selection outline; oxFuzz retains a subtle neutral border. |
| Brand | 36px mark with shadow, gold wordmark, uppercase subtitle. | Keep the oxTARA identity, but use a roughly 20–24px mark, restrained wordmark, and no logo glow. oxFuzz provides the closer brand treatment; oxAudit places branding in the header. |
| Typography | 14px body; Home heading scales from 28 to 36px; negative tracking on headings. | Use 13px working text and 16–18px page headings. oxAudit's current `ToolPage` heading is 15px; 16–18px is a proposed oxTARA choice, not a shared measured value. Reserve uppercase tracking for small section labels. |
| Geometry | 12px cards, 8px buttons/fields/navigation, fully rounded badges. | Follow oxAudit's 4px ordinary controls/panels and 8px overlays. Use compact rectangular badges; retain circles for actual dots and circular controls. oxFuzz still permits 12px cards, so this is a deliberate choice of baseline. |
| Elevation | Clickable cards lift 2px and gain a substantial shadow; sidebar project and reference sections use gradients. | Flat surfaces, subtle hover fills, and shadows for overlays. Reserve borders for inputs, tables, structured result panels, and overlays. |
| Home | Centered 1320px area, large heading, five-stat strip, project cards at least 290px tall. | Compact heading, a focused attention summary, and projects as scannable rows. Keep risk, progress, next action, and update time visible. |
| Analysis | Large guidance panel, five boxed steps, item card, asset card, then nested threat/path containers. | Compact progress strip and contextual guidance; one principal work area with quieter subsections. Keep the current questions and actions accessible. |

The source already supplies useful foundations: semantic tokens, shared controls, bundled fonts, keyboard navigation, theme support, a project tree, and risk/evidence records. Alignment can build on these.

## Proposed screens

Home should make the next useful action and the project list visible without scrolling past a large introduction. Example content below is illustrative, not live portfolio data:

```text
oxTARA                  Home                         Search  Appearance
──────────────────────────────────────────────────────────────────────
WORKSPACE               Analysis overview              Import  New analysis
  Home                  Review open risks and continue your assessments.
  Analysis
  Guidance              Needs attention
  Reports               3 treatment decisions remain            Review →
  Advanced ▸
                        Analyses 6   Assets 10   Threats 35   High/critical 0

                        Analysis          Progress   Attention     Updated
                        Zonal gateway     86%        3 decisions   Today
                        Central gateway   Scoping    Define scope  Yesterday

  Settings              Saved locally                    AI not configured
```

Use neutral surface changes to separate regions; the text sketch's rule is a layout marker, not a requirement for a decorative divider. Give each project a primary open action and secondary export/delete actions with the existing confirmation behavior. A list may wrap to two lines on narrow windows. Keep the empty-state introduction and training example concise and available.

In Analysis, retain the existing system tree and guided sequence. Replace the large five-card progress block with a compact labeled step strip and a short current-step instruction. Keep completion words/icons as well as color. Distinguish item context, asset context, and editable risk records through spacing, headings, and dividers rather than a new rounded card at every level. An oxAudit-style list/detail view is a possible later change for high-volume review, not a prerequisite for visual alignment.

Use the bottom bar for ordinary save state and provider readiness. Save failures must remain conspicuous and actionable; moving normal status out of the header must not bury errors or lose announcements.

## Approaches considered

1. **Tokens and CSS only:** fastest first improvement, but leaves the large project cards and guidance hierarchy intact. Useful as the first increment, insufficient as the final result.
2. **Shared shell and controls, then Home and Analysis:** recommended. Establishes the family resemblance throughout the app, then fixes the two most visible layout differences while retaining existing workflows.
3. **Replace the entire workbench and navigation:** largest change and highest interaction risk. The evidence does not justify it for this request; the current canvas, risk register, and guided flow already serve distinct purposes.

## Suggested implementation order

1. **Shared foundation:** update surface roles, typography usage, component radii, navigation states, brand proportions, and shell geometry. Introduce explicit hover/active surfaces. In light mode, `surface-raised` and `surface-overlay` currently both resolve to white, so some hover backgrounds cannot provide feedback. Preserve clear keyboard focus and a visible non-color-only selection cue.
2. **Home:** replace the oversized project-card grid with compact rows and simplify the heading and summary. Reuse the existing computed project status and next-action logic.
3. **Analysis and secondary views:** simplify the guidance panel and nested containers, then apply the same section/toolbar conventions to Guidance, Settings, Assurance, and Reports chrome. Evaluate the canvas separately because it needs its own space and interaction affordances.

Primary edit locations:

- [tokens.css](../../src/styles/tokens.css), [base.css](../../src/styles/base.css), and [primitives.css](../../src/styles/primitives.css): surface roles, text scale usage, shared controls and states.
- [Shell.tsx](../../src/components/Shell.tsx) and [layout.css](../../src/styles/layout.css): brand, navigation, header, status placement, scrolling.
- [Dashboard.tsx](../../src/views/Dashboard.tsx) and [views.css](../../src/styles/views.css): Home composition and project rows.
- [GuidedJourney.tsx](../../src/components/builder/GuidedJourney.tsx), [TARAView.tsx](../../src/views/TARAView.tsx), and [responsive.css](../../src/styles/responsive.css): compact guidance and working layouts.
- [oxAudit design system](../../../../oxAudit/docs/design-system.md) and [oxFuzz sidebar](../../../../oxfuzz/crates/hf-gui/src/components/Sidebar.tsx): reference rules and concrete patterns.

Keep the existing React/CSS architecture; migrating to Tailwind or UnoCSS is unnecessary. Apply radius changes by component role rather than globally redefining `--radius-lg`, which could affect unrelated canvas elements. Retain bundled fonts and existing domain-specific risk, STRIDE, and ASIL distinctions. Report paper/print tokens are intentionally separate from application chrome and need an independent visual review if changed later.

## Verification for implementation

- Compare fresh captures at identical window sizes and themes: Home empty/populated, Analysis, register, canvas, report preview, and Settings. Check approximately 1440×900 and 1080×680, plus the existing narrower responsive cases.
- Verify both themes and system theme, expanded/collapsed navigation, long project names, error states, and keyboard focus. Do not claim accessibility compliance from screenshot inspection alone; measure text, state-indicator, and control contrast.
- Preserve project opening, import/export, deletion confirmation, assessment edits, save/error announcements, shortcuts, and guided progression. Any new list/detail interaction needs explicit keyboard/focus verification.
- Run build, lint, style lint, and relevant existing component/interaction tests after changes. Add behavioral coverage only where structure changes interaction; avoid tests that merely duplicate CSS values.
- Compare exported reports independently if shared styles could reach them. A visual refresh must not change risk calculations or persisted records.

## Assumptions

- This request is for a comparative review and concrete alignment direction before implementation.
- oxAudit is the preferred source for the common visual rules; oxFuzz informs workflow organization where appropriate.
- Existing project data, domain terminology, guided functionality, and saved appearance preferences remain supported.

No application changes or new runtime verification were performed as part of this review.
