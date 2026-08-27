# Unified TARA Canvas Phase 2A — Design QA

## Comparison target

- Approved visual source: `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png`
- Previous accepted native checkpoint (`d466519`): `docs/superpowers/qa/2026-08-26-canvas-grid-fix/implementation-full.png`
- Packaged implementation: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/native-desktop-central-gateway-selected.png`
- Required combined comparison: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/combined-source-vs-native-1319x768.png`
- Previous-versus-current combined comparison: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/combined-previous-vs-current-1228x768.png`
- Responsive implementation capture: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/native-medium-central-gateway-selected.png`

## Viewport and state

The combined artifact places the approved source on the left and the packaged native implementation on the right. The source was top-aligned, aspect-cropped, and resized into a 1319 × 768 cell; the native capture is an unscaled 1319 × 768 cell. Both show the System / Design command-deck state with the central gateway selected and the add/inspector work surfaces visible. An 8 px divider makes the combined image 2646 × 768 without changing either comparison cell.

The second native capture exercises the restored 1228 × 768 window. At both native sizes, persistent controls remain contained and usable. The model world can extend beyond the medium viewport at 100% zoom by design; pan, zoom, and fit remain available, and the add rail and inspector do not collide.

The previous-checkpoint comparison uses two exact 1228 × 768 native cells separated by an 8 px divider. The accepted `d466519` capture is on the left and the current packaged app is on the right. Both are light-theme System / Design views with the Add rail open, inspector closed, and the complete model visible. Exact selection, zoom, and reference content could not be matched without manufacturing state: the accepted capture has no selection, five elements, two warnings, and 64% zoom; the restored current reference has Braking ECU selected, four elements, one warning, and fits at 100% in the wider responsive canvas. Those differences are disclosed content/state differences and were excluded from regression judgments.

## Combined visual judgment

No P0, P1, or P2 visual defect was found.

- Spacing and hierarchy: the native command deck retains a regular compact rhythm, clear canvas priority, and contained rail/inspector surfaces. No persistent control overlaps or clips.
- Typography: bundled Tara Sans/Mono preserves a readable hierarchy and compact metadata treatment. Long node names truncate intentionally in the canvas while their accessible names and inspector content remain available.
- Colors and tokens: the warm neutral work surface, gold selection treatment, and blue trust-zone treatment are coherent and visibly distinct.
- Selected, locked, and focus states: the selected gateway has a high-contrast outline and connection handle; the locked state adds an accessible locked description and status; menus, modals, and their focused rows expose focus through the native accessibility tree and visible treatment.
- Menus and dialogs: empty-canvas and object menus, add/connect/external-paste/removal surfaces, and their actions stay inside the application window at the checked sizes.
- Image and icon quality: no raster product imagery is required on these Phase 2A surfaces. Controls use the central Phosphor-backed icon family and render cleanly.
- Copy: labels, status announcements, validation text, and removal consequences are concise and specific.

The source visual describes a broader command deck with saved views, minimap, threat/weakness/harm/control objects, traceability, and richer linked-asset inspection. Those capabilities belong to later approved phases and are not treated as Phase 2A regressions. The source also uses blue handles and floating quick actions where the native product uses its established gold selection and dedicated connect handle; the native treatment remains legible and consistent with the existing design system.

## Previous accepted checkpoint judgment

The combined previous-versus-current artifact itself was inspected at original resolution. No P0, P1, or P2 regression was found.

- Layout and responsiveness: the current responsive shell collapses the full application sidebar into its icon rail at this width, giving the expanded Add rail and canvas more working space. Persistent navigation, commands, canvas controls, messages, and status remain visible; nothing overlaps or clips.
- Canvas and state legibility: the current fitted model is materially larger and easier to scan. The gold Braking ECU selection outline and connection handle remain distinct from the blue trust boundary. Both captures retain a full-viewport grid without the earlier internal grid edge.
- Typography, colors, icons, and surfaces: Tara typography, warm neutrals, trust-boundary colors, Phosphor-backed icons, borders, and compact control styling remain visually consistent with the accepted checkpoint.
- Content and image quality: the only model/message-count changes are the disclosed reference-state differences. Neither capture depends on raster product imagery, and no asset degradation or approximation was introduced.

The full native views keep all relevant text and control detail readable, so a focused crop would duplicate the evidence rather than reveal a hidden fidelity surface.

## Interaction, accessibility, and responsive evidence

The packaged macOS app was exercised with Computer Use against the restored reference project. Native observations cover add modal and keyboard entry, empty/object context menus, picker connection and a real pointer connection drag, incompatible-target feedback, leaf and impacted removal, copy/paste/duplicate, external JSON preview, lock/nudge, mixed-selection rejection, focus restoration, undo/redo announcements, autosave, focus mode, Analyze-mode regression, desktop/medium responsive states, and the documented Enter/F/Shift+F canvas shortcuts.

For the added shortcut evidence, Right Arrow moved focus from selected Central gateway to unselected Braking ECU without moving selection; Enter then selected Braking ECU and updated both the live selected-element announcement and inspector. `F` framed the selected Braking ECU at 100%. `Shift+F` framed the complete four-element model at 70% with the inspector open, preserving the Braking ECU selection. With the inspector closed and therefore a wider canvas, `Shift+F` fit the complete model at the 100% maximum while preserving the same selection.

Computer Use could not synthesize WebView Shift+click, HTML5 rail drag, rail double-click, or an element-only multi-selection group seed. Those live gestures are not claimed as observed. Group/collapse/crossing-flow/ungroup behavior, stale-impact dispatch, and the unexercised shortcut branches are instead covered by the passing production-boundary suites (`ArchitectureCanvas.test.tsx`, `tara-canvas-groups.test.ts`, `shortcuts.test.ts`, and `Architecture.test.tsx`). The final post-fix JavaScript run passed 70 files / 1,502 tests.

The final review-fix interaction pass used normal packaged-app command paths and Undo to shape the otherwise unavailable element-only locked selection. The temporary state was restored before the final captures. The pristine capture project showed its original four elements, three flows, and two boundaries with all changes saved.

## Artifacts

- `combined-source-vs-native-1319x768.png` — required single side-by-side QA input, source left and native right.
- `combined-previous-vs-current-1228x768.png` — previous accepted checkpoint left and current packaged app right, in exact 1228 × 768 cells.
- `source-reference-normalized-1319x768.png` — normalized approved source cell used by the combined artifact.
- `native-desktop-central-gateway-selected.png` — maximized packaged app, 1319 × 768.
- `native-medium-central-gateway-selected.png` — restored packaged app, 1228 × 768.
- `native-current-matched-1228x768.png` — current inspector-closed/full-model-fit state used by the previous-checkpoint comparison.

## Final review-fix verification

The post-fix packaged app directly exposed the new and corrected interaction states:

- The selected-object context menu contains a labeled `Group` row. With one selected element it is disabled and exposes the actionable reason `Select at least two architecture elements to create a visual group.`
- The trust-boundary inspector exposes four named keyboard size controls. Increasing Vehicle perimeter width changed the displayed geometry from 456 to 476, announced `Trust boundary geometry updated`, and created one undoable edit. With the boundary locked, the same control left geometry unchanged and announced `Unlock 1 position before replacing trust boundaries.` Both temporary commands were undone.
- With four authoritative selected elements and Central gateway locked, all six Align and both Distribute actions were disabled. Each exposed, and the canvas visibly rendered, `Unlock 1 position before aligning or distributing this selection.` The temporary flow/boundary removals and lock were restored by eight Undo commands before capture.

The final artifacts were rebuilt from the final signed package and decoded successfully as genuine RGB PNGs:

- `combined-source-vs-native-1319x768.png` — 2646 × 768, SHA-256 `e16f273344652d67153ea3107d761152b7ad2f7532f6db0bbfda90575f564bfd`.
- `source-reference-normalized-1319x768.png` — 1319 × 768, SHA-256 `e19f7c2478a1f2c87a81b2debf248be26f516d9f31f5f4cc29fde52e67acc9d0`.
- `native-desktop-central-gateway-selected.png` — 1319 × 768, SHA-256 `e78012d2c81d4e88a489459433c94c6d526a8f4ce5c97c45142589c0c271fe39`.
- `native-medium-central-gateway-selected.png` — 1228 × 768, SHA-256 `5fe0ea1c98d25cc4375e43f370c43721c66b906e9477d8d8dd1df6934421b29a`.
- `combined-previous-vs-current-1228x768.png` — 2464 × 768, SHA-256 `2a92b04c2d31aec442b1710c3060cbfda7c07ecf01f55f16d23fe7b72ff3260e`.
- `native-current-matched-1228x768.png` — 1228 × 768, SHA-256 `32dd477e55dedc6e8a99bc4abec1223c041f9594c514ac12b67dc28b27a17ab8`.

Both combined images were inspected at original resolution after their final rebuild. The central selected-object state, inspector/rail containment, responsive icon-rail state, full-model fit, focus/selection contrast, typography, grid, messages, and status surfaces remain legible and coherent. No P0, P1, or P2 visual regression was found.

final result: passed
