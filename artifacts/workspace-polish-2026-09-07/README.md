# Workspace polish — 7 September 2026

This pass updates the home screen, application header, and threat library while preserving the charcoal-and-gold identity and existing analysis model.

## Changes

- Replaced the marketing hero and duplicate creation actions with a workspace heading, guided first-use steps, and a separate reference-analysis entry point.
- Existing portfolios show compact metrics, readable project cards, and accessible readiness progress indicators.
- Added a visible, keyboard-accessible command-palette launcher with a platform-specific shortcut hint.
- Made library expansion buttons keyboard accessible and connected their expanded state to the corresponding content.
- Added labeled search, whitespace-tolerant queries, a clear-search recovery state, and guidance when an analysis or system boundary is missing.
- Kept expanded library cards from stretching neighboring cards. Improved grid sizing, sidebar scrolling, and compact header spacing.

## Verification

- Production frontend build: passed. Vite still reports large-chunk and mixed Tauri import warnings.
- Style token lint: passed.
- Existing Vitest suite: 80 files, 1,660 tests passed.
- Browser: inspected empty and populated home screens, dark and light themes, and 1440, 1080, and 768-pixel widths.
- Browser: confirmed no horizontal overflow on home/library at checked compact widths.
- Browser: opened the command palette using its new button and dismissed it with Escape.
- Browser: created a blank analysis and a reference analysis in isolated automation sessions.
- Browser: searched for `  gateway  `, used Tab and Enter to expand its result, checked unmatched search feedback, and cleared the query.
- Browser: checked missing-boundary guidance and confirmed no uncaught browser errors in the main verification session.
- Compact header: verified the sidebar toggle ends at x=247 and the title starts at x=256.

This is frontend verification. The native Tauri package, external AI providers, and advanced assurance workflows were not rebuilt or exhaustively exercised.

## Screenshots

- [Empty home, dark, 1440 × 900](home-dark.png)
- [Empty home, light, 1440 × 900](home-light.png)
- [Compact home, light, 768 × 800](home-compact.png)
- [Library with an expanded template, dark, 1440 × 900](library-dark.png)
