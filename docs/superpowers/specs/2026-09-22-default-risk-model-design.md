# Default risk model for new analyses — design

Date: 2026-09-22. The product doc has twice recorded "no organisation-level default for new
analyses (duplicate a project via export/import to carry a model)" as deliberately missing.
This increment closes that gap the smallest honest way: the default is **captured from an
analysis**, not hand-built a second time.

**Behaviour.** Reports → Risk matrix gains a "Default for new analyses" card: it states the
current default (None — ISO/SAE 21434 default, or the captured model via `riskModelSummary`),
offers **Use this analysis's model** (enabled only when the project carries a custom model,
so a default of the ISO default cannot be set — it would be inert), and **Clear default**
when one is set. A set default is applied to every project created afterwards
(`createProject`'s single funnel): the new project's `riskModel` field receives a deep copy,
byte-identical to a model saved through the editor — same fingerprint mechanics, same
export/import behaviour. Existing projects, the reference TARA seeding (already-created
shape), and projects without a default are untouched; clearing the default changes nothing
retroactively. Persistence mirrors the feasibility method (device-local storage).

**Non-goals.** No per-project inheritance after creation (edits stay per-project), no
migration of existing projects, no second matrix editor (the card captures, the existing
editor edits), no sync between devices.

**Validation.** Pure `applyDefaultRiskModel` unit tests (applied/absent/identical-default
cases) wired into `createProject`; card render test; browser run: set a custom model on the
reference analysis → capture as default → create a new analysis → its Risk matrix caption
reads the captured model; clear default → next analysis is ISO default again.
