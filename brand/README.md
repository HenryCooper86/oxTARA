# oxTARA brand assets

The current product identity is a gold shield with a sight at its centre: a ring,
four ticks and a centre dot, drawn as a thin line so it matches the oxfuzz and
oxAudit marks. It stays legible at application-icon and navigation sizes. The earlier
shield-and-spear, bull and shield/T artwork remain below as brand-history source
material.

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
| `oxtara-shield-sight-icon-1024-v1.svg` | Current app-icon artwork: the shield-sight glyph on a charcoal rounded-square field. |
| `oxtara-shield-sight-icon-1024-v1.png` | Rendered from the SVG at 1024px. The app-icon master — see below. |
| `oxtara-shield-spear-icon-1024-v1.png` | Previous shield-and-spear app-icon master, retained for brand history. |
| `oxtara-shield-spear-lockup-v1-light.png` | Shield-and-spear lockup with a dark wordmark for light surfaces. |
| `oxtara-shield-spear-lockup-v1-dark.png` | Shield-and-spear lockup with a light wordmark for dark surfaces. |
| `oxtara-shield-spear-lockup-v1-gold.png` | Shield-and-spear lockup with the approved gold wordmark. |
| `oxtara-bull-icon-1024-v2.png` | Previous bull app-icon master, retained for brand history. |
| `oxtara-bull-lockup-v2-light.png` | Previous bull lockup for light surfaces. |
| `oxtara-bull-lockup-v2-dark.png` | Previous bull lockup for dark surfaces. |
| `oxtara-bull-lockup-v3-gold.png` | Previous all-gold bull lockup. |

`oxtara-mark.svg`, `oxtara-lockup.svg` and `oxtara-lockup-full.svg` use
`fill="currentColor"`, so they inherit color from their embedding context. Opened
directly in a browser with no inherited color they render solid black — that is
expected, not a defect. Use `oxtara-mark-color.svg` to see the brand gradient
standalone.

`oxtara-shield-sight-icon-1024-v1.png` is the current master used to generate the
platform icon set in `src-tauri/icons/` (see Regenerating the app icons, below). It is
rendered from `oxtara-shield-sight-icon-1024-v1.svg` at 1024px with a transparent
background outside the rounded field. `oxtara-mark.svg`, `oxtara-mark-color.svg`, both
lockups and `public/favicon.svg` carry the same glyph.

The in-app `IconOxTaraMark` component in `src/components/icons.tsx` loads
`public/icon-192.png`; regenerating the web icons therefore updates the mark used in
the sidebar and other runtime placements. The lockup files are presentation and
report-cover assets.

## Colors

The mark is flat product gold (`#C8B560`, the same `--accent: #c8b560` used in
`src/styles/tokens.css`) on a near-black field (`#141414`). The monochrome mark and
lockups use `currentColor`.

## Regenerating the app icons

Generate the platform set directly from the 1024px shield-sight master:

```bash
npx tauri icon brand/oxtara-shield-sight-icon-1024-v1.png
```

This writes `src-tauri/icons/`. Record which tool you used in the commit message so
the set stays reproducible.

## Regenerating the web icons

`public/` carries its own copies, referenced from `index.html`. The `.ico` is taken
from the set `tauri icon` just generated rather than built separately, so the two stay
in sync:

```bash
sips -z 180 180 brand/oxtara-shield-sight-icon-1024-v1.png --out public/apple-touch-icon.png
sips -z 192 192 brand/oxtara-shield-sight-icon-1024-v1.png --out public/icon-192.png
sips -z 512 512 brand/oxtara-shield-sight-icon-1024-v1.png --out public/icon-512.png
cp src-tauri/icons/icon.ico public/favicon.ico
```

(On Linux, substitute
`magick brand/oxtara-shield-sight-icon-1024-v1.png -resize NxN public/<name>.png` for
each `sips` call.) `index.html` uses `icon-192.png` as the primary browser icon;
`favicon.ico` remains the compatibility fallback.
