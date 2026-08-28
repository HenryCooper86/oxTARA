# oxTARA brand assets

The current product identity uses a forward-facing geometric bull derived from the
Charging Bull reference. The gold bull icon and gold `oxTARA` lockup are the active
brand direction; the earlier shield/T artwork remains below as legacy source material.

## Legacy shield/T mark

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
| `oxtara-bull-icon-1024-v2.png` | Current 1024px bull app-icon master. |
| `oxtara-bull-lockup-v2-light.png` | Bull lockup with a dark wordmark for light surfaces. |
| `oxtara-bull-lockup-v2-dark.png` | Bull lockup with a light wordmark for dark surfaces. |
| `oxtara-bull-lockup-v3-gold.png` | Approved all-gold bull + `oxTARA` lockup. |

`oxtara-mark.svg`, `oxtara-lockup.svg` and `oxtara-lockup-full.svg` use
`fill="currentColor"`, so they inherit color from their embedding context. Opened
directly in a browser with no inherited color they render solid black — that is
expected, not a defect. Use `oxtara-mark-color.svg` to see the brand gradient
standalone.

`oxtara-bull-icon-1024-v2.png` is the current master used to generate the platform icon
set in `src-tauri/icons/` (see Regenerating the app icons, below). The earlier
`oxtara-icon-1024.svg` and `oxtara-icon-1024.png` pair is retained for brand history.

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

Generate the platform set directly from the approved 1024px bull master:

```bash
npx tauri icon brand/oxtara-bull-icon-1024-v2.png
```

This writes `src-tauri/icons/`. Record which tool you used in the commit message so
the set stays reproducible.

## Regenerating the web icons

`public/` carries its own copies, referenced from `index.html`. The `.ico` is taken
from the set `tauri icon` just generated rather than built separately, so the two stay
in sync:

```bash
sips -z 180 180 brand/oxtara-bull-icon-1024-v2.png --out public/apple-touch-icon.png
sips -z 192 192 brand/oxtara-bull-icon-1024-v2.png --out public/icon-192.png
sips -z 512 512 brand/oxtara-bull-icon-1024-v2.png --out public/icon-512.png
cp src-tauri/icons/icon.ico public/favicon.ico
```

(On Linux, substitute `magick brand/oxtara-bull-icon-1024-v2.png -resize NxN public/<name>.png`
for each `sips` call.) `index.html` uses `icon-192.png` as the primary browser icon;
`favicon.ico` remains the compatibility fallback.
