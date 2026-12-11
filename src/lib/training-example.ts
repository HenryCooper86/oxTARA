import { newAsset, newAttackPath, newDamage, newItem, newThreat } from "./engine";
import { newControl } from "./controls";
import { addGovernanceMember, ensureProjectGovernance } from "./governance";
import { addBomComponent, addVulnerability, ensureProjectContinuousAssurance, recordTestEvidence } from "./continuous-assurance";
import { withRecordRefs } from "./record-refs";
import { uid } from "./uid";
import { functionalSafetyState, newHazardousEvent } from "./safety";
import type { BomComponentType, Project } from "./types";

export const GATEWAY_TRAINING_NAME = "Gateway training example · v1";
export const GATEWAY_TRAINING_DESCRIPTION = "Synthetic training analysis: a telematics unit routes diagnostic traffic through a central gateway to a braking ECU. The boundary includes gateway routing policy and the diagnostic interface; telematics compromise is an assumed precondition, and brake control software is outside scope. Ratings illustrate the built-in matrix and maximum feasibility method; they are not an approved risk policy or vehicle validation. Practice: inspect the linked damage, rating rationales, treatment and synthetic evidence. Review the linked unrated hazardous event in Functional safety, then review the outstanding checks and assign a reviewer in Reports. Product assurance also holds a small synthetic component list and one example vulnerability to triage.";

/** Populates only a newly created empty analysis; never migrates or overwrites an example. */
export function populateGatewayTraining(empty: Project, now = new Date().toISOString()): Project {
  if (empty.items.length || empty.controls.length || empty.governance?.members.length || empty.continuousAssurance?.testEvidence.length || empty.continuousAssurance?.components.length || empty.continuousAssurance?.vulnerabilities.length) {
    throw new Error("Training content requires an empty new analysis.");
  }
  const damage = { ...newDamage({
    title: "Unauthorized diagnostic command interrupts braking availability",
    description: "In this fictional scenario, a command reaches the braking ECU during driving. The assumed consequence is severe injury; confirm vehicle operating conditions and safety analysis before using real ratings.",
    impact: { safety: 4, financial: 2, operational: 3, privacy: 0 },
  }), impactRationale: "Safety 4: assumed severe injury from unavailable braking while driving. Financial 2: assumed repair and recall costs. Operational 3: vehicle taken out of service. Privacy 0: no personal information in this scenario. These are teaching assumptions, not measured results or a HARA classification." };
  const path = { ...newAttackPath({
    title: "Compromised telematics unit forwards a diagnostic command",
    description: "1. Assume an attacker controls the telematics unit. 2. Send an unauthorized diagnostic request on vehicle Ethernet. 3. Exploit a permissive gateway routing rule. 4. Reach the braking diagnostic service across the safety-domain boundary.",
    vector: "adjacent network",
    feasibility: { elapsedTime: 3, specialistExpertise: 3, knowledge: 3, windowOfOpportunity: 3, equipment: 3 },
  }), damageScenarioId: damage.id,
    feasibilityRationale: "Elapsed time 3: assume several weeks to develop the request. Specialist expertise 3: vehicle-network expertise is needed. Knowledge of item 3: service and routing details must be learned. Window of opportunity 3: access lasts while the compromised telematics unit is connected. Equipment 3: a specialist vehicle-network bench is assumed. All five are medium feasibility on this teaching scale; validate each assumption for a real vehicle.",
    treatment: {
      option: "reduce" as const,
      rationale: "Synthetic worked decision: restrict gateway routes and require an authorized diagnostic session. The example test below rejects unauthorized requests while allowing the service case. Residual feasibility is assumed very low (1 for every factor) because bypass now requires prolonged specialist effort, restricted knowledge, rare access and bespoke equipment. Impact is unchanged; this illustrative re-rating needs real validation before release.",
      decidedBy: "Training engineer (synthetic)", decidedAt: now,
      residualFeasibility: { elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 },
    },
  };
  const control = newControl({ title: "SYNTHETIC — Gateway diagnostic allowlist and authorization", status: "verified", owner: "Training team (synthetic)", description: "Allow only approved diagnostic services, sources and operating states across the safety-domain boundary. Verified status describes the synthetic example test only." });
  const threat = newThreat({ title: "Gateway forwards unauthorized diagnostic traffic", description: "A compromised telematics unit crosses the gateway's trust boundary and changes the availability of the braking service.", stride: "tampering", attackPaths: [path], controlLinks: [{ controlId: control.id, attackPathIds: [path.id] }] });
  const asset = newAsset({ name: "Central gateway routing policy", description: "Integrity and authorization of cross-domain diagnostic routing.", securityProperties: ["integrity", "authorization", "availability"], damageScenarios: [damage], threatScenarios: [threat] });
  const tcu = uid("elm"), gateway = uid("elm"), brakes = uid("elm");
  let project: Project = { ...empty, name: GATEWAY_TRAINING_NAME, description: GATEWAY_TRAINING_DESCRIPTION,
    trainingExample: { id: "gateway", version: 1 }, feasibilityMethod: "max", riskModel: undefined, readinessPolicy: undefined,
    items: [newItem({ name: "Gateway diagnostic boundary", description: "Analyze diagnostic routing from the telematics interface to the safety domain. Assume telematics compromise; exclude cloud and brake-control software implementation.", components: ["Telematics unit", "Central gateway", "Braking ECU"], assets: [asset] })], controls: [control],
    architecture: {
      diagramName: "Training gateway trust boundaries",
      elements: [
        { id: tcu, name: "Telematics unit", kind: "process", description: "Assumed compromised entry point.", boundaries: ["Connectivity domain"] },
        { id: gateway, name: "Central gateway", kind: "process", description: "Diagnostic routing and authorization.", boundaries: ["Vehicle perimeter"] },
        { id: brakes, name: "Braking ECU", kind: "process", description: "Safety-domain diagnostic target.", boundaries: ["Safety domain"] },
      ], flows: [
        { id: uid("flw"), name: "Diagnostic request", sourceId: tcu, targetId: gateway, protocol: "Automotive Ethernet", crossesBoundary: true, authenticated: false, description: "Initial scenario: attacker-controlled request." },
        { id: uid("flw"), name: "Forwarded diagnostic request", sourceId: gateway, targetId: brakes, protocol: "CAN FD", crossesBoundary: true, authenticated: false, description: "Initial scenario before treatment: permissive routing." },
      ],
    },
  };
  project.functionalSafety = {
    ...functionalSafetyState(project),
    hazardousEvents: [newHazardousEvent({
      itemId: project.items[0].id, assetId: asset.id,
      title: "TRAINING DRAFT — braking unavailable during driving",
      malfunctioningBehavior: "Assumed interruption of the braking service following an unauthorized diagnostic request.",
      operationalSituation: "Fictional vehicle in motion approaching a stopped vehicle. Confirm speed, road conditions and exposure before rating.",
      hazard: "Vehicle cannot decelerate as requested.",
      harm: "Potential collision causing severe injury to occupants or other road users; teaching assumption only.",
      linkedDamageScenarioIds: [damage.id], createdAt: now, updatedAt: now,
      // The TARA safety impact is not an ASIL derivation. Leave all HARA inputs
      // unset so the safety engineer sees an honest draft and a blocking check.
    })],
  };
  project = ensureProjectContinuousAssurance(ensureProjectGovernance(project, now));
  project = addGovernanceMember(project, { name: "Training owner (synthetic)", role: "owner" }, undefined, now);
  project = recordTestEvidence(project, {
    title: "SYNTHETIC — unauthorized diagnostics rejected",
    type: "integration", outcome: "passed", executedAt: now, tool: "Illustrative training fixture — no test executed",
    notes: "Synthetic teaching record. Given the modeled allowlist and authorization, an unauthorized request is rejected and an authorized service request is allowed. No vehicle, ECU, bench or automated test was run. Replace these assumptions with real requirements, test steps, artifacts and results in a separate production assessment.",
    threatIds: [threat.id], controlIds: [control.id],
  }, project.governance!.activeMemberId, now);
  // Example bill of materials, created through the same lib calls as the Product assurance forms so the
  // audit history and seals verify. Names are generic on purpose; versions and the CVE id are synthetic.
  const actor = project.governance!.activeMemberId;
  const bom: Array<{ name: string; version: string; type: BomComponentType; supplier: string; purl: string; licenses: string[] }> = [
    { name: "Example RTOS", version: "4.2.0", type: "operatingSystem", supplier: "Synthetic RTOS vendor", purl: "pkg:generic/example-rtos@4.2.0", licenses: ["Apache-2.0"] },
    { name: "Example TLS library", version: "3.1.4", type: "library", supplier: "Synthetic open-source project", purl: "pkg:generic/example-tls@3.1.4", licenses: ["Apache-2.0"] },
    { name: "Example CAN stack", version: "2.0.1", type: "library", supplier: "Synthetic supplier", purl: "pkg:generic/example-can-stack@2.0.1", licenses: ["LicenseRef-Proprietary"] },
    { name: "Gateway routing firmware", version: "1.0.0", type: "firmware", supplier: "Training team (synthetic)", purl: "pkg:generic/gateway-routing-firmware@1.0.0", licenses: ["LicenseRef-Proprietary"] },
  ];
  for (const component of bom) project = addBomComponent(project, component, actor, now);
  const tls = project.continuousAssurance!.components.find((component) => component.name === "Example TLS library")!;
  project = addVulnerability(project, {
    cveId: "CVE-2026-0001",
    summary: "SYNTHETIC — certificate validation can be bypassed in the example TLS library before 3.1.5. Illustrative record for practising triage; not a real advisory.",
    severity: "high", cvssScore: 8.1, source: "Synthetic training advisory", componentIds: [tls.id], fixedVersion: "3.1.5",
  }, actor, now);
  return withRecordRefs(project);
}
