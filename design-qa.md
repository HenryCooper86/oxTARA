# Canvas Grid Viewport Fix — Design QA

## Comparison target

- Source visual truth: `docs/superpowers/qa/2026-08-26-canvas-grid-fix/reported-defect.png`
- Rendered implementation: `docs/superpowers/qa/2026-08-26-canvas-grid-fix/implementation-full.png`
- Focused canvas crop: `docs/superpowers/qa/2026-08-26-canvas-grid-fix/implementation-canvas.png`
- Combined before/after input: `docs/superpowers/qa/2026-08-26-canvas-grid-fix/before-after-comparison.png`

## Viewport and state

- Reported source: 2240 × 1672 px annotated canvas capture at 64% zoom.
- Native implementation: 1228 × 768 px full-window capture; focused canvas crop is 788 × 447 px at 64% zoom.
- Computer Use does not expose a browser `deviceScaleFactor` or CSS-pixel measurement for the native WebView, so no density assumption was used. Both sides were scaled proportionally and centered in equal 1000 × 700 comparison panels.
- State: light theme, System lens, Design mode, Add rail open, inspector closed, 64% zoom.
- The live project had one additional analyst-created element and trust zone compared with the reported screenshot. The QA judgment is deliberately limited to the reported grid/viewport defect; model-content differences were not treated as visual drift and user data was not modified for the comparison.

## Evidence

The combined image contains the actual reported screenshot on the left and the post-fix native canvas on the right. It shows the relevant full canvas region at a readable size. The focused implementation crop is the detail comparison; another crop was unnecessary because grid continuity, grid pitch, viewport edges, model placement, and the fixed zoom controls are all visible there.

## Findings

### P0 — blocking

None.

### P1 — major

None remaining.

### P2 — material

- Fixed: the grid was a child of the transformed 1000 × 500 model world. Fit zoom scaled that world to 64%, so the grid stopped at a smaller rectangle while the rest of the canvas was blank. The grid now fills the viewport as a sibling behind the transformed model world, and its background origin and major/minor pitch follow the active pan and zoom values.

### Required fidelity surfaces

- Fonts and typography: unchanged; node, flow, boundary, and zoom-control typography retains the existing oxTARA hierarchy and truncation behavior.
- Spacing and layout rhythm: corrected; the visual work surface now reaches every canvas edge instead of exposing a content-sized inner rectangle.
- Colors and tokens: unchanged; the grid continues to use the existing strong/soft canvas-grid tokens and opacity.
- Image quality and assets: no product imagery or new assets were introduced. Existing Phosphor controls remain sharp and fixed-size outside the transformed world.
- Copy and content: unchanged. The correction affects only canvas rendering and background interaction geometry.

## Comparison history

1. Reported state — P2: at 64% zoom, the grid visibly ended at the scaled model-world bounds, leaving a large blank area inside the canvas.
2. Post-fix state — passed: the 64% grid covers the full native canvas, retains consistent line spacing, and has no visible internal world boundary. The model world and viewport controls remain independently positioned.

## Verification

- Regression test proves the grid renders before the transformed world and derives its origin and pitch from `{ x, y, k }`.
- `npm run test:run`: 60 files, 1265 tests passed.
- `npm run lint:styles`: passed.
- `npm run build`: passed.
- `cargo test --manifest-path src-tauri/Cargo.toml`: 13 tests passed.
- `npm run tauri -- build`: macOS app and DMG generated.

final result: passed
