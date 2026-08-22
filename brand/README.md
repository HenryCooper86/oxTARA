# Tara brand assets

## The mark

An angular shield with a negative-space `T`, drawn on a 24x24 grid.

- Shield: flat top edge (y=3), straight parallel sides (x=4 and x=20) descending to
  y=12.5, then two chamfers meeting at a centered point (12, 21.5).
- `T`: horizontal bar from x=7.5 to x=16.5, y=7 to y=9.5. Vertical stem from x=10.75
  to x=13.25, descending to y=16.5 and terminating in a 1.4-unit chevron at (12, 17.9)
  that echoes the shield's point.
- Rendered as one filled path with `fill-rule="evenodd"`. No strokes — the mark scales
  without stroke-width compensation and rasterizes identically at every size.

## Files

| File | Use |
|---|---|
| `tara-mark.svg` | Monochrome, inherits `currentColor`. In-app and favicon. |
| `tara-mark-color.svg` | Gradient. App-icon master and standalone placements. |
| `tara-lockup.svg` | Mark + `TARA` wordmark. Design reference for the sidebar. |
| `tara-lockup-full.svg` | Mark + wordmark + descriptor. Report cover and splash. |
| `tara-icon-1024.svg` | The app-icon artwork: glyph on a rounded-rect field. |
| `tara-icon-1024.png` | Generated from the SVG. The app-icon master — see below. |

`tara-mark.svg`, `tara-lockup.svg` and `tara-lockup-full.svg` use `fill="currentColor"`,
so they inherit color from their embedding context. Opened directly in a browser with
no inherited color they render solid black — that is expected, not a defect. Use
`tara-mark-color.svg` to see the brand gradient standalone.

`tara-icon-1024.svg` is the app-icon artwork built from this mark, on a rounded-rect
field. `tara-icon-1024.png` is rasterized from it and is the master used to generate the
platform icon set in `src-tauri/icons/` (see Regenerating the app icons, below).

## Colors

Gradient: `#5FD3C6` to `#2A8C88`, along the mark's diagonal.
App-icon field: `#0E1A22` to `#152A32`, vertical.

## Regenerating the app icons

The 1024px master is rasterized from `tara-icon-1024.svg`. Use the first tool
available:

```bash
rsvg-convert -w 1024 -h 1024 brand/tara-icon-1024.svg -o brand/tara-icon-1024.png
# or
magick -background none brand/tara-icon-1024.svg -resize 1024x1024 brand/tara-icon-1024.png
# or
inkscape brand/tara-icon-1024.svg -w 1024 -h 1024 -o brand/tara-icon-1024.png
# or, on macOS with no other tool installed
qlmanage -t -s 1024 -o brand brand/tara-icon-1024.svg && mv brand/tara-icon-1024.svg.png brand/tara-icon-1024.png
```

Then generate the platform set:

```bash
npx tauri icon brand/tara-icon-1024.png
```

This writes `src-tauri/icons/`. Record which tool you used in the commit message so
the set stays reproducible.
