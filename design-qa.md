# oxTARA Shield-and-Spear Brand — Final Design QA

## Comparison target

- Source visual truth: `docs/superpowers/qa/2026-08-28-brand-shield-spear/source-selected-option-1.png`
- Normalized source: `docs/superpowers/qa/2026-08-28-brand-shield-spear/source-normalized-512.png`
- Web implementation: `docs/superpowers/qa/2026-08-28-brand-shield-spear/implementation-public-512.png`
- Packaged macOS implementation: `docs/superpowers/qa/2026-08-28-brand-shield-spear/implementation-packaged-macos-512.png`
- Full comparison: `docs/superpowers/qa/2026-08-28-brand-shield-spear/comparison-full-source-public-packaged.png`
- Focused small-size comparison: `docs/superpowers/qa/2026-08-28-brand-shield-spear/comparison-focused-16-32-64-128.png`
- Lockup correction history: `docs/superpowers/qa/2026-08-28-brand-shield-spear/comparison-history-pass1-lockup-artifact.png` and `docs/superpowers/qa/2026-08-28-brand-shield-spear/comparison-history-pass2-lockups-clean.png`

## Matched state, viewport, and normalization

The selected source is a 1254 x 1254 PNG. It was proportionally normalized to a
512 x 512 comparison cell. The web implementation is the actual generated
`public/icon-512.png`; the packaged implementation is the 512 x 512 representation
extracted from the rebuilt application's
`oxTARA.app/Contents/Resources/icon.icns`. The 1584 x 512 full comparison places the
normalized source, web export, and packaged macOS export left-to-right, separated by
24-pixel neutral dividers. All three cells have equal pixel dimensions and a 1:1
comparison density.

The focused 512 x 272 comparison evaluates 16, 32, 64, and 128 pixel states. The top
row contains source-derived targets and the bottom row contains the corresponding
representations extracted from the packaged `.icns`. Each sample is nearest-neighbor
enlarged to 128 x 128 solely for pixel inspection. The real application placements
remain 36 x 36 CSS pixels in the sidebar and 18 x 18 CSS pixels on report covers.

State: approved option 1, gold shield with a centered vertical spear integrated as the
shield's spine, on a charcoal rounded-square field. No text is embedded in the icon.

## Findings

No actionable P0, P1, or P2 visual mismatch remains.

- Image quality and asset fidelity: the shield silhouette, central spear, gold material,
  charcoal field, rounded corners, highlights, and shadows survive both web and
  packaged-macOS generation. There are no transparency halos, accidental crops,
  stretched regions, substituted drawings, or old bull fragments in the final assets.
- Small-size clarity: the 16-pixel state is necessarily simplified by raster density but
  still reads as a centered gold spear/shield mark. The 32-, 64-, and 128-pixel states
  retain the shield opening, spear point, spine, and bottom tip without merging into a
  medal or ribbon silhouette.
- Spacing and layout rhythm: the mark remains centered with stable internal clearance
  and balanced top/bottom weight. The generated field fits the existing square sidebar
  and report slots without additional cropping or padding changes.
- Colors and visual tokens: bronze shadows, saturated mid-gold, pale-gold highlights,
  and the near-black field match the selected source. The accompanying wordmark keeps
  the established oxTARA product gold, dark, and light variants.
- Fonts and typography: the icon contains no typography. The three lockups preserve the
  already approved oxTARA wordmark geometry, scale, and color treatments; no font or
  copy change was introduced.
- Copy and content: the mark contains no text. Existing in-app `oxTARA`, `Security
  workbench`, and report-cover copy remain unchanged and are not baked into the raster
  asset.
- Runtime and package binding: `IconOxTaraMark` loads `/icon-192.png`, and the rebuilt
  macOS `Info.plist` names `icon.icns`. The source and bundled `.icns` hashes match
  exactly, confirming that the rebuilt app contains the new platform icon set.

## Comparison history

- Pass 1 — P2 lockup artifact: the first composed light, dark, and gold lockups retained
  a narrow portion of the previous bull horn above the `oxTARA` wordmark. Evidence is
  recorded in `comparison-history-pass1-lockup-artifact.png`.
- Fix: the lockups were recomposed from the selected shield-and-spear master while
  isolating only the wordmark's vertical content band from the approved prior lockups.
  This removed all bull pixels without clipping or redrawing the wordmark.
- Pass 2: `comparison-history-pass2-lockups-clean.png` shows all three corrected lockups
  on their intended light/dark backgrounds. The full icon comparison and focused
  small-size comparison were then inspected at original resolution. No further
  P0/P1/P2 issue was found.

## Interaction and residual test coverage

The logo itself has no interaction state. Expanded and collapsed sidebar placements
share the same 36-pixel `IconOxTaraMark`; the report cover uses the same implementation
at 18 pixels. A native in-window screenshot attempt was unavailable because the local
Computer Use pipe did not start, so the QA used the actual runtime web asset and the
icon extracted from the signed application bundle rather than a simulated UI capture.
This is a residual capture gap, not an asset-fidelity gap.

## Evidence integrity

- Selected source SHA-256: `2240af0e47c390eee0fdf2084518083fce0970f7b61551ed6f397d01aae9766a`
- Full comparison SHA-256: `96b519c5d2709be78b16ea13e074482abf56771fd7a43978fcce56619f68b2aa`
- Focused comparison SHA-256: `6bbf41e6fef7a552bdb58958614996e745931f5aeac1179fd27c0177eba3140f`
- Clean lockup evidence SHA-256: `6297fd1b62db6fb2a09964528999ef99366935636ca8ca218f3fac7ce5e7ecd8`
- Platform `.icns` and bundled `.icns` SHA-256:
  `5e0074323aee29d240eaea141175bc32af9a700c773776cd9c5e42670046b669`

final result: passed
