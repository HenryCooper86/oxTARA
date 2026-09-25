# Horizon Robotics / D-Robotics integration — phase plan

Direction set 2026-09-25: make oxTARA genuinely useful for analyses built on Horizon Robotics
ADAS silicon and D-Robotics RDK robot platforms. Each phase ships as its own spec → feature →
evidence commit triple. Standing rules across all phases: vendor content enters only through
explicit actions (never automatic suggestions), vendor facts stay at public-product level, no
security-feature claims, no invented versions or package coordinates.

| Phase | Scope | Status |
|---|---|---|
| 1 — Vendor platform packs | Asset/threat templates for the two vendors in the Threat library | Delivered 2026-09-25 (`ae5e861…597993b`) |
| 2 — Architecture starters | Complete DFD starting points; `Architecture.template` provenance | Delivered 2026-09-25 (`27ecb7b…2affc76`) |
| 3 — Platform BOM presets | Seed supplier-attributed inventory entries from a pack, feeding the advisory-monitoring path once the analyst pins package URLs | This increment |
| 4 — Starter ↔ asset linking | Connect starter elements to pack assets already in the analysis (`element.assetId`), in both orders | Next |
