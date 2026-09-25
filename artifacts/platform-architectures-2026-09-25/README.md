# Platform architecture starters — delivery evidence (2026-09-25)

Increment: `docs/superpowers/specs/2026-09-25-platform-architectures-design.md`. Second
increment of the Horizon Robotics / D-Robotics direction: complete DFD starting points from
the platform packs, writing the previously-unused `Architecture.template` provenance field.

## Browser verification (fresh analysis "Platform starter check", dev server localhost:1420)

1. Threat library → Platform packs: each pack lists an **Architecture starters** section with
   the honesty note; the Journey card reads **10 elements · 9 flows**, the RDK card
   **8 elements · 9 flows** (`starter-cards-in-library.png`).
2. Applied **RDK robot reference platform** to the fresh analysis (empty diagram — no
   confirmation asked): toast confirms, the card gains the **Current diagram source** pill,
   and TARA Canvas shows the named diagram, synthesized boundary regions, and the inspector
   reading **8 elements · 9 flows** (`rdk-starter-on-canvas.png`). Model messages shows the
   designed honest gap: "Cross-boundary sender is not authenticated — Motion commands can
   generate spoofing threats."
3. Replace guard on a non-empty diagram: applying **Journey-class ADAS domain controller**
   raises the confirmation naming what is replaced; **Cancel** leaves the RDK diagram current
   (pill unchanged); **Apply** again and **OK** replaces it — pill moves to the Journey card,
   canvas inspector reads **10 elements · 9 flows**
   (`j6-starter-on-canvas.png`).

Unit-pinned semantics: `applyArchitectureTemplate` mints fresh ids per apply, resolves all
flow endpoints (a broken name reference throws at apply time), stamps provenance
`{id, name, version}` plus `diagramName`, writes no boundary geometry or positions (canvas
synthesis supplies them), ships no element security profiles, and marks flows authenticated
only over authenticating protocols (mTLS/HTTPS/WebRTC). `validateArchitecture` reports no
errors on either starter; their warnings are the point.

Environment notes, honestly: as in the platform-packs QA, Playwright-level clicks stall on
this app (dialog buttons included), so navigation clicks were dispatched from page context;
the confirmation dialog was driven through the automation JS-dialog API (dismiss then
accept). The browser profile carried the previous session's analyses; the fresh analysis was
created through the real "Start an analysis" dialog.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **116 files / 2,131 tests passed**
(5 new) · `npm run build` · `cargo test` (16 passed).
