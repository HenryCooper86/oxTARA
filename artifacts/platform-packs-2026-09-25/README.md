# Vendor platform packs — delivery evidence (2026-09-25)

Increment: `docs/superpowers/specs/2026-09-25-platform-packs-design.md`. First increment of the
Horizon Robotics / D-Robotics integration direction: vendor platform templates as explicit
Threat library content, never as automatic suggestions.

## Browser verification (reference TARA, dev server localhost:1420)

1. Threat library → **Platform packs** tab renders the honesty note ("added explicitly — they
   never feed automatic suggestions"), both vendor sections and the **4 templates** pill
   (`platform-packs-tab.png`).
2. Expanded **Horizon Journey ADAS platform**: "3 damage scenario(s) · 4 threat scenario(s)",
   all four threats with STRIDE pills and attack path / mitigation counts; the raw `{A}`
   placeholder shows in the collapsed-card text exactly as the built-in asset templates do
   (it is filled with the asset name on insert — pre-existing display behaviour, unchanged).
3. **Add to project** against the Zonal E/E platform item → toast
   `"Horizon Journey ADAS platform" added as an asset`; the Analysis view lists
   **AS-002 Horizon Journey ADAS platform** with all four security properties and
   **3 damage · 4 threat scenarios** (`asset-added-to-analysis.png`). The Reports badge moved
   1 → 2 priority risks — the templated feasibility ratings flow through the risk matrix like
   any analyst-entered path; they remain editable defaults.
4. Search **"RDK"** in the Platform packs tab → pill reads **2 templates**, only the D-Robotics
   section remains.

Placement rule is unit-pinned: no platform template resolves through `templateFor` (the
automatic matcher behind suggestions and the offline assistant), and platform names are absent
from `ASSET_TEMPLATES`. Every rated platform path (23 paths × 5 metrics) is fingerprinted
(`fp1-96c7ed1836ebd52b`) with one anchor literal pinned per pack; the catalog's invariants
(range, non-flat tuples, no `equipment: 5` on physical vectors, remote-vs-physical equipment
ordering) are mirrored for the platform file.

Environment notes, honestly: the in-app browser's Playwright-level clicks stalled on the
dashboard cards (actionability never settled; forced clicks too), so navigation clicks were
dispatched from page context — the app itself ran normally. The browser profile carried the
three analyses persisted by the 2026-09-22 QA session, reused here as the reference project.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **116 files / 2,126 tests passed**
(11 new) · `npm run build` · `cargo test` (16 passed).
