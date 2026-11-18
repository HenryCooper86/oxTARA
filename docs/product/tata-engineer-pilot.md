# oxTARA engineer quick start and Tata pilot

This guide describes the current workflow. It does not establish Tata acceptance, approved risk policy, or compliance. Use fictional data for the first session.

## First analysis

1. On an empty Home, choose **Learn with an example**; otherwise choose **Create training example**. It creates a separate, versioned gateway analysis with synthetic ratings, decisions and evidence. Follow the six guided practice steps; pause or resume as needed. Training examples are labeled and excluded from Home's assessment totals. Existing saved references are not upgraded or overwritten.
2. Follow the gateway asset to its damage scenario, threat and attack path. Read the impact and feasibility rationales. The example uses the built-in risk matrix and maximum feasibility method. Its test evidence is fabricated teaching material and is labeled accordingly.
3. Open the risk register. Compare initial risk, recorded treatment and residual risk. A proposed control, a recorded decision and an accepted risk are different facts.
4. Open **Guidance → Find your engineering workflow**. Follow the entry point for cybersecurity/TARA, ECU software or functional safety. For software work, open **Risk register → Controls** and choose **View test** beside a control’s evidence count. Read the test notes and expand **Record details** for the recorder and artifact reference. Product Assurance also lists the evidence for the full analysis. For safety work, open the hazardous event from the damage scenario. Its severity, exposure and controllability are initially unrated and its classification is pending. Under **Safety goal and TARA trace**, select the damage reference to return to the source. The **TARA interface** tab also links each event to its damage records. Supply and justify those decisions as a practice exercise; do not infer an ASIL from the cybersecurity rating.
5. Open Reports. Review blocking checks, click a check to reach its records, and use **Assign reviewer** to reach the reviewer field. In the preview, select a claim number to see its evidence, then select a reference to open the source. Long lists can be searched by reference or name. Returning to Reports restores the claim and its search. Export remains available while the report is Draft. In the report’s **Outstanding assessments** list, each entry names its record and the missing evidence. Select a record in that list to open it. Under **Before approval**, **Assessment quality** opens the first unfinished record. If several need attention, **Choose an unfinished record** lets you go directly to another. For a missing link, select **Repair damage link**, choose the replacement by its damage record reference, and save. **Use highest impact on this asset** selects the asset-wide calculation.
6. Return Home and **Start an analysis** for real engineering work. Define the boundary and operating context, add assets, describe damage, add threats and paths, justify ratings, then record controls and treatment. Use the project's approved policy; the training values are not Tata defaults.

You can save a damage scenario as soon as you can describe the harm. Leave any impact category **Unrated** until you have evidence. A recorded **0** counts as a rating. Choose **Review impact ratings** in the guided workflow to resume at the first missing category. Linked paths and paths using the asset maximum wait for all contributing categories before showing a risk score. Both engineers need a version that supports unrated impact categories to exchange these working copies.

In **Reports → Preview report → Outstanding assessments**, open a damage reference to finish a rating. An unfinished scenario outside the current risk calculations also appears under **Before approval → Review notes**. The path scores still use their recorded sources. **Back to report** returns to the list or publication check you opened. Word and Markdown drafts include the same reference and outstanding category.

To link a hazardous event to damage evidence, choose the damage scenario by its `DS` reference under **Safety goal and TARA trace**, then choose **Link evidence**. The event row in the exported report lists those references. You can exchange a working copy while a hazardous event still cites a deleted damage scenario. On import, oxTARA reports how many links need repair. Open **Functional safety → Event reference integrity** to inspect the saved ID. If several events are affected, use **Choose an affected event**. Link the intended replacement and remove the missing reference. Repair these links before submitting a review or sending the package to a version that requires every damage reference to resolve.

For a safety-goal handoff, use **Open linked safety goal** on the event to check its safe state, verification criteria and linked events. The report identifies the goal by title, ASIL and record ID. If the event is unrated, **Alignment pending** means its comparison with the goal is still open. Paste the goal ID into **Search this project** to return to the same goal. When creating a standalone safety goal in a multi-item analysis, choose its item in the creation dialog.

In **Reports → Trace claims to evidence → C-004 Security–safety interface**, select a damage reference to inspect its source. An event marked **Check damage links** has a missing or out-of-scope reference.

In **Reports → Trace claims to evidence → C-009 Assurance coverage**, select an uncovered scenario by its `TS` reference. Choose an existing cybersecurity goal or enter a new goal statement, then save the link. The claim lists any scenarios that still need a goal and any goals that need a supporting claim. Open a goal marked **No supporting claim** and choose **Add supporting claim**. Link an existing unlinked draft or enter a statement to create one. In the claim editor, record the rationale. **Open linked goal** takes you back to its other claims.

In the goal editor, **Linked threat scenarios** shows any saved link whose scenario is missing. Select the correct replacement scenario when applicable and choose **Remove missing link** beside the old ID. The exported goal lists each linked scenario by reference and title.

To revise an accepted or rejected claim, select **Return to draft**. Edit its wording, rationale or linked goal and record a fresh decision. **Previous decisions** shows what each reviewer decided on the earlier wording. For a handoff that includes the revision history, export the **Assurance evidence pack**. In **Previous claim decisions**, the claim ID ties each earlier decision to the current record. In the same analysis, paste that ID into **Search this project** and press Enter to open the claim. The editor shows its ID above the statement.

An initial risk above the threshold stays visible after a decision is recorded. Leave both residual dimensions blank when residual risk has not been assessed. If only one is re-rated, the other retains its initial rating. Save the decision with a rationale to record the result. Completing analysis checks does not approve the report or accept residual risk.

When returning to an assessment, use **Review next decision** on Home to open the highest initial risk still awaiting a treatment decision. After saving, **Next decision** opens the next pending path. Use **Review incomplete assessment** on Home to reach a threat or path with missing assessment inputs. For a partly rated path, the cursor moves to the first unrated feasibility factor. Choose **Review impact ratings** on Home to open the first unfinished category, including damage scenarios outside any path calculation. Returning to Home restores your project search and filter. If the completed project leaves **Needs attention**, focus moves to the next matching project, or to search when the list is empty. For a scoped review, filter the risk register first. **Next decision** then stays within those filters, and **Back to risk register** restores the list after you inspect a path or edit its decision.

Select **Needs rationale** in the register to edit the explanation behind a rating. If several damage scenarios tie for the highest impact, the row links to each one that still needs an explanation. Save the source record and use **Back to risk register** to continue through the filtered list. The **Review draft** lists each unexplained damage scenario once, even when several paths use it.

When a recorded residual risk exceeds the project threshold, Home includes the analysis in **Needs attention**. Choose **Review residual risk** to open the affected paths, highest residual risk first. The count uses the saved ratings after treatment, including on paths whose initial risk was within threshold. Select **Review decision** to inspect the rationale and ratings.

For residual reassessment, choose **Recorded decision without residual result** in the risk register. Open **Review decision** to inspect the existing rationale and rate residual impact or feasibility. Save the decision and use **Next residual review** to continue when another row matches. **Back to risk register** restores your filters. CSV and Excel include the recorded decision rationale, reviewer and timestamp when available.

In an engineering or audit report, **Risk treatment decisions** retains saved decisions when the initial risk falls within threshold or needs assessment again. Select the action in the report row to review, complete or record the decision. **Open assessment** takes you to the path when its initial risk needs attention. **Back to report** returns to the same row. If the report shows **Initial assessment incomplete** in the residual column, repair the initial assessment so the saved residual ratings can be evaluated.

In **Risk register → Review draft**, open an incomplete damage assessment to rate the first outstanding category. The list includes scenarios before they are linked to a path. A recorded residual risk above the project threshold appears here even when the initial risk is within threshold. **Review decision** opens the recorded rationale and ratings. **Back to review draft** returns to the finding or the next open item after you resolve it.

In **Changes since baseline**, choose the checkpoint you want to compare. Damage scenarios appear here as soon as their impact, rationale or other fields change, including on assets that have no attack paths. Expand a removed scenario to read its baseline values and reference. **Open record** takes you to the source of a current change. Use **Decisions to revisit** to find saved decisions whose supporting evidence changed. Open the decision to review its rationale, or choose **Complete assessment** if its initial risk cannot be calculated. **Back to comparison** restores the checkpoint, filter and expanded field comparisons. A revised decision drops out of the filtered list and remains visible in the full comparison.

Large registers show 100 rows per page. Search by record reference across all pages, or use **Assessment page** to jump to another group of rows. For a spreadsheet handoff, CSV and Excel include every row matching the current filters. **Import rows** previews additions and identifies rows already present. If names match several project records, choose the destination by its record reference and description. Unresolved rows are skipped when you import the others. In an Excel workbook with several tabs, check the **Worksheet** selection. The preview opens the sole tab with a recognized threat header automatically. If several tabs qualify, choose the one to import. Review **Unused column headers** to see which columns will be skipped. A **Feasibility rationale** column supplies text for new paths. If a supplier labels the column **Rationale**, inspect its text and select the checkbox only if the text explains feasibility. New paths have five unrated feasibility factors. After import, choose a new record by reference under **New records from** and select **Open imported record**. It opens the outstanding assessment input even when the current register filters hide the row. Use **Back to risk register** to continue with the same search and filters. Record the ratings in Analysis before relying on a risk score. To exchange a project package containing partial ratings, both engineers need a version that supports unrated factors.

To consolidate duplicate controls, open **Risk register → Controls** and select **Merge into…** on the control to retire. Search for the control to keep and check its reference and resulting status before selecting **Merge controls**. Both sets of path links and sealed test records stay accessible from the surviving control. A whole-threat link continues to cover the whole threat.

To review a colleague’s treatment decisions from an oxTARA project package, open **Review response → Load review response**. Use **Open record** to inspect a decision’s source, then **Back to review response** to resume. Check **Residual risk in this analysis** to see the result of adoption using the open analysis. Decisions that replace or clear recorded residual ratings start unchecked. If the supporting assessments differ, compare the returned residual score with the projected local result. An older file can lack the reviewer’s feasibility method. Review any decision whose supporting assessment you edited and select it again before adoption.

Open **Other decision differences** to find a missing rationale, a path present in only one copy, or a decision present only in your analysis. Each entry identifies the copy and the path ID. **Open current record** lets you inspect a matching local path. Adoption applies only the decisions selected above this list.

When recording a test, enter the identifier from the run in **Tested build or version**. The evidence retains that identifier when the linked component changes in the inventory. In the Controls register, **View tests** shows each run and its artifact details. The spreadsheet and engineering report identify the build from the latest linked test. For older records, check the sealed notes and artifact for build information.

To follow up on a Controls spreadsheet, paste its evidence ID or tested build into **Search controls register**. **View matching tests** opens the matching runs, including older results. **Show all tests** opens the control’s history. The register and spreadsheet summarize the latest run. Select a threat reference to inspect its source, then use **Back to controls register** to return to the filtered row. When reassigning a control in an owner search, type the full new owner and press Enter to return to the search.

## Proposed pilot

The requested audience includes all three teams: cybersecurity/TARA, ECU software and functional safety. Invite 4–6 representative engineers covering each role, a reviewer and supplier-evidence responsibilities. Agree the actual Tata business unit and vehicle context first. Run individual 30–45 minute sessions with tasks relevant to each participant, then a shared handoff review. This is a proposed study, not research already conducted.

Use the training copy for a short warm-up, then give a fictional gateway scenario without showing the click path. Ask participants to think aloud. Do not coach unless they are blocked; record each intervention.

| Task | Observe | Completion evidence |
| --- | --- | --- |
| Create a fresh analysis and define its boundary | Terminology, assumptions, setup friction | Named boundary with scope and operating context |
| Add one asset and damage scenario | Whether harm is separated from threat | A defensible impact rating and rationale |
| Add a threat and attack path | Link clarity and rating-scale interpretation | Correct damage link; explanation of all five feasibility factors |
| Record a control and treatment decision | Wrong turns, uncertainty about Save | A saved decision with rationale; no mistaken acceptance claim |
| Review initial and residual risk | Whether blank residual means unassessed | Correct explanation of both columns |
| ECU software: find a control and its implementation evidence | Ownership, component identity, evidence-link clarity | Participant locates the control and linked test record; distinguishes synthetic evidence from a real test |
| ECU software: prepare evidence in a disposable pilot analysis | Permission explanation and protected actions | Required project role is understood; evidence has test scope, result and control links |
| Functional safety: review the linked unrated hazardous event | Separation of cybersecurity impact from safety classification | Participant explains the pending state and justifies severity, exposure and controllability before classification |
| Cross-team handoff: trace damage, threat, control, test and safety event | Broken links or ownership assumptions | Each role can locate the records it receives and identify the responsible reviewer |
| Identify report blockers and assign a reviewer | Navigation and ownership clarity | Participant identifies the real outstanding checks |
| Export a draft in the required format | Format fit, publication status | Opens the exported file and recognizes Draft |

Capture task completion, time, wrong destinations, prompts for help, interpretation errors and a 1–5 ease rating. Record the participant's words, not just a satisfaction score. Proposed acceptance targets to agree before sessions: at least 80% unassisted task completion, no critical misinterpretation of risk/approval, and all participants able to distinguish proposed controls, saved treatment decisions and approval. These are test hypotheses, not established benchmarks.

### First handoff exercise

Give the engineer a fresh project and the following fictional brief. Keep the task table above with the facilitator.

> A vehicle gateway team is reviewing a diagnostic interface. An unauthorized configuration change could interrupt a vehicle function. The team has proposed an access control. Its only recorded test covers a bench prototype. Prepare a draft assessment for the reviewer using the agreed pilot policy. Show what the bench result supports and identify what still needs an engineering decision.

Use the Engineering TARA edition for this exercise and export the draft as Word or Markdown. Give a second participant the exported draft without a walkthrough. Ask them to locate the assessment record behind one risk value and explain whose decision is recorded, what evidence they relied on, and what they would ask for before approval.

For a document-only session using the fictional service display case, give the reviewer the [PDF and task sheet](../../artifacts/pilot-handoff-2026-11-18/reviewer/README.md). The [facilitator notes](../../artifacts/pilot-handoff-2026-11-18/README.md#independent-document-review) contain the scoring criteria.

For each assigned task, record the participant's role, outcome (unassisted, assisted, or incomplete), elapsed time, first intervention, record or export produced, and the participant's explanation. Calculate the unassisted rate using all assigned tasks, including incomplete attempts. Record any instance of treating a proposed control or a saved treatment as approval separately, even when the participant completed the task.

## Decisions needed from the Tata team

- Actual item/boundary structure, vehicle program and ECU/domain ownership.
- Approved risk matrix, acceptance threshold, feasibility aggregation and required rationales.
- Who may prepare, review, approve and accept residual risk; required evidence for each.
- Supplier handoff formats and traceability identifiers.
- Permitted AI deployment and data-handling constraints.
- Target Windows/macOS devices, display sizes, accessibility needs and native file workflow.

Log each finding with observed behavior, expected interpretation, severity and evidence. Resolve critical misunderstandings before a production pilot. Retest the changed tasks with engineers who did not see the first session.
