# Homologation pack — design

Date: 2026-09-25. Phase 5 of the improvement plan
(`2026-09-25-improvement-phases.md`). GB 44495-2024 / GB 44496-2024 (China's mandatory
vehicle cybersecurity and software-update standards) took effect 2026-01-01 for new type
approvals, and the coverage matrix today lists UN R155 as out of scope with Annex 5 mapping
deliberately deferred. This increment turns coverage into homologation-relevant evidence
without overclaiming.

**Behaviour.** A new derived module builds a **UN R155 Annex 5 mapping**: one row per Annex 5
area (Part A threats: backend servers, communication channels, update procedures,
unintended human actions, external connectivity, vehicle data and code, potential
vulnerabilities; Part B mitigations over the same seven areas). Each row states how many of
the project's threat scenarios (Part A) / registered controls (Part B) keyword-match the
area and names nothing as compliant — states are `present` (matches exist), `attention`
(threats exist but none match the area) or `missing` (no threats/controls at all), derived
from the same primitives every other panel uses. The mapping renders in Reports → Coverage
as a second panel under the matrix and as a subsection of report section 9 in the Markdown,
DOCX, in-app and JSON renderers, beside the coverage qualifier. The coverage matrix itself
gains two document-level rows: **GB 44495-2024** (vehicle cybersecurity technical
requirements — state derived from TARA completeness) and **GB 44496-2024** (software update
— points at the update-procedure threat coverage and is explicit that SUMS artefacts live
outside oxTARA). The UN R155 row stays out-of-scope with its CSMS sentence unchanged; the
new mapping is engineering evidence *for* the CSMS, not an assessment of it.

**Honesty constraints.** Citations stay at annex-part and area level; no Annex 5 bullet text
is reproduced and no clause numbers of GB 44495/44496 are invented — the GB 44495 row says
clause-level mapping requires the licensed standard text (report text never carries
"not verified" wording; the outstanding-verification note lives in the product doc,
mirroring CAL). Matching is keyword-derived and says so ("oxTARA's own informative
mapping … not a compliance determination"). A mapping row never claims more than "N of your
recorded threat scenarios match this area".

**Non-goals.** No verbatim Annex 5 category reproduction; no GB clause-level sub-citations;
no compliance verdicts; no organizational CSMS/SUMS artefacts; no new standards beyond the
two GB rows and the Annex 5 mapping; no changes to the 21434 rows.

**Validation.** Unit tests over fixture projects: area rows derived (present/attention/
missing), keyword matching deterministic, threat→multi-area mapping allowed, Part B over
the controls registry, GB rows document-level with the unverified-text note, no
"compliant" strings. Gates as usual; browser run on the reference TARA: Coverage tab shows
the mapping panel, a report export carries the new subsection.
