# oxTARA brand assets

## The mark

An angular shield carrying two horns and a `T`, both cut as negative space, drawn on a
24x24 grid.

- Shield: flat top edge (y=3), straight parallel sides (x=4 and x=20) descending to
  y=12.5, then two chamfers meeting at a centered point (12, 21.5).
- Horns: two mirrored sweeps below the top edge, each curving inward from the shoulder
  (6.2, 4.4) / (17.8, 4.4) to a tip that tapers toward the centre. They carry the `ox`
  in the name. Checked down to 16px — the smallest size in use, the browser-tab
  favicon — where they soften to two angled notches but still read as horns.
- `T`: horizontal bar from x=7.8 to x=16.2, y=9.2 to y=11.4. Vertical stem from x=10.7
  to x=13.3, descending to y=16.3 and terminating in a chevron at (12, 17.6) that echoes
  the shield's point.
- Rendered as one filled path with `fill-rule="evenodd"` — the horns and the `T` are
  holes in the shield, not separate shapes. No strokes, so the mark scales without
  stroke-width compensation and rasterizes identically at every size.

## Files

| File | Use |
|---|---|
| `oxtara-mark.svg` | Monochrome, inherits `currentColor`. In-app and favicon. |
| `oxtara-mark-color.svg` | Gradient. App-icon master and standalone placements. |
| `oxtara-lockup.svg` | Mark + `oxTARA` wordmark. Design reference for the sidebar. |
| `oxtara-lockup-full.svg` | Mark + wordmark + descriptor. Report cover and splash. |
| `oxtara-icon-1024.svg` | The app-icon artwork: glyph on a rounded-rect field. |
| `oxtara-icon-1024.png` | Generated from the SVG. The app-icon master — see below. |

`oxtara-mark.svg`, `oxtara-lockup.svg` and `oxtara-lockup-full.svg` use
`fill="currentColor"`, so they inherit color from their embedding context. Opened
directly in a browser with no inherited color they render solid black — that is
expected, not a defect. Use `oxtara-mark-color.svg` to see the brand gradient
standalone.

`oxtara-icon-1024.svg` is the app-icon artwork built from this mark, on a rounded-rect
field. `oxtara-icon-1024.png` is rasterized from it and is the master used to generate
the platform icon set in `src-tauri/icons/` (see Regenerating the app icons, below).

The app does not load these files at runtime. The in-app mark is `IconOxTaraMark` in
`src/components/icons.tsx` — the same path, inlined — and the sidebar and report cover
set the `oxTARA` wordmark in Inter rather than embedding a lockup. Change the path here
and change it there too.

## Colors

Gradient: `#DBC87A` to `#A18A3C`, along the mark's diagonal.
App-icon field: `#0f0f0f` to `#1c1c1c`, vertical.

Both are steps of the accent gold the app itself uses (`--accent: #c8b560`
in `src/styles/tokens.css`), on the same warm near-black the app's surfaces
sit on. The palette is shared with oxfuzz so the two products read as one
line — change it here and change it there.

## Regenerating the app icons

The 1024px master is rasterized from `oxtara-icon-1024.svg`. Use the first tool
available:

```bash
rsvg-convert -w 1024 -h 1024 brand/oxtara-icon-1024.svg -o brand/oxtara-icon-1024.png
# or
magick -background none brand/oxtara-icon-1024.svg -resize 1024x1024 brand/oxtara-icon-1024.png
# or
inkscape brand/oxtara-icon-1024.svg -w 1024 -h 1024 -o brand/oxtara-icon-1024.png
# or, on macOS with no other tool installed
qlmanage -t -s 1024 -o brand brand/oxtara-icon-1024.svg && mv brand/oxtara-icon-1024.svg.png brand/oxtara-icon-1024.png
```

Then generate the platform set:

```bash
npx tauri icon brand/oxtara-icon-1024.png
```

This writes `src-tauri/icons/`. Record which tool you used in the commit message so
the set stays reproducible.

## Regenerating the web icons

`public/` carries its own copies, referenced from `index.html`. The `.ico` is taken
from the set `tauri icon` just generated rather than built separately, so the two stay
in sync:

```bash
cp brand/oxtara-mark-color.svg public/favicon.svg
sips -z 180 180 brand/oxtara-icon-1024.png --out public/apple-touch-icon.png
sips -z 192 192 brand/oxtara-icon-1024.png --out public/icon-192.png
sips -z 512 512 brand/oxtara-icon-1024.png --out public/icon-512.png
cp src-tauri/icons/icon.ico public/favicon.ico
```

(On Linux, substitute `magick brand/oxtara-icon-1024.png -resize NxN public/<name>.png`
for each `sips` call.)
