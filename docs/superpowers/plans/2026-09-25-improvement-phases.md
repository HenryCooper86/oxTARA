# Improvement phase plan — 2026-09-25 assessment

Direction from the 2026-09-25 improvement assessment: the timely regulatory gap first, then
the long-deferred reuse/assurance increments, then advisory breadth. Deliberately not
chased: the ISO/SAE 21434 second edition (draft stage, ~2028 — monitor only), full ISO 26262
FSR/TSR depth, and server-backed collaboration (local-first is the product identity).

| Phase | Scope | Status |
|---|---|---|
| 1–4 | Horizon Robotics / D-Robotics vendor integration | Delivered 2026-09-25, pushed (`b7a6673`) |
| 5 — Homologation pack | UN R155 Annex 5 threat/mitigation mapping + GB 44495-2024 / GB 44496-2024 coverage rows (China market, mandatory since 2026-01-01) | Delivered 2026-09-25 (`1939d39`, evidence `39f52c5`) |
| 6 — Cross-project control library | Device-local reusable control library; save from the controls register, reuse in any analysis | Delivered 2026-09-25 (`df7425d`, evidence `a71e31f`) |
| 7 — GSN assurance case | Derived goal-structure-notation export linking treatment claims to sealed evidence | Delivered 2026-09-25 (`187dbc0`, evidence `64fada5`) |
| 8 — Draft TARA from the diagram | Stage asset/threat drafts from DFD elements (built-in catalog + platform packs for linked templates) | Delivered 2026-09-25 (`f535729`, evidence `85e2e36`) |
| 9 — Advisory breadth | NVD feed alongside OSV; OSV pagination | Delivered 2026-09-25 (`5f16095`, evidence `5d496a2`) |

Status reconciled with the feature commits and delivery evidence on 2026-10-08. The
individual implementation plans are historical checklists; their unchecked boxes do not
override the delivered checkpoints above.
