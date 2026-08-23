# Phase 2 Migration Map

**This file is the binding contract for the Phase 2 visual overhaul.** It is the
authoritative legacy-token → design-token mapping that every later task in this phase
(Tasks 2 through 12) applies exactly as written, instead of re-deriving it. Do not
improvise a mapping: if a color, font size, or radius appears in the codebase with no
entry below, **stop and report it — do not guess.**

Originally copied from the "Migration Map" section of
`docs/superpowers/plans/2026-08-23-phase-2-visual-overhaul.md`. **This file is no longer a
verbatim copy and is not meant to stay one** — it has since been corrected (the accent-handoff
wording, the 27-30px type-scale gap) and extended with mappings the plan never had (the
`--text-print-*` scale, `0` → `--radius-none`) as later tasks resolved open questions the plan
left for them. Where the two differ, **this file is authoritative**; the plan's copy is kept in
sync for discoverability but is a point-in-time snapshot, not the source of truth.

---

## The Migration Map

**This table is the contract.** Every task applies it. Do not improvise a mapping; if a value has no entry here, stop and report.

| Legacy (`styles.css` `:root`) | Replacement | Note |
|---|---|---|
| `--bg` `#070b11` | `var(--surface-canvas)` | the work surface |
| `--bg-2` `#0b1119` | `var(--surface-sunken)` | **deliberate inversion** — see below |
| `--panel` `#111924` | `var(--surface-raised)` | cards |
| `--panel-2` `#172231` | `var(--surface-overlay)` | hover, nested, popovers |
| `--border` `#26364a` | `var(--border-default)` | |
| `--border-soft` `#192536` | `var(--border-subtle)` | |
| `--text` `#edf4fa` | `var(--text-primary)` | |
| `--muted` `#91a1b5` | `var(--text-secondary)` | |
| `--muted-2` `#65758b` | `var(--text-tertiary)` | |
| `--accent` `#2dd4bf` | `var(--accent)` | **see the accent handoff below** |
| `--accent-2` `#22d3ee` | `var(--accent-text)` | brighter cyan: links, inline code |
| `--accent-dim` | `var(--accent-subtle)` | |
| `--danger` `#f87171` | `var(--status-danger-fg)` | |
| `--warn` `#fbbf24` | `var(--status-warning-fg)` | |
| `--ok` `#34d399` | `var(--status-success-fg)` | |
| `--r-none` … `--r-critical` | `var(--risk-*-fg)` | one-to-one by name |
| `--radius` `10px` | `var(--radius-lg)` (12px) | |
| `--shadow` | `var(--elev-2)` | |
| `--mono` | `var(--font-mono)` | activates Tara Mono |

**The accent handoff — read before Tasks 3-7.** Phase 1 named the new accent
`--accent-base`, because a bare `--accent` in the token file would have overridden the
legacy `--accent` that `styles.css` still defines. The legacy `:root` block shadows only
three names — `--accent`, `--accent-2`, `--accent-dim` — so only those three are dual-resolved
during Tasks 3-7 and currently resolve to the **legacy** teal `#2dd4bf` family. Every other
accent-family token (`--accent-hover`, `--accent-active`, `--accent-subtle`, `--accent-border`,
`--accent-text`) has no legacy counterpart and already resolves to its new Phase 2 value —
Tasks 4-7 should expect that, not treat it as a bug.

Write `var(--accent)` anyway. Task 8 deletes the legacy block and renames
`--accent-base` → `--accent` in the same commit, at which point every reference you wrote
silently starts resolving to the new desaturated accent. This is deliberate: it keeps
Tasks 3-7 free of a temporary name they would all have to revisit.

The visible consequence is that the `--accent`/`--accent-2`/`--accent-dim` hues change at
Task 8, not before. That is expected, not a regression.

**The sidebar inversion, stated explicitly.** Today `--bg-2` (sidebar) is *lighter* than `--bg` (canvas). Mapping it to `--surface-sunken` makes it *darker*. This is intentional: it establishes one coherent elevation model — chrome recedes, the work surface sits at mid, content cards rise. It is the most visible single change in the phase. If it looks wrong in Task 4's capture, report it rather than silently remapping.

**Raw literals not in this table.** ~400 of the 887 flagged values are literals written inline, not via a legacy token — notably the light report sheet (`#f8fafc`, `#1c2836`, `#0f766e`…) and the STRIDE/ASIL hues. Map those to the nearest semantic token: report-sheet colors to the light-theme surface/text tokens, STRIDE hues to `--stride-*`, ASIL to `--asil-*`. Where genuinely no token fits, **add one to `tokens.css` in both light blocks** and say so in your report — do not leave a literal.

**The focus-ring literal, resolved (Task 1).** `outline: 2px solid rgba(45, 212, 191, 0.65)` is
one such raw literal. It maps to `var(--border-focus)` — a token that already existed in
`tokens.css` for exactly this purpose (dark `#4dbcb2`, light `#1a7f77`) but had no documented
consumer until this. This changes the ring's precise look slightly (opaque mid-teal vs.
semi-transparent bright teal) but it stays clearly visible and on-brand. Task 9 later made
`--border-focus` the one shared `:focus-visible` rule for every interactive primitive.

### Type scale mapping

31 ad-hoc sizes collapse to nine steps. Round to the nearest step; never invent an intermediate.

| Legacy px | Token |
|---|---|
| 7, 7.5, 8, 8.2, 8.5, 8.8, 9, 9.5 | `var(--text-2xs-size)` (11px) — but see note |
| 10, 10.5, 10.8, 11, 11.5 | `var(--text-2xs-size)` (11px) |
| 12, 12.5 | `var(--text-xs-size)` (12px) |
| 13, 13.5 | `var(--text-sm-size)` (13px) |
| 14, 14.5 | `var(--text-base-size)` (14px) |
| 15, 16, 17 | `var(--text-md-size)` (16px) |
| 18, 19, 20 | `var(--text-lg-size)` (18px) |
| 21, 22, 23 | `var(--text-xl-size)` (22px) |
| 24–30 | `var(--text-2xl-size)` (28px) |
| 31+ | `var(--text-3xl-size)` (36px) |

**The sub-10px problem.** The report sheet uses 7–9.5px extensively. Bumping those to 11px will reflow the printed document. **Task 7 owns this** and handles it as a deliberate re-typesetting of the report, not a blind substitution — the report is the print-facing deliverable and deserves its own pass.

**The sub-10px problem, resolved (Task 7).** A dedicated print type scale, below the 9-step
floor and used only by `report.css`:

| Legacy px | Token |
|---|---|
| 7, 7.5 | `var(--text-print-2xs-size)` (7px) |
| 8, 8.2, 8.5, 8.8 | `var(--text-print-xs-size)` (8px) |
| 9, 9.5 | `var(--text-print-sm-size)` (9px) |
| 10, 10.5, 10.8 | `var(--text-print-base-size)` (10px) |

These four tokens are theme-invariant (dense print type doesn't change with the app's
dark/light toggle) and live in the bare `:root` only, like `--radius-none` below.

### Radius mapping

2, 3, 4, 5 → `--radius-sm` · 6, 7, 8, 9 → `--radius-md` · 10, 11, 12, 13, 14, 18 → `--radius-lg` · 99, 999 → `--radius-full` · `0` → `--radius-none`

**`0`, added (Task 6).** An explicit `border-radius: 0` ("cancel the parent's rounding") is a
real design value, not a mistake, and isn't covered by any of the buckets above — the closest,
`--radius-sm`, is a nonzero default. `--radius-none: 0px` lives in the bare `:root` only
(theme-invariant), the same as the print type scale above.
