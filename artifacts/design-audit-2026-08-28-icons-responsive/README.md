# Icons and responsive canvas design audit

## Approved direction

The August 28 screenshots identify three related presentation problems in the existing oxTARA workbench:

1. Sidebar destinations use low-specificity or generic symbols. Replace them with a coherent Phosphor set whose meaning matches each workspace, while preserving text labels, keyboard order, and the current active-state treatment.
2. Architecture stencils and canvas nodes choose icons only from `ElementKind`, so every process/ECU looks like a car. Resolve known automotive component names to semantic icons, share the resolver across the stencil palette, outline, inspector, and canvas nodes, and retain a kind-based fallback for custom names.
3. The TARA Canvas command bar remains a single row until the viewport is already narrow. Group lens navigation separately from search, saved views, and canvas actions; switch to two stable rows at medium desktop widths; then compact labels progressively at the existing narrow breakpoints.

## Constraints

- Reuse `@phosphor-icons/react`; do not draw replacement SVGs.
- Keep icons decorative because every navigation and architecture object retains a visible or programmatic text label.
- Do not add an icon field to the persisted project schema.
- Preserve command-bar DOM order and keyboard behavior.
- Do not hide primary canvas actions merely to make the toolbar fit.

## Source evidence

- `01-sidebar-icons.png` — sidebar icon clarity and hierarchy.
- `02-canvas-stencil-icons.png` — repeated car symbols in the architecture palette.
- `03-small-window-cramping.png` — command-bar crowding at the smaller desktop size.

## Implementation verification

- `04-implemented-canvas.png` — rebuilt Tauri app with semantic stencil/node icons and a two-row medium-width command bar.
- `05-implemented-sidebar.png` — rebuilt Tauri app with the replacement workspace icon set.
- `06-small-window-comparison.png` — original cramped toolbar beside the rebuilt medium-width layout.
- `07-sidebar-comparison.png` — original sidebar beside the rebuilt semantic icon treatment.

The comparison confirms that the canvas controls no longer overlap at the inspected smaller window size and that the visible architecture stencils no longer repeat the car symbol.
