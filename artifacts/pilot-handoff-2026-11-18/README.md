# First engineering handoff rehearsal

On 18 November 2026, one automated operator created a fresh assessment in a disposable Chrome profile through the running oxTARA interface. The operator downloaded the [Word draft](engineering-draft.docx) and [Markdown draft](engineering-draft.md), closed the project, and examined both files. These are the original downloads. The scenario, personnel label and bench result are fictional.

## Reviewer decision

Keep the report in **Draft**. The service display configuration assessment records initial risk 3 (Medium), above the project threshold of 2. The path AP-001 has feasibility 3 and impact 4. The recorded decision by “Pilot engineering role (simulated)” is to reduce the risk. Control MT-001 is proposed. B-17 records a pass for prototype P1 only. Residual risk is explicitly unrated. Before reassessment, request the result for the release build and a rationale for any residual ratings.

## Observations

| Task | Observed outcome |
| --- | --- |
| Create an assessment from blank | Created the boundary, asset, damage scenario and threat. Expanded the threat row to reach the path editor and linked the path to the damage scenario. |
| Record a treatment | Saved the decision, rationale and actor. Left both residual ratings blank. |
| Attach the supporting result | The evidence dialog correctly disabled sealing until a local project role was configured. The operator closed the dialog, established a fictional owner in Governance, returned to the control and sealed the fictional bench result. |
| Review the exported draft | Word and Markdown both exposed the decision, actor, evidence limitation and pending residual assessment. The path table showed impact 4 without its source reference. DS-001 was the only listed damage scenario, so the reviewer could infer the link in this file. Two equally rated scenarios would be ambiguous. |

The report renderers were subsequently changed to show the linked damage reference beside the impact, or identify an asset-wide maximum. The original files above preserve the observed issue.

The same operator performed both roles and consulted the application's interface and source. Human unassisted completion, independent interpretation, and task ease remain unmeasured. No physical test or authenticated approval took place.

## Evidence recording follow-up

Two automated Chrome sessions repeated evidence entry against the updated production build in disposable projects. One began at MT-001 in the Controls register and the other began in Product Assurance. In both sessions the operator entered the test title and notes, set up the first local owner inside the form, and confirmed that both fields retained their values. Sealing stayed disabled until the operator selected an outcome.

Each session produced one record. After reloading and reopening each project, the operator found the same evidence ID in Product Assurance. The register session also confirmed that the record retained its MT-001 link. Separate export tests checked the evidence ID in engineering and audit Word and Markdown reports.

On 19 November, the automated operator recorded a synthetic failed bench test from both Product assurance and the Controls register in separate disposable projects. Each project had 56 threat scenarios. The operator selected two by asset name, merged the linked control, then reopened the assessment. Both tests retained exactly the two selected scenario IDs, the original control ID and the original digest. Record details showed the surviving control and its current owner.

## Independent document review

The [reviewer packet](reviewer/README.md) contains the prompts and a five-page Engineering TARA PDF. The operator reconstructed the fictional service-display case from the first rehearsal, imported it into a disposable workspace, and printed it from the updated app. The reconstruction has its own evidence ID. The operator checked the printed pages for legibility and traceability. An independent participant has yet to read the packet.

Give the participant only the contents of the reviewer folder. Score each of the five responses against the following observations. Mark each response unassisted, assisted, or incomplete and retain the participant's explanation.

| Prompt | What the source document supports |
| --- | --- |
| Release posture | Draft on page 1. The report shows a pending reviewer assignment and two blocking publication checks on page 2. |
| Risk basis | Page 4 links AP-001 to DS-001. Feasibility 3 and impact 4 produce initial risk 3, above the project threshold of 2. |
| Decision | On page 5, the simulated engineering role recorded Reduce at 03:45:22 UTC on 18 November 2026. The rationale calls for authorization of service changes and release-build evidence. |
| Evidence | On page 4, MT-001 is proposed. B-17 passed on prototype P1. The row includes its evidence ID and limits the observation to the prototype. |
| Next decision | Page 5 records no residual rating. A release-build result and a residual reassessment address that gap. Record any inference of release approval separately. |
