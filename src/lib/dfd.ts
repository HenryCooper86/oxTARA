// Automotive DFD threat generation. The rule pack is intentionally declarative:
// UI, reports and evidence can reference stable rule/version identifiers.

import type {
  Architecture,
  ArchElement,
  DataFlow,
  ElementKind,
  ElementSecurityProfile,
  FeasibilityMetrics,
  FlowSecurityProfile,
  StrideCat,
  ThreatScenario,
} from "./types";

export type TmtPriority = "critical" | "high" | "medium" | "low" | "informational";
export type ProtocolClass = "vehicleBus" | "diagnostic" | "internet" | "wireless" | "sensor" | "generic";

type FlowSecurityKey = keyof FlowSecurityProfile;
type ElementSecurityKey = keyof ElementSecurityProfile;

export interface GeneratedThreat {
  id: string;
  ruleId: string;
  rulePackId: string;
  rulePackVersion: string;
  stride: StrideCat;
  title: string;
  description: string;
  priority: TmtPriority;
  attackMethod: string;
  recommendation: string;
  feasibility: FeasibilityMetrics;
  interaction: {
    sourceId: string;
    targetId?: string;
    flowId?: string;
    label: string;
  };
}

type ArchitectureThreatSource = NonNullable<ThreatScenario["architectureSource"]>;

/**
 * Version-agnostic identity for one rule finding on one architecture entity.
 *
 * `GeneratedThreat.id` deliberately includes the rule-pack version because it is
 * provenance. It must not be used as the import/dedupe key: a version bump would make
 * the same rule on the same flow look new and duplicate the threat in TARA. These two
 * helpers keep provenance and entity identity separate.
 */
function ruleEntityIdentity(source: {
  rulePackId: string;
  ruleId: string;
  flowId?: string;
  elementIds: string[];
}): string | null {
  if (source.flowId) return `${source.rulePackId}:${source.ruleId}:flow:${source.flowId}`;
  const elementIds = [...new Set(source.elementIds.filter(Boolean))].sort();
  return elementIds.length ? `${source.rulePackId}:${source.ruleId}:element:${elementIds.join(",")}` : null;
}

export function generatedThreatIdentity(threat: GeneratedThreat): string {
  return ruleEntityIdentity({
    rulePackId: threat.rulePackId,
    ruleId: threat.ruleId,
    flowId: threat.interaction.flowId,
    elementIds: [threat.interaction.sourceId, threat.interaction.targetId].filter((id): id is string => Boolean(id)),
  }) ?? threat.id;
}

export function architectureThreatIdentity(source: ArchitectureThreatSource): string | null {
  return ruleEntityIdentity(source);
}

export interface ModelMessage {
  id: string;
  severity: "error" | "warning" | "info";
  title: string;
  detail: string;
  entity?: { kind: "element" | "flow"; id: string };
}

interface FlowRuleClause {
  sourceKinds?: ElementKind[];
  targetKinds?: ElementKind[];
  protocolClasses?: ProtocolClass[];
  crossesBoundary?: boolean;
  missingFlowSecurity?: FlowSecurityKey[];
}

interface RuleText {
  title: string;
  description: string;
  attackMethod: string;
  recommendation: string;
}

interface FlowThreatRule extends RuleText {
  scope: "flow";
  id: string;
  stride: StrideCat;
  anyOf: FlowRuleClause[];
  priority: { default: TmtPriority; safetyCritical?: TmtPriority };
}

interface ElementThreatRule extends RuleText {
  scope: "element";
  id: string;
  stride: StrideCat;
  elementKinds: ElementKind[];
  missingElementSecurity: ElementSecurityKey[];
  priority: { default: TmtPriority; safetyCritical?: TmtPriority };
}

export type AutomotiveThreatRule = FlowThreatRule | ElementThreatRule;

export const AUTOMOTIVE_RULE_PACK: {
  manifest: { id: string; name: string; version: string; methodology: string };
  rules: AutomotiveThreatRule[];
} = {
  manifest: {
    id: "tara-automotive-dfd",
    name: "oxTARA Automotive DFD",
    // 1.1.0 — the generated attack-feasibility ratings were corrected (see GENERATED_FEASIBILITY
    // below). The version is rendered as "Deterministic provenance" and stamped on every finding,
    // so it has to move whenever the same rule on the same flow would now produce a different
    // rating; otherwise two projects both stamped v1.0.0 could hold contradictory ratings.
    // Bump this in the same commit as any change to a rule, a priority or GENERATED_FEASIBILITY.
    //
    // Import/dedupe does NOT use this versioned id. `generatedThreatIdentity` and
    // `architectureThreatIdentity` match on rulePackId + ruleId + scope + entity id, so a bump is
    // surfaced as an update and cannot silently create a second TARA threat. Architecture.tsx's
    // explicit update action refreshes the generated fields while preserving engineer decisions.
    version: "1.1.0",
    methodology: "STRIDE per interaction with automotive protocol and trust-boundary context",
  },
  rules: [
    {
      scope: "flow",
      id: "AUTO-S-001",
      stride: "spoofing",
      anyOf: [
        { sourceKinds: ["externalInteractor"], missingFlowSecurity: ["sourceAuthenticated"] },
        { crossesBoundary: true, missingFlowSecurity: ["sourceAuthenticated"] },
        { protocolClasses: ["vehicleBus", "wireless", "internet"], missingFlowSecurity: ["sourceAuthenticated"] },
      ],
      priority: { default: "high", safetyCritical: "critical" },
      title: "Spoofed {source} messages to {target}",
      description: "An attacker can impersonate {source} and inject forged {protocol} messages that {target} accepts as genuine.",
      attackMethod: "Inject or replay forged {protocol} traffic on the interaction between {source} and {target}.",
      recommendation: "Authenticate the sender, freshness-protect messages, and allow-list traffic at the receiving gateway or ECU.",
    },
    {
      scope: "flow",
      id: "AUTO-T-001",
      stride: "tampering",
      anyOf: [
        { missingFlowSecurity: ["integrityProtected"] },
        { protocolClasses: ["vehicleBus"] },
      ],
      priority: { default: "high", safetyCritical: "critical" },
      title: "Tampering with {protocol} in transit to {target}",
      description: "An attacker can modify {protocol} data between {source} and {target}, changing values or commands before they are consumed.",
      attackMethod: "Intercept and rewrite {protocol} frames or packets in transit to alter the data received by {target}.",
      recommendation: "Provide end-to-end integrity protection and validate message range, sequence, source and freshness at the receiver.",
    },
    {
      scope: "flow",
      id: "AUTO-R-001",
      stride: "repudiation",
      anyOf: [
        { crossesBoundary: true, missingFlowSecurity: ["auditLogged"] },
      ],
      priority: { default: "low" },
      title: "Repudiation of {flow} across a trust boundary",
      description: "The parties may deny sending or receiving {flow} because the cross-boundary interaction lacks a tamper-evident audit record.",
      attackMethod: "Perform an action through {source} that cannot later be reliably attributed to a sender or receiving component.",
      recommendation: "Record tamper-evident audit events with authenticated source, timestamp, outcome and a privacy-safe event summary.",
    },
    {
      scope: "flow",
      id: "AUTO-I-001",
      stride: "informationDisclosure",
      anyOf: [
        { crossesBoundary: true, missingFlowSecurity: ["confidentialityProtected"] },
        { protocolClasses: ["wireless", "internet"], missingFlowSecurity: ["confidentialityProtected"] },
      ],
      priority: { default: "medium", safetyCritical: "high" },
      title: "Disclosure of {flow} between {source} and {target}",
      description: "Interception of {protocol} may expose credentials, location, vehicle state, personal data or proprietary signals.",
      attackMethod: "Passively capture or actively proxy {protocol} using a network tap, radio receiver or man-in-the-middle position.",
      recommendation: "Encrypt sensitive data in transit, minimize payload exposure and rotate or pseudonymize identifiers where possible.",
    },
    {
      scope: "flow",
      id: "AUTO-D-001",
      stride: "denialOfService",
      anyOf: [
        { sourceKinds: ["externalInteractor"], missingFlowSecurity: ["rateLimited"] },
        { crossesBoundary: true, missingFlowSecurity: ["rateLimited"] },
        { protocolClasses: ["vehicleBus", "wireless"], missingFlowSecurity: ["rateLimited"] },
      ],
      priority: { default: "medium", safetyCritical: "high" },
      title: "Denial of service on {target} via {protocol}",
      description: "An attacker can flood, jam or repeatedly trigger {flow}, starving {target} of legitimate processing or communication capacity.",
      attackMethod: "Flood {protocol} with high-priority, malformed or high-cost messages, or jam the physical or radio channel.",
      recommendation: "Rate-limit and filter traffic, isolate fault domains, monitor resource use, and define a safe degraded operating mode.",
    },
    {
      scope: "flow",
      id: "AUTO-E-001",
      stride: "elevationOfPrivilege",
      anyOf: [
        { sourceKinds: ["externalInteractor"], targetKinds: ["process"], missingFlowSecurity: ["destinationAuthenticated"] },
        { protocolClasses: ["diagnostic"], targetKinds: ["process"], missingFlowSecurity: ["destinationAuthenticated"] },
      ],
      priority: { default: "high", safetyCritical: "critical" },
      title: "Compromise of {target} through {source}",
      description: "An attacker can exploit the {protocol} interface to gain privileged control of {target}, unlock diagnostics or install unauthorized software.",
      attackMethod: "Abuse privileged diagnostics, a parser flaw or an update path exposed through {protocol} to execute attacker-controlled code.",
      recommendation: "Enforce secure boot and signed software, authenticate privileged sessions, rate-limit unlock attempts and minimize exposed services.",
    },
    {
      scope: "element",
      id: "AUTO-I-002",
      stride: "informationDisclosure",
      elementKinds: ["dataStore"],
      missingElementSecurity: ["encryptedAtRest"],
      priority: { default: "medium", safetyCritical: "high" },
      title: "Disclosure of data at rest in {source}",
      description: "Sensitive information stored in {source} may be extracted through physical access, a memory dump or unauthorized logical access.",
      attackMethod: "Read storage contents directly or query the data store without sufficient authorization.",
      recommendation: "Encrypt data at rest, protect keys in hardware, enforce least privilege and minimize retention.",
    },
  ],
};

const PROCESS_WORDS = [
  "ecu", "gateway", "tcu", "telematics", "infotainment", "ivi", "head unit", "adas",
  "camera", "lidar", "radar", "sensor fusion", "brake", "braking", "steering", "airbag",
  "bms", "battery", "keyless", "v2x", "dsrc", "obd", "usb", "hmi", "actuator", "ad ecu",
  "lka", "acc ecu", "lock", "gps receiver", "charging", "evse", "diagnostic", "cluster",
  "controller", "module", "unit", "sensor", "perception",
];
const DATASTORE_WORDS = [
  "data store", "database", "maps", "log", "telemetry", "storage", "profile",
  "credentials", "config", "certificate", "sensor data", "camera data", "record",
];
const EXTERNAL_WORDS = [
  "server", "cloud", "backend", "driver", "passenger", "environment", "update server",
  "v2v", "internet", "network", "mobile app", "phone", "remote", "charger", "charging station",
  "base station", "diagnostic tool", "tester", "external", "infrastructure", "api",
];

const VEHICLE_BUS = ["can", "lin", "flexray", "some/ip", "ethernet"];
const DIAGNOSTIC = ["uds", "xcp", "ccp", "doip", "obd"];
const INTERNET = ["http", "https", "tls", "mqtt", "websocket", "cellular", "lte", "5g", "4g", "3g"];
const WIRELESS = ["wifi", "wi-fi", "bluetooth", "v2x", "dsrc", "rf", "nfc", "keyless", "gps"];
const SENSOR = ["sensor", "camera", "radar", "lidar", "ultrasonic", "gnss"];

const includesAny = (value: string, words: string[]) => words.some((word) => value.includes(word));

// Bare substring matching misclassified whole product names: the letters
// k-e-y inside "Keyless Entry Module" made a process look like a data store,
// and the wrong kind changes which threat rules fire. Kind words therefore
// match on token boundaries, with an optional trailing plural "s" per token
// so "Actuators" still matches "actuator".
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordPattern = (phrase: string) => new RegExp(
  `\\b${phrase.split(/[^a-z0-9]+/).filter(Boolean).map((token) => `${escapeRegExp(token)}s?`).join("[^a-z0-9]+")}\\b`,
);
const matchesAnyWord = (value: string, words: string[]) => words.some((word) => wordPattern(word).test(value));

export function elementKindFor(name: string): ElementKind {
  const normalized = name.toLowerCase();
  if (matchesAnyWord(normalized, DATASTORE_WORDS)) return "dataStore";
  if (matchesAnyWord(normalized, EXTERNAL_WORDS)) return "externalInteractor";
  if (matchesAnyWord(normalized, PROCESS_WORDS)) return "process";
  return "process";
}

export function protocolClasses(protocol: string): ProtocolClass[] {
  const normalized = protocol.toLowerCase();
  const classes: ProtocolClass[] = [];
  if (includesAny(normalized, VEHICLE_BUS)) classes.push("vehicleBus");
  if (includesAny(normalized, DIAGNOSTIC)) classes.push("diagnostic");
  if (includesAny(normalized, INTERNET)) classes.push("internet");
  if (includesAny(normalized, WIRELESS)) classes.push("wireless");
  if (includesAny(normalized, SENSOR)) classes.push("sensor");
  return classes.length ? classes : ["generic"];
}

function safetyCritical(element: ArchElement): boolean {
  if (element.security?.safetyCritical !== undefined) return element.security.safetyCritical;
  return includesAny(element.name.toLowerCase(), [
    "brake", "braking", "steering", "actuator", "airbag", "sensor fusion", "bms",
    "powertrain", "chassis", "adas", "lka",
  ]);
}

function flowSecurityValue(flow: DataFlow, key: FlowSecurityKey): boolean {
  const explicit = flow.security?.[key];
  if (explicit !== undefined) return explicit;
  if (key === "sourceAuthenticated" || key === "destinationAuthenticated" || key === "integrityProtected") {
    return flow.authenticated;
  }
  return false;
}

function elementSecurityValue(element: ArchElement, key: ElementSecurityKey): boolean {
  if (key === "safetyCritical") return safetyCritical(element);
  return Boolean(element.security?.[key]);
}

function clauseMatches(clause: FlowRuleClause, flow: DataFlow, source: ArchElement, target: ArchElement): boolean {
  if (clause.sourceKinds && !clause.sourceKinds.includes(source.kind)) return false;
  if (clause.targetKinds && !clause.targetKinds.includes(target.kind)) return false;
  if (clause.crossesBoundary !== undefined && flow.crossesBoundary !== clause.crossesBoundary) return false;
  if (clause.protocolClasses) {
    const current = protocolClasses(flow.protocol);
    if (!clause.protocolClasses.some((value) => current.includes(value))) return false;
  }
  if (clause.missingFlowSecurity && !clause.missingFlowSecurity.every((key) => !flowSecurityValue(flow, key))) return false;
  return true;
}

/**
 * Attack-feasibility value a generated threat starts from, keyed by its rule's TMT priority.
 *
 * DIRECTION — this is the thing to get right. These are ISO/SAE 21434 *feasibility* values, not
 * attacker effort. A 5 means the attack is easy to mount, which is why `RISK_MATRIX`'s rows
 * ascend in feasibility (row 5 carries the highest risks) and `FEAS_LEVEL_LABELS[5]` reads
 * "very high". A `critical` rule must therefore score HIGH here, not low. This table previously
 * ran the other way -- it was written on the attacker-effort convention that the five metric
 * names ("elapsed time", "specialist expertise", "equipment") naturally suggest -- which
 * inverted the risk of every generated threat.
 *
 * The value is the priority's own rank, used as a PROXY pending engineer refinement -- generated
 * threats are created with status "needsInvestigation" precisely because nobody has rated them
 * yet. It is not an alignment with `TMT_PRIORITY_LABELS`, and an earlier version of this comment
 * was wrong to argue from that table: `TMT_PRIORITY_LABELS` is `Record<RiskValue, string>`, a
 * RISK label table. Feasibility and risk are different axes. Tying a feasibility value to a risk
 * rank double-counts severity, because `riskValue(af, impact)` folds impact in afterwards. The
 * rank is used here only because it is a defensible ordering to start an engineer from, not
 * because the two scales mean the same thing.
 *
 * `feasibilityFor` writes this one value into all five metrics rather than varying them. Two
 * reasons, both deliberate:
 *   - `attackFeasibility` aggregates by `max` or `average` depending on a Settings toggle.
 *     Uniform metrics give the same answer either way, so a generated rating cannot change
 *     meaning when a user flips that switch.
 *   - The report USED TO read the two aggregations from different places: `engine.ts` rendered
 *     attack feasibility with the Settings method in report sections 2 and 3, while
 *     `attackPathRisk` -- and so `threatRisk` and every treatment gate -- hardcoded `"max"`.
 *     Under `average`, varied metrics would then let one generated finding print risk 4 in
 *     section 2 and risk 2 in section 3 of the same signed document. That split is CLOSED:
 *     `attackPathRisk` now takes the configured method, so both sides of the report agree by
 *     construction. Uniform metrics remain the right choice here regardless -- they keep a
 *     generated rating meaning the same thing whichever method a reader has selected.
 *
 *     The same split also landed WITHIN section 3, where the two numbers are adjacent: the
 *     threat header printed `threatRisk` (max-based, always) and the attack-path table directly
 *     beneath it printed a per-path value computed from the Settings method, so under `average`
 *     a reader saw "risk value 4" on the threat line and "2" on the only row under it, four
 *     lines apart on the same page. Both are closed by the same change -- every one of those
 *     call sites now takes the one configured method. Uniform metrics are belt-and-braces here,
 *     not the only thing standing between a signed report and a self-contradiction.
 *
 * What uniformity is NOT is epistemic modesty. Writing `5` into all five for `critical` asserts
 * `equipment: 5` ("no specialised equipment") and `knowledge: 5` ("no insider knowledge") -- a
 * STRONGER unearned claim than a varied table would make, not a weaker one. The justification is
 * the aggregation consistency above; the placeholder status is carried by
 * status "needsInvestigation", not by the numbers.
 *
 * `informational: 1` is the one entry that needs a caveat. `RISK_MATRIX`'s first row is
 * [1, 1, 1, 2, 2] -- every cell acceptable -- so a finding rated 1 can never require a treatment
 * decision, not even against a damage scenario at impact 5. That is the right behaviour for a
 * priority meaning "this is a note, not a risk", and no rule in AUTOMOTIVE_RULE_PACK declares it,
 * so nothing reaches it today. It is kept at 1 rather than bumped to 2, which would collide with
 * `low` and force the strictly-decreasing invariant to be relaxed. If a rule ever starts emitting
 * `informational`, dfd.test.ts fails and that decision has to be revisited deliberately.
 *
 * dfd.test.ts holds a literal duplicate of this table, so a change here cannot pass silently.
 */
export const GENERATED_FEASIBILITY: Record<TmtPriority, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  informational: 1,
};

function feasibilityFor(priority: TmtPriority): FeasibilityMetrics {
  const value = GENERATED_FEASIBILITY[priority];
  return {
    elapsedTime: value,
    specialistExpertise: value,
    knowledge: value,
    windowOfOpportunity: value,
    equipment: value,
  };
}

function render(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-z]+)\}/gi, (match, key: string) => values[key] ?? match);
}

function generatedFromFlow(rule: FlowThreatRule, flow: DataFlow, source: ArchElement, target: ArchElement): GeneratedThreat {
  const priority = safetyCritical(target) && rule.priority.safetyCritical ? rule.priority.safetyCritical : rule.priority.default;
  const values = {
    source: source.name,
    target: target.name,
    protocol: flow.protocol || "data flow",
    flow: flow.name || flow.protocol || "data flow",
  };
  return {
    id: `${AUTOMOTIVE_RULE_PACK.manifest.version}:${rule.id}:flow:${flow.id}`,
    ruleId: rule.id,
    rulePackId: AUTOMOTIVE_RULE_PACK.manifest.id,
    rulePackVersion: AUTOMOTIVE_RULE_PACK.manifest.version,
    stride: rule.stride,
    title: render(rule.title, values),
    description: render(rule.description, values),
    priority,
    attackMethod: render(rule.attackMethod, values),
    recommendation: render(rule.recommendation, values),
    feasibility: feasibilityFor(priority),
    interaction: {
      sourceId: source.id,
      targetId: target.id,
      flowId: flow.id,
      label: `${source.name} → ${target.name} · ${flow.protocol || "data"}`,
    },
  };
}

function generatedFromElement(rule: ElementThreatRule, element: ArchElement): GeneratedThreat {
  const priority = safetyCritical(element) && rule.priority.safetyCritical ? rule.priority.safetyCritical : rule.priority.default;
  const values = { source: element.name, target: element.name, protocol: "local access", flow: element.name };
  return {
    id: `${AUTOMOTIVE_RULE_PACK.manifest.version}:${rule.id}:element:${element.id}`,
    ruleId: rule.id,
    rulePackId: AUTOMOTIVE_RULE_PACK.manifest.id,
    rulePackVersion: AUTOMOTIVE_RULE_PACK.manifest.version,
    stride: rule.stride,
    title: render(rule.title, values),
    description: render(rule.description, values),
    priority,
    attackMethod: render(rule.attackMethod, values),
    recommendation: render(rule.recommendation, values),
    feasibility: feasibilityFor(priority),
    interaction: { sourceId: element.id, label: element.name },
  };
}

export function generateThreatsFromArchitecture(architecture: Architecture): GeneratedThreat[] {
  const generated: GeneratedThreat[] = [];
  const byId = new Map(architecture.elements.map((element) => [element.id, element]));
  const flowRules = AUTOMOTIVE_RULE_PACK.rules.filter((rule): rule is FlowThreatRule => rule.scope === "flow");
  const elementRules = AUTOMOTIVE_RULE_PACK.rules.filter((rule): rule is ElementThreatRule => rule.scope === "element");

  for (const flow of architecture.flows) {
    const source = byId.get(flow.sourceId);
    const target = byId.get(flow.targetId);
    if (!source || !target || source.security?.outOfScope || target.security?.outOfScope) continue;
    for (const rule of flowRules) {
      if (rule.anyOf.some((clause) => clauseMatches(clause, flow, source, target))) {
        generated.push(generatedFromFlow(rule, flow, source, target));
      }
    }
  }

  for (const element of architecture.elements) {
    if (element.security?.outOfScope) continue;
    for (const rule of elementRules) {
      if (rule.elementKinds.includes(element.kind) && rule.missingElementSecurity.every((key) => !elementSecurityValue(element, key))) {
        generated.push(generatedFromElement(rule, element));
      }
    }
  }

  return generated;
}

export function validateArchitecture(architecture: Architecture): ModelMessage[] {
  const messages: ModelMessage[] = [];
  const byId = new Map(architecture.elements.map((element) => [element.id, element]));
  const connected = new Set<string>();

  if (architecture.elements.length === 0) {
    messages.push({ id: "empty", severity: "error", title: "Architecture is empty", detail: "Add at least two elements and connect them with a data flow." });
    return messages;
  }

  for (const flow of architecture.flows) {
    if (!byId.has(flow.sourceId) || !byId.has(flow.targetId)) {
      messages.push({ id: `broken-${flow.id}`, severity: "error", title: "Broken data flow", detail: `${flow.name || "A flow"} references an element that no longer exists.`, entity: { kind: "flow", id: flow.id } });
      continue;
    }
    connected.add(flow.sourceId);
    connected.add(flow.targetId);
    if (flow.crossesBoundary && !flowSecurityValue(flow, "sourceAuthenticated")) {
      messages.push({ id: `auth-${flow.id}`, severity: "warning", title: "Cross-boundary sender is not authenticated", detail: `${flow.name || flow.protocol} can generate spoofing threats.`, entity: { kind: "flow", id: flow.id } });
    }
  }

  for (const element of architecture.elements) {
    if (element.kind !== "trustBoundary" && !connected.has(element.id)) {
      messages.push({ id: `isolated-${element.id}`, severity: "warning", title: "Element has no data flows", detail: `${element.name} is isolated and will not participate in interaction threat generation.`, entity: { kind: "element", id: element.id } });
    }
    if (element.security?.outOfScope && !element.security.outOfScopeReason?.trim()) {
      messages.push({ id: `scope-${element.id}`, severity: "error", title: "Out-of-scope rationale required", detail: `${element.name} is excluded without an engineering justification.`, entity: { kind: "element", id: element.id } });
    }
  }

  if (architecture.flows.length > 0 && !architecture.flows.some((flow) => flow.crossesBoundary)) {
    messages.push({ id: "no-boundary", severity: "info", title: "No boundary crossings identified", detail: "Confirm whether every interaction remains inside one trust zone." });
  }
  return messages;
}

export function flowSecurityCoverage(flow: DataFlow): { protected: number; total: number; missing: string[] } {
  const checks: Array<[FlowSecurityKey, string]> = [
    ["sourceAuthenticated", "source authentication"],
    ["destinationAuthenticated", "destination authentication"],
    ["confidentialityProtected", "confidentiality"],
    ["integrityProtected", "integrity"],
    ["replayProtected", "replay protection"],
    ["rateLimited", "rate limiting"],
    ["auditLogged", "audit logging"],
  ];
  const missing = checks.filter(([key]) => !flowSecurityValue(flow, key)).map(([, label]) => label);
  return { protected: checks.length - missing.length, total: checks.length, missing };
}

export const ARCH_ELEMENT_SUGGESTIONS: { name: string; kind: ElementKind }[] = [
  { name: "Central Gateway", kind: "process" },
  { name: "Telematics Unit (TCU)", kind: "process" },
  { name: "Infotainment (IVI)", kind: "process" },
  { name: "ADAS / Sensor Fusion ECU", kind: "process" },
  { name: "Braking ECU", kind: "process" },
  { name: "Steering ECU", kind: "process" },
  { name: "Camera", kind: "process" },
  { name: "Radar", kind: "process" },
  { name: "LiDAR", kind: "process" },
  { name: "Battery Management (BMS)", kind: "process" },
  { name: "Keyless Entry Module", kind: "process" },
  { name: "V2X / DSRC Unit", kind: "process" },
  { name: "OBD-II Port", kind: "process" },
  { name: "Actuators", kind: "process" },
  { name: "HMI / Cluster", kind: "process" },
  { name: "Firmware Data Store", kind: "dataStore" },
  { name: "Map Data Store", kind: "dataStore" },
  { name: "Telemetry / Log Store", kind: "dataStore" },
  { name: "Driver", kind: "externalInteractor" },
  { name: "Passenger", kind: "externalInteractor" },
  { name: "Environment", kind: "externalInteractor" },
  { name: "OTA / Firmware Update Server", kind: "externalInteractor" },
  { name: "Cloud / Connected Services Backend", kind: "externalInteractor" },
  { name: "Mobile App", kind: "externalInteractor" },
  { name: "EV Charging Station", kind: "externalInteractor" },
  { name: "V2V / Other Vehicle", kind: "externalInteractor" },
];

export const PROTOCOL_SUGGESTIONS = [
  "CAN", "CAN FD", "Ethernet", "Automotive Ethernet", "FlexRay", "LIN", "UDS", "DoIP", "XCP", "CCP",
  "HTTP", "HTTPS", "mTLS / HTTPS", "MQTT", "GPS", "Sensor data", "Bluetooth", "Wi-Fi", "Cellular (4G/5G)",
  "V2X / DSRC", "PLC / ISO 15118",
];

export const BOUNDARY_SUGGESTIONS = [
  "Vehicle perimeter", "Internet boundary", "Environment boundary", "Cloud boundary",
  "Safety domain", "Infotainment domain", "Powertrain domain", "Chassis domain",
];
