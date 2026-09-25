# Cross-project control library — design

Date: 2026-09-25. Phase 6 of the improvement plan
(`2026-09-25-improvement-phases.md`), closing a gap the product doc has deferred three
times ("a cross-project control library — export/import carries the registry"): recurring
controls — signed updates, secure boot, segmentation — are retyped in every analysis today.

**Behaviour.** A device-local control library (localStorage, mirroring the feasibility
method and default risk model precedents; no sync, no server). The controls register gains
**Save to library** per control; the Threat library gains a **Control library** tab listing
saved controls (title, description, saved-from project, date) with **Add to analysis** and
per-entry removal; Settings mirrors the count with a Clear action. Adding to an analysis
reuses the registry's create-or-reuse-by-title semantics (`createControlByTitle` /
`findControlByTitle`): a control with the same normalized title is reused, never
duplicated. Saving to the library upserts by normalized title (re-saving a known title
refreshes its description and provenance).

**Honesty constraints.** A control's status and owner are per-project, evidence-backed
state — the library carries **title and description only**, and adding from the library
always creates a *proposed* control whose status the project must earn itself. The library
is a creation convenience, not shared governance: it is device-local, plays no role in
readiness, baselines or the coverage matrix, and Clearing it changes nothing in any
analysis.

**Non-goals.** No file export/import of the library (project exchange already carries
project registries); no categorization or tagging; no library-aware suggestions or
auto-insertion; no cross-device sync.

**Validation.** Unit tests over the pure module (sanitization, normalized-title upsert,
load dedupe, title/description-only capture). Gates as usual; browser run: save a control
from the reference analysis's register, see it in the Threat library tab, add it to a
second analysis (reused when the title matches), clear from Settings.
