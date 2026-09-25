# Device-local control library — delivery evidence (2026-09-25)

Phase 6 of the improvement plan (`docs/superpowers/plans/2026-09-25-improvement-phases.md`),
closing the thrice-deferred cross-project control library.

## Browser verification (dev server localhost:1420)

1. Reference TARA → Analysis → Risk register → **Controls**: every control row gained
   **Save to library** (26 rows on the reference analysis); saving the first ("Deny-by-default
   zonal firewall") toasts confirmation.
2. Threat library → **Control library** tab: the entry renders with its provenance ("from
   Zonal Gateway Reference TARA") and the honesty note ("Adding always creates a proposed
   control — status and owner are per-project evidence") (`control-library-tab.png`).
3. Cross-project reuse: opened "Platform starter check" and clicked **Add to analysis** —
   toast `"Deny-by-default zonal firewall" added as a proposed control`; after the debounced
   save settles, the analysis's registry carries the control with status **proposed**
   (18 controls), exactly the honesty rule: the reference's statuses did not travel.
4. Device persistence: `tara-agent.control-library.v1` holds the saved entry; Settings →
   Analysis defaults mirrors "1 reusable control saved" with a Clear action.

Unit-pinned semantics: the library captures title and description only (never status or
owner); upsert/reuse key on the registry's normalized title (re-saving refreshes, never
duplicates); stored entries without a real title are dropped, not repaired.

Environment notes, honestly: navigation clicks dispatched from page context as before; the
project-registry read raced the debounced save until it settled (~1 s), consistent with
earlier rounds.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **118 files / 2,151 tests passed**
(6 new) · `npm run build` · `cargo test` (16 passed).
