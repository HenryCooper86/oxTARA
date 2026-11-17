# Threat-modeling workflow comparison

Date: 2026-11-17. Reference: Microsoft's Threat Modeling Tool, the product already named in oxTARA's README. The public repository examined contains template files; this review does not claim access to an open-source implementation of the desktop application.

Sources:
- https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-feature-overview
- https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-getting-started
- https://github.com/microsoft/threat-modeling-templates

| Workflow idea | oxTARA implementation and remaining work |
| --- | --- |
| Model first, then analyze | Existing Design/Analyze views in TARA Canvas, with automotive elements, flows and trust boundaries. |
| Generate threats from a model | Existing deterministic automotive rule pack produces STRIDE candidates with rule/version provenance and explanations. |
| Connect a threat to its diagram interaction | Existing selection highlights the involved flow and endpoints. Filtering should keep the inspector inside the visible result set. |
| Track which generated threats have been read | Add explicit read/unread markers, counts, filtering and “Mark read and next.” Save reading progress locally by project; changed findings become unread. Reading is not assessment, treatment, or approval. |
| Edit the resulting assessment | Existing threat status, justification, paths and treatment. Add direct navigation from generated candidates to their imported assessment records, including separately selectable duplicates. |
| Templates and reports | Existing automotive starters, asset packs, worked training example, and traceable reports. Retain automotive scope and existing engineering checks. |

## Independent design

Implement the missing reading/navigation workflow with oxTARA's React components, local preference storage, existing identity/fingerprint helpers and selection contract. No Microsoft source, template files, assets or UI text are copied into the product. Microsoft is a workflow reference, not a dependency or endorsement. This is a focused comparison of useful workflows, not a full feature-parity claim.
