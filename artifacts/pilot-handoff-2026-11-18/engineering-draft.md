# TARA Report — Fictional pilot – service display

**Standard:** ISO/SAE 21434  |  **Version:** 1.0.0  |  **Vehicle type:** Laboratory demonstrator
**Status:** draft
**Generated:** 2026-11-18T03:45:40.677Z  |  **Attack feasibility method:** average of the five metrics

## 1. Executive summary

1 item(s), 1 asset(s), 1 threat scenario(s), 1 attack path(s) analysed.
0 safety goal(s) defined; 0 HARA hazardous event(s) recorded and 0 ASIL classification(s) accepted.

**Assessment model:** v2 · Missing or invalid evidence is unassessed.

| Risk value | Count | Share |
|---|---|---|
| **Critical (5)** | 0 | 0.0% |
| **High (4)** | 0 | 0.0% |
| **Medium (3)** | 1 | 100.0% |
| **Low (2)** | 0 | 0.0% |
| **None (1)** | 0 | 0.0% |
| **Needs assessment** | 0 | 0.0% |

> ⚠ 1 threat scenario(s) are above the acceptable risk threshold (risk value > 2) and require risk treatment before release.

## 2. Risk overview

| Item | Asset | Threat scenario | Impact | Attack feasibility | Risk value |
|---|---|---|---|---|---|
| Service display gateway | Service display configuration | Unapproved service configuration change | 4 | 3 | **3** |

## 3. Item analysis

### 3.1 Item: Service display gateway

**Description:** Status labels shown during workshop servicing. Vehicle control functions are outside scope.

#### 1.1 Asset: Service display configuration

**Description:** Integrity of the configuration used to label service status.
**Security properties:** Integrity, Availability

##### Damage scenarios

| Ref | Scenario | S | F | O | P | Impact value | ASIL | Rationale |
|---|---|---|---|---|---|---|---|---|
| DS-001 | Workshop service interruption | 0 | 1 | 3 | 0 | 4 | — | Pilot assumption: repeated workshop interruptions warrant operational 3. Reinspection has limited cost (1). No injury or personal data is in scope. |

##### Threat scenarios and attack paths


**TS-001: Unapproved service configuration change** (STRIDE: Tampering) — risk value **3** (Medium, priority Medium)

_Description:_ A change outside the approved maintenance process could produce the wrong status label.

| Ref | Attack path | Vector | ET | SE | KI | WO | EQ | AF | Impact | Risk | Rationale |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AP-001 | Local service configuration change | physical | 3 | 3 | 3 | 3 | 3 | 3 | 4 | **3** | For this fictional baseline, the team assumes moderate time, expertise, item knowledge, opportunity and equipment. All five factors are 3. |

_Controls:_
- [MT-001] Authorized configuration change check — Proposed · evidence: 1 · Passed · Latest test: B-17 fictional prototype configuration check (2026-11-18T03:45:00.000Z). Fictional observation: the prototype rejected an unapproved configuration change. Only prototype P1 was covered. No production build or vehicle was tested.


## 4. Risk treatment

- **Medium** Service display gateway / Service display configuration / Unapproved service configuration change — controls defined (1, 0 implemented)

## 5. Cybersecurity assurance case (ISO/SAE 21434 clauses 9.4–9.5)

0 cybersecurity goal(s) and 0 cybersecurity claim(s) are recorded.

### Cybersecurity goals

_No cybersecurity goals are recorded._

### Cybersecurity claims

_No cybersecurity claims are recorded._

### Risk treatment decisions

| Threat / attack path | Initial risk | Treatment | Decision recorded | Decision rationale | Decided by | Decided at | Residual risk |
|---|---|---|---|---|---|---|---|
| [AP-001] Unapproved service configuration change / Local service configuration change | 3 | Reduce | Yes | Reduce the risk by requiring authorization before a service configuration change. Obtain evidence for the release build before reassessing residual risk. | Pilot engineering role (simulated) | 2026-11-18T03:45:22.227Z | Not rated |

_Cybersecurity Assurance Levels above follow ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination — verified against the standard text on 2026-09-08; see the CAL determination table in Methodology below._

## 6. Functional safety HARA and cybersecurity interface (ISO 26262)

No formal HARA hazardous events are recorded. The functional-safety interface has not yet been assessed in the ISO 26262 workspace.

## 7. AI evidence ledger

No structured AI-assisted generation has been recorded for this project.

## 8. Methodology

Risk value = f(impact value, attack feasibility value) using the 5×5 matrix below (oxTARA built-in matrix).

Readiness policy: Any active control.

| AF \ Impact | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 1 | 1 | 1 | 1 | 2 | 2 |
| 2 | 1 | 1 | 2 | 2 | 3 |
| 3 | 1 | 2 | 2 | 3 | 3 |
| 4 | 2 | 2 | 3 | 3 | 4 |
| 5 | 2 | 3 | 3 | 4 | 5 |

**Attack feasibility metrics (1 = very low feasibility — the attack is hard to execute … 5 = very high feasibility — the attack is easy to execute):** elapsed time, specialist expertise, knowledge of the item, window of opportunity, equipment. Impact categories (0–4): safety, financial, operational, privacy. Risk value: 1 none, 2 low, 3 medium, 4 high, 5 critical. Values ≤ 2 are considered acceptable.

### CAL (Cybersecurity Assurance Level) determination table

_ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination — verified against the standard text on 2026-09-08. Rendered directly from the single exported `CAL_TABLE` constant so a correction is a one-place edit._

| Impact band \ Attack vector | Network | Adjacent network | Local | Physical |
|---|---|---|---|---|
| Severe | CAL4 | CAL4 | CAL3 | CAL2 |
| Major | CAL3 | CAL3 | CAL2 | CAL1 |
| Moderate | CAL2 | CAL2 | CAL1 | CAL1 |
| Negligible | CAL1 | CAL1 | CAL1 | CAL1 |

## 9. Standards coverage

_This matrix is oxTARA's own informative mapping of engineering work products to the standards' activities. It records where evidence lives and its current completeness — it is not a compliance determination, and UN R155 type approval is an organizational CSMS assessment, not a workbench artefact._

| Activity | Standards | Workspace | State | Detail |
|---|---|---|---|---|
| Item definition and project scope | ISO/SAE 21434:2021 | TARA Builder — Boundary | **Present** | 1 item definition in scope. |
| Asset identification and security properties | ISO/SAE 21434:2021 | TARA Builder — assets | **Present** | 1 asset identified with security properties. |
| Damage scenarios and impact rating (S/F/O/P) | ISO/SAE 21434:2021 | TARA Builder — damage scenarios | **Present** | 1 damage scenario rated across safety, financial, operational and privacy. |
| Threat scenario identification (STRIDE) | ISO/SAE 21434:2021 | TARA Builder — threat scenarios | **Present** | 1 threat scenario classified by STRIDE category. |
| Attack path analysis and feasibility rating | ISO/SAE 21434:2021 | TARA Builder / Risk register | **Present** | 1 attack path rated on the five feasibility metrics. |
| Risk value determination (impact × feasibility) | ISO/SAE 21434:2021 | Risk engine / Reports — Risk matrix | **Present** | Risk values derive from the project's risk matrix (risk value > 2 requires a treatment decision). |
| Risk treatment decisions (avoid / reduce / share / retain) | ISO/SAE 21434:2021 | Treatment workbench / Risk register | **Present** | 1 of 1 attack path above the threshold carries a recorded decision with a rationale. |
| Cybersecurity goals and claims (clauses 9.4–9.5) | ISO/SAE 21434:2021 | Assurance workbench | **Missing** | No cybersecurity goal or claim recorded. |
| Functional-safety interface (HARA / ASIL) | ISO 26262:2018 | Functional safety workbench | **Missing** | No HARA hazardous event recorded; the safety interface is not assessed. |
| Architecture and data-flow basis for derived threats | ISO/SAE 21434:2021 | Architecture workbench (DFD) | **Missing** | No architecture model attached; diagram-derived threats are not available. |
| Vulnerability and BOM monitoring (VEX, evidence) | ISO/SAE 21434:2021 | Continuous assurance / operations | **Needs attention** | 0 BOM components, 0 vulnerabilities (0 open), 1 sealed evidence record. |
| Evidence governance: baselines, reviews, audit trail | ISO/SAE 21434:2021 | Governance workbench | **Needs attention** | No governance baseline sealed for this project. |
| GB 44495-2024 vehicle cybersecurity technical requirements (China) | GB 44495-2024 | TARA Builder / Reports | **Present** | Mandatory for new type approvals in China since 2026-01-01; its risk-assessment approach aligns with ISO/SAE 21434. 1 asset and 1 threat scenario recorded. Informative document-level mapping; clause-level mapping requires the licensed standard text. |
| GB 44496-2024 vehicle software update requirements (China) | GB 44496-2024 | — | **Out of scope** | Software-update management (SUMS) artefacts live outside oxTARA; the TARA's update-procedure threat coverage (see the Annex 5 mapping) feeds that system. Informative note, not an assessment. |
| UN R155 cybersecurity management system (CSMS) | UN R155 | — | **Out of scope** | A CSMS is assessed at the organization level; oxTARA records the project's engineering evidence, not an organizational management system. |

### UN R155 Annex 5 mapping

_UN R155 Annex 5 mapping — oxTARA's own informative, keyword-derived mapping of recorded threat scenarios (Part A) and registered controls (Part B) to the annex's areas. It reproduces no annex category text verbatim and is not a compliance determination; the regulation's full category list must be consulted for type-approval work._

| Annex 5 area | Part | State | Detail |
|---|---|---|---|
| Backend servers for remote services | A — threats | **No match** | 0 of 1 threat scenario match this area. |
| Communication channels | A — threats | **No match** | 0 of 1 threat scenario match this area. |
| Update procedures | A — threats | **No match** | 0 of 1 threat scenario match this area. |
| Unintended human actions | A — threats | **No match** | 0 of 1 threat scenario match this area. |
| External connectivity | A — threats | **No match** | 0 of 1 threat scenario match this area. |
| Vehicle data and code | A — threats | **No match** | 0 of 1 threat scenario match this area. |
| Potential vulnerabilities | A — threats | **No match** | 0 of 1 threat scenario match this area. |
| Backend servers for remote services | B — mitigations | **No match** | 0 of 1 control match this area. |
| Communication channels | B — mitigations | **No match** | 0 of 1 control match this area. |
| Update procedures | B — mitigations | **No match** | 0 of 1 control match this area. |
| Unintended human actions | B — mitigations | **No match** | 0 of 1 control match this area. |
| External connectivity | B — mitigations | **No match** | 0 of 1 control match this area. |
| Vehicle data and code | B — mitigations | **No match** | 0 of 1 control match this area. |
| Potential vulnerabilities | B — mitigations | **No match** | 0 of 1 control match this area. |

---
_Generated by oxTARA._