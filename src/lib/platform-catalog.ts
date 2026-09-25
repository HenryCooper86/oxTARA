// oxTARA — vendor platform packs: curated Horizon Robotics and D-Robotics asset/threat
// templates for analyses built on those platforms.
//
// PLACEMENT RULE — these templates deliberately live outside `ASSET_TEMPLATES`. They never feed
// `matchTemplates`, `templateFor`, `suggest*` or the offline QA fallback: vendor content must
// enter an analysis only through an explicit Threat library action, never through automatic
// matching. The `keywords` below document each platform's vocabulary for in-pack search only.
//
// HONESTY RULE — vendor facts stay at the level of public product material (product names,
// silicon/software families). Nothing here asserts vendor security features (secure boot, TEE,
// crypto engines): platform internals are not public, so mitigations read as recommended
// controls, not descriptions of shipped ones. Feasibility numbers are analyst-adjustable
// defaults exactly like the built-in catalog's.
//
// Feasibility direction convention: see the anchor comment at the top of catalog.ts (~line 37).
// platform-catalog.test.ts fingerprints every number in this file; changing one is a deliberate
// act that re-pins the test.
import type { AssetTemplate } from "./catalog";
import { addBomComponent } from "./continuous-assurance";
import { uid } from "./engine";
import type { Architecture, BomComponentScope, BomComponentType, Project } from "./types";
import type { ElementKind } from "./types";
import type { FeasibilityMetrics } from "./types";

export interface PlatformPack {
  id: string;
  vendor: string;
  blurb: string;
  templates: AssetTemplate[];
  architectures: ArchitectureTemplate[];
  bomPreset: BomPresetComponent[];
}

// ------------------------------------------------------------------ architecture starters

/**
 * A DFD starting point, pure data: elements carry boundary NAME tags (geometry synthesizes
 * from them via resolveRegions, exactly as pre-geometry projects behave) and flows reference
 * elements by name — ids are minted fresh by applyArchitectureTemplate on every apply.
 *
 * HONESTY RULE — no element ships a pre-set security profile: modeled controls are the
 * analyst's claims about a real product, so a starter leaves them unset. A flow is marked
 * authenticated only where the named protocol authenticates by construction (mTLS/HTTPS,
 * WebRTC sessions); everything else stays unauthenticated and surfaces the rule pack's
 * warnings as honest starting gaps. platform-catalog.test.ts pins both rules.
 */
export interface ArchitectureTemplateElement {
  name: string;
  kind: ElementKind;
  description: string;
  boundaries: string[];
  /** Exact name of a pack asset template this element represents; linked on apply when the
   *  analysis already contains an asset by that name (exact matches only — never fuzzy). */
  assetTemplate?: string;
}

export interface ArchitectureTemplateFlow {
  name: string;
  source: string; // element name within this template
  target: string;
  protocol: string;
  crossesBoundary: boolean;
  authenticated: boolean;
  description: string;
}

export interface ArchitectureTemplate {
  id: string;
  name: string;
  version: string;
  description: string;
  elements: ArchitectureTemplateElement[];
  flows: ArchitectureTemplateFlow[];
}

const JOURNEY_ADAS_ARCHITECTURE: ArchitectureTemplate = {
  id: "arch-journey-adas-domain-controller",
  name: "Journey-class ADAS domain controller",
  version: "1.0.0",
  description: "Perception compute on a Journey-class platform: sensor input, model deployment through the update path, in-domain actuation and diagnostics.",
  elements: [
    { name: "ADAS sensor suite (camera / radar / LiDAR)", kind: "process", description: "Environment sensing feeding the perception platform.", boundaries: ["Vehicle perimeter"] },
    { name: "ADAS compute platform (Journey-class)", kind: "process", description: "Perception and planning on the vendor's automotive-grade compute; neural workloads on the BPU.", boundaries: ["Vehicle perimeter", "Safety domain"], assetTemplate: "Horizon Journey ADAS platform" },
    { name: "Perception model & calibration store", kind: "dataStore", description: "Deployed neural models, weights and calibration data.", boundaries: ["Safety domain"] },
    { name: "Telematics control unit", kind: "process", description: "Cellular vehicle edge for cloud connectivity.", boundaries: ["Vehicle perimeter"] },
    { name: "Central gateway / zonal controller", kind: "process", description: "Cross-domain routing and policy enforcement.", boundaries: ["Vehicle perimeter", "Safety domain"] },
    { name: "Chassis control (braking / steering)", kind: "process", description: "Safety-relevant motion controllers receiving ADAS requests.", boundaries: ["Safety domain"] },
    { name: "Driver HMI / cluster", kind: "process", description: "Driver warnings, takeover requests and ADAS status display.", boundaries: ["Vehicle perimeter"] },
    { name: "Diagnostic interface (OBD-II / DoIP)", kind: "process", description: "Physical and remote diagnostic access path.", boundaries: ["Vehicle perimeter"] },
    { name: "OTA & model update backend", kind: "externalInteractor", description: "Vendor/OEM backend distributing firmware and perception models.", boundaries: [] },
    { name: "Fleet / connected services cloud", kind: "externalInteractor", description: "Telemetry, fleet operations and monitoring.", boundaries: [] },
  ],
  flows: [
    { name: "Firmware & model updates", source: "OTA & model update backend", target: "Telematics control unit", protocol: "mTLS / HTTPS", crossesBoundary: true, authenticated: true, description: "Signed firmware and perception-model packages." },
    { name: "Update forwarding", source: "Telematics control unit", target: "Central gateway / zonal controller", protocol: "Automotive Ethernet", crossesBoundary: false, authenticated: false, description: "Update payloads routed on towards the domains." },
    { name: "Vehicle state & diagnostics", source: "Central gateway / zonal controller", target: "ADAS compute platform (Journey-class)", protocol: "CAN FD", crossesBoundary: false, authenticated: false, description: "Vehicle state consumed by planning." },
    { name: "Raw sensor streams", source: "ADAS sensor suite (camera / radar / LiDAR)", target: "ADAS compute platform (Journey-class)", protocol: "Sensor data", crossesBoundary: true, authenticated: false, description: "Unauthenticated sensor links into the perception platform." },
    { name: "Model loading", source: "Perception model & calibration store", target: "ADAS compute platform (Journey-class)", protocol: "Local I/O", crossesBoundary: false, authenticated: false, description: "Models loaded into the perception runtime." },
    { name: "ADAS actuation requests", source: "ADAS compute platform (Journey-class)", target: "Chassis control (braking / steering)", protocol: "CAN FD", crossesBoundary: false, authenticated: false, description: "In-domain motion requests to the chassis controllers." },
    { name: "Warnings & takeover requests", source: "ADAS compute platform (Journey-class)", target: "Driver HMI / cluster", protocol: "Automotive Ethernet", crossesBoundary: true, authenticated: false, description: "Safety-relevant outputs leaving the ADAS domain." },
    { name: "UDS diagnostic sessions", source: "Diagnostic interface (OBD-II / DoIP)", target: "Central gateway / zonal controller", protocol: "UDS", crossesBoundary: false, authenticated: false, description: "Diagnostic access into the gateway." },
    { name: "Telemetry & events", source: "Telematics control unit", target: "Fleet / connected services cloud", protocol: "mTLS / HTTPS", crossesBoundary: true, authenticated: true, description: "Vehicle telemetry uplink." },
  ],
};

const RDK_ROBOT_ARCHITECTURE: ArchitectureTemplate = {
  id: "arch-rdk-robot-platform",
  name: "RDK robot reference platform",
  version: "1.0.0",
  description: "A robot on an RDK compute board: sensors and ROS 2 navigation, teleoperation and fleet links, exposed development interfaces, independent safety stop.",
  elements: [
    { name: "Robot sensor suite (camera / LiDAR)", kind: "process", description: "Environment sensing for navigation.", boundaries: ["Robot perimeter"] },
    { name: "RDK compute board", kind: "process", description: "Perception and navigation on the BPU; ROS 2 robot software.", boundaries: ["Robot perimeter", "Motion domain"], assetTemplate: "D-Robotics RDK developer kit" },
    { name: "Model & map store", kind: "dataStore", description: "Navigation models, maps and captured data.", boundaries: ["Robot perimeter"] },
    { name: "Drive & actuator controller", kind: "process", description: "Motor controllers executing motion commands.", boundaries: ["Motion domain"] },
    { name: "Operator console (teleoperation)", kind: "externalInteractor", description: "Remote operator monitoring and driving the robot.", boundaries: [] },
    { name: "Fleet / cloud services", kind: "externalInteractor", description: "Fleet management, map updates and monitoring.", boundaries: [] },
    { name: "Development interface (SSH / serial)", kind: "process", description: "Board engineering interfaces as commonly exposed in the field.", boundaries: ["Robot perimeter"] },
    { name: "Safety stop controller", kind: "process", description: "Independent emergency-stop path.", boundaries: ["Motion domain"] },
  ],
  flows: [
    { name: "Teleoperation commands", source: "Operator console (teleoperation)", target: "RDK compute board", protocol: "HTTPS / WebRTC", crossesBoundary: true, authenticated: true, description: "Authenticated operator command channel." },
    { name: "Camera & telemetry streams", source: "RDK compute board", target: "Operator console (teleoperation)", protocol: "HTTPS / WebRTC", crossesBoundary: true, authenticated: true, description: "Live streams to the operator." },
    { name: "Software & model updates", source: "Fleet / cloud services", target: "RDK compute board", protocol: "mTLS / HTTPS", crossesBoundary: true, authenticated: true, description: "Signed robot software and model updates." },
    { name: "Fleet telemetry", source: "RDK compute board", target: "Fleet / cloud services", protocol: "mTLS / HTTPS", crossesBoundary: true, authenticated: true, description: "Robot state and location reporting." },
    { name: "Sensor streams", source: "Robot sensor suite (camera / LiDAR)", target: "RDK compute board", protocol: "Sensor data", crossesBoundary: false, authenticated: false, description: "Unauthenticated sensor links into navigation." },
    { name: "Model & map access", source: "Model & map store", target: "RDK compute board", protocol: "Local I/O", crossesBoundary: false, authenticated: false, description: "Models and maps loaded by the navigation stack." },
    { name: "Motion commands", source: "RDK compute board", target: "Drive & actuator controller", protocol: "CAN", crossesBoundary: true, authenticated: false, description: "Unauthenticated motion requests into the motion domain." },
    { name: "Engineering access", source: "Development interface (SSH / serial)", target: "RDK compute board", protocol: "SSH", crossesBoundary: false, authenticated: false, description: "Developer access as commonly left exposed." },
    { name: "Emergency stop", source: "Safety stop controller", target: "Drive & actuator controller", protocol: "Hardwired I/O", crossesBoundary: false, authenticated: false, description: "Independent hardware stop path to the drive controllers." },
  ],
};

/** Mint a fresh Architecture from a template: new ids on every apply, name references
 *  resolved, provenance stamped into the previously-unused `Architecture.template` field.
 *  `resolveAssetId` optionally maps an element's `assetTemplate` to an existing asset id —
 *  the same link the element editor's picker writes; assets are never created or mutated. */
export function applyArchitectureTemplate(
  t: ArchitectureTemplate,
  resolveAssetId?: (assetTemplateName: string) => string | undefined,
): Architecture {
  const idByName = new Map(t.elements.map((element) => [element.name, uid("elm")]));
  const endpointId = (flow: ArchitectureTemplateFlow, name: string): string => {
    const id = idByName.get(name);
    if (!id) throw new Error(`architecture template "${t.id}" flow "${flow.name}" references unknown element "${name}"`);
    return id;
  };
  const assetIdFor = (element: ArchitectureTemplateElement): string | undefined => {
    if (!element.assetTemplate || !resolveAssetId) return undefined;
    const id = resolveAssetId(element.assetTemplate);
    return id?.trim() ? id : undefined;
  };
  return {
    elements: t.elements.map((element) => {
      const assetId = assetIdFor(element);
      return {
        id: idByName.get(element.name)!,
        name: element.name,
        kind: element.kind,
        description: element.description,
        boundaries: [...element.boundaries],
        ...(assetId ? { assetId } : {}),
      };
    }),
    flows: t.flows.map((flow) => ({
      id: uid("flw"),
      name: flow.name,
      sourceId: endpointId(flow, flow.source),
      targetId: endpointId(flow, flow.target),
      protocol: flow.protocol,
      crossesBoundary: flow.crossesBoundary,
      authenticated: flow.authenticated,
      description: flow.description,
    })),
    diagramName: t.name,
    template: { id: t.id, name: t.name, version: t.version },
  };
}

/** The reverse of apply-time linking: an asset added later connects to matching unlinked
 *  elements of the current diagram. Matches by exact element name against template elements
 *  whose `assetTemplate` equals the asset name (scoped to the diagram's own starter when
 *  provenance is present); an element keeps any existing link. Never creates or mutates
 *  assets — it only writes `element.assetId`, as the manual picker does. */
export function linkAssetIntoArchitecture(
  architecture: Architecture,
  assetName: string,
  assetId: string,
  packs: PlatformPack[] = PLATFORM_PACKS,
): { architecture: Architecture; linked: number } {
  const starters = architecture.template
    ? packs.flatMap((pack) => pack.architectures).filter((starter) => starter.id === architecture.template?.id)
    : packs.flatMap((pack) => pack.architectures);
  const linkableNames = new Set(starters
    .flatMap((starter) => starter.elements)
    .filter((element) => element.assetTemplate === assetName)
    .map((element) => element.name));
  let linked = 0;
  const elements = architecture.elements.map((element) => {
    if (element.assetId || !linkableNames.has(element.name)) return element;
    linked += 1;
    return { ...element, assetId };
  });
  return { architecture: { ...architecture, elements }, linked };
}

// ------------------------------------------------------------------ BOM presets

/** Literal version every seeded entry carries until the analyst pins the deployed release. */
export const BOM_PRESET_UNPINNED_VERSION = "unpinned";

/**
 * Identity-only BOM seed: names state public product facts, supplier is the pack vendor.
 * Deliberately no version, purl or cpe — part numbers and package coordinates the vendor
 * does not publish would be invented data, and the OSV monitor must only ever query
 * coordinates an analyst has confirmed. platform-catalog.test.ts pins this.
 */
export interface BomPresetComponent {
  name: string;
  type: BomComponentType;
  scope?: BomComponentScope;
}

const HORIZON_BOM_PRESET: BomPresetComponent[] = [
  { name: "Journey-series ADAS compute platform", type: "device" },
  { name: "ADAS platform firmware", type: "firmware" },
  { name: "Perception model toolchain (OpenExplorer-class)", type: "application" },
];

const RDK_BOM_PRESET: BomPresetComponent[] = [
  { name: "RDK compute board", type: "device" },
  { name: "RDK board firmware / bootloader", type: "firmware" },
  { name: "RDK OS system image (Ubuntu-based)", type: "operatingSystem" },
  { name: "ROS 2 robot software stack", type: "framework" },
];

/** Stable bomRef for a preset entry, so re-seeding is a skip rather than a duplicate. */
export function platformBomRef(packId: string, name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `platform:${packId}:${slug}`;
}

/** Seed a pack's BOM preset through the permission-gated, audited inventory path
 *  (`addBomComponent`: permission `manageInventory`, audit action `component.added`).
 *  Idempotent — entries whose stable bomRef already exists are skipped and reported. */
export function seedPlatformBom(
  project: Project,
  pack: PlatformPack,
  actorId?: string,
  occurredAt = new Date().toISOString(),
): { project: Project; added: number; skipped: number } {
  const present = new Set((project.continuousAssurance?.components ?? []).map((component) => component.bomRef));
  let next = project;
  let added = 0;
  let skipped = 0;
  for (const entry of pack.bomPreset) {
    const bomRef = platformBomRef(pack.id, entry.name);
    if (present.has(bomRef)) { skipped += 1; continue; }
    next = addBomComponent(next, {
      name: entry.name,
      version: BOM_PRESET_UNPINNED_VERSION,
      type: entry.type,
      scope: entry.scope,
      supplier: pack.vendor,
      bomRef,
      source: "platformPack",
    }, actorId, occurredAt);
    added += 1;
  }
  return { project: next, added, skipped };
}

const F = (elapsedTime: number, specialistExpertise: number, knowledge: number, windowOfOpportunity: number, equipment: number): FeasibilityMetrics =>
  ({ elapsedTime, specialistExpertise, knowledge, windowOfOpportunity, equipment });

export const PLATFORM_PACKS: PlatformPack[] = [

  {
    id: "horizon-robotics",
    vendor: "Horizon Robotics",
    blurb: "Journey-series automotive ADAS compute platforms and the model toolchain that ships perception to them.",
    architectures: [JOURNEY_ADAS_ARCHITECTURE],
    bomPreset: HORIZON_BOM_PRESET,
    templates: [

      {
        name: "Horizon Journey ADAS platform",
        keywords: ["journey", "j5", "j6", "j6p", "horizon", "bpu", "adas compute", "domain controller", "perception platform", "adas soc"],
        description: "Automotive-grade ADAS/AD compute platform on a Horizon Robotics Journey-series SoC: BPU neural compute for camera/radar/LiDAR perception, vehicle-bus and automotive-Ethernet links, and vendor-toolchain-built neural models deployed alongside firmware.",
        securityProperties: ["integrity", "availability", "confidentiality", "authenticity"],
        damage: [
          { title: "Manipulated perception causes collision", description: "Falsified or adversarial inputs make the platform's perception output wrong (missed obstacles, phantom objects, unexpected braking), causing an accident.", impact: { safety: 4, financial: 2, operational: 1, privacy: 0 } },
          { title: "Perception model IP stolen", description: "Proprietary neural models are extracted from a harvested unit or update artifact and copied by a competitor.", impact: { safety: 0, financial: 3, operational: 1, privacy: 0 } },
          { title: "Malicious model or firmware rollout to the fleet", description: "A forged but accepted model or firmware image is deployed to production vehicles at scale.", impact: { safety: 4, financial: 4, operational: 3, privacy: 0 } },
        ],
        threats: [
          {
            title: "Tampered neural model or firmware delivered to the platform",
            stride: "tampering",
            description: "An attacker alters or forges the model or firmware image the platform installs, changing perception behaviour under attacker control.",
            attackPaths: [
              { title: "Forged update package on the distribution path", description: "The update transfer is intercepted or a malicious package is injected during a workshop or update session.", vector: "local network", feasibility: F(3, 2, 3, 2, 3) },
              { title: "Compromised model-signing key in the toolchain", description: "The attacker reaches the signing service through the vendor or tier-1 pipeline and signs their own model.", vector: "remote", feasibility: F(1, 1, 2, 2, 5) },
            ],
            mitigations: ["Signed model and firmware images verified against a hardware root of trust", "Separate keys and duties for model vs firmware signing", "Anti-rollback version counters for models and firmware", "Update metadata signing (Uptane-style) on the distribution path", "Integrity attestation of the toolchain and signing service"],
          },
          {
            title: "Perception model IP extracted from a harvested platform",
            stride: "informationDisclosure",
            description: "An attacker with a unit in hand dumps firmware and model artifacts to copy proprietary perception models.",
            attackPaths: [
              { title: "Model and firmware dump via debug/read-out interfaces", description: "Physical access to engineering interfaces reads out flash and model storage.", vector: "physical", feasibility: F(3, 3, 3, 2, 4) },
              { title: "Reverse-engineering of deployed model artifacts", description: "A recovered model file is analysed off-unit to reconstruct or clone the network.", vector: "physical", feasibility: F(2, 2, 3, 2, 4) },
            ],
            mitigations: ["Encrypted model storage and encrypted-in-transit deployment", "Debug/read-out interfaces disabled and authenticated on production units", "Runtime model decryption inside a protected execution environment", "Model watermarking and provenance tracking for leak response"],
          },
          {
            title: "Adversarial physical inputs spoof the perception stack",
            stride: "spoofing",
            description: "Crafted physical signals are accepted as genuine scenery, making the platform perceive objects that are not there or miss ones that are.",
            attackPaths: [
              { title: "Adversarial patch or projection against camera perception", description: "A printed patch or projected pattern placed in the scene exploits perception weaknesses.", vector: "physical", feasibility: F(4, 3, 4, 4, 4) },
              { title: "Spoofed object lists injected on the sensor links", description: "An attacker already on the in-vehicle network injects forged object lists into the fusion input.", vector: "local network", feasibility: F(3, 3, 2, 3, 4) },
            ],
            mitigations: ["Multi-sensor fusion with cross-checks and out-of-distribution detection", "Plausibility and temporal-consistency checks before acting on perception output", "Graceful degradation to a reduced operating mode on inconsistent perception", "Security testing of the perception stack against adversarial inputs"],
          },
          {
            title: "Engineering interfaces exploited on an evaluation or misconfigured unit",
            stride: "elevationOfPrivilege",
            description: "Development or service interfaces left reachable on {A} give an attacker code execution or configuration control.",
            attackPaths: [
              { title: "Debug console access on an unlocked unit", description: "Engineering console exposed on evaluation hardware or left enabled reaches a shell on the platform.", vector: "physical", feasibility: F(4, 3, 4, 2, 4) },
            ],
            mitigations: ["Debug interfaces disabled or authenticated on production units", "Separate evaluation and production hardware configurations", "Fused configuration preventing interfaces from being re-enabled", "Logging and alerting on engineering-session activation"],
          },
        ],
      },

      {
        name: "Horizon model toolchain & signing pipeline",
        keywords: ["toolchain", "openexplorer", "model compilation", "model signing", "ai toolchain", "training pipeline", "model deployment", "model pipeline"],
        description: "The vendor-side toolchain that compiles, validates, signs and distributes neural perception models to vehicle platforms (Horizon OpenExplorer-class pipelines), together with its build infrastructure and signing service.",
        securityProperties: ["integrity", "authenticity", "confidentiality"],
        damage: [
          { title: "Poisoned or backdoored model reaches production vehicles", description: "A manipulated model compiled or substituted inside the pipeline passes release gates and ships, degrading or subverting perception at fleet scale.", impact: { safety: 4, financial: 4, operational: 3, privacy: 0 } },
          { title: "Signing identity compromise enables forged updates", description: "Stolen signing material lets the attacker produce artifacts the platform accepts, beyond any single model release.", impact: { safety: 3, financial: 4, operational: 3, privacy: 0 } },
        ],
        threats: [
          {
            title: "Compromised build pipeline poisons the model artifact",
            stride: "tampering",
            description: "The attacker reaches the training, compilation or packaging stage and alters the model that gets signed and shipped.",
            attackPaths: [
              { title: "Injected code or data in the training/compilation stage", description: "Access to pipeline infrastructure is used to tamper with the artifact before signing.", vector: "remote", feasibility: F(2, 2, 2, 2, 5) },
              { title: "Compromised third-party dependency in the toolchain", description: "A trojanized library or container base in the build environment backdoors the artifact.", vector: "remote", feasibility: F(3, 3, 4, 3, 5) },
            ],
            mitigations: ["Reproducible builds with pinned, hash-verified dependencies", "Signed artifacts at every pipeline stage", "Model evaluation gates on held-out test suites before release", "Isolated, access-controlled build and signing infrastructure", "Component inventory (SBOM) for toolchain and model dependencies"],
          },
          {
            title: "Signing material or service credentials exfiltrated",
            stride: "informationDisclosure",
            description: "Signing keys or signing-service credentials are stolen from the pipeline and used to forge accepted artifacts.",
            attackPaths: [
              { title: "Exfiltrated key from the signing service", description: "The signing host or service is compromised and the private material extracted.", vector: "remote", feasibility: F(1, 2, 2, 2, 5) },
              { title: "Abused signing API with stolen service credentials", description: "Valid service credentials are used to have the legitimate service sign attacker-chosen models.", vector: "remote", feasibility: F(2, 3, 1, 3, 5) },
            ],
            mitigations: ["HSM-backed signing with no key export", "Short-lived service credentials with rotation", "Two-person approval and audit trail for signing operations", "Monitoring for anomalous signing requests"],
          },
        ],
      },

    ],
  },

  {
    id: "d-robotics",
    vendor: "D-Robotics",
    blurb: "RDK developer kits (X3 / X5 / S100 on Sunrise BPU silicon) and the robots built on them.",
    architectures: [RDK_ROBOT_ARCHITECTURE],
    bomPreset: RDK_BOM_PRESET,
    templates: [

      {
        name: "D-Robotics RDK developer kit",
        keywords: ["rdk", "rdk x3", "rdk x5", "rdk s100", "d-robotics", "sunrise", "developer kit", "dev board", "robot board"],
        description: "D-Robotics RDK developer kit (X3 / X5 / S100 generations on Sunrise BPU silicon): the vendor's Ubuntu-based system image, ROS 2 robot software, and the board's exposed development interfaces (SSH, serial console, USB, Ethernet/Wi-Fi).",
        securityProperties: ["integrity", "availability", "confidentiality", "authenticity"],
        damage: [
          { title: "Robot manipulated into unsafe motion", description: "An attacker with developer access commands or alters a robot, causing collisions or unsafe behaviour around people.", impact: { safety: 3, financial: 1, operational: 2, privacy: 0 } },
          { title: "Research models and maps stolen from the board", description: "Neural models, navigation maps and captured sensor data are copied from the kit's storage.", impact: { safety: 0, financial: 3, operational: 1, privacy: 2 } },
          { title: "Development fleet hijacked", description: "Shared credentials or open interfaces let one compromise spread across every kit in the lab.", impact: { safety: 1, financial: 2, operational: 3, privacy: 0 } },
        ],
        threats: [
          {
            title: "Unauthenticated developer access to the board",
            stride: "elevationOfPrivilege",
            description: "Development interfaces on {A} are reachable with default or weak credentials, giving full control of the robot's software.",
            attackPaths: [
              { title: "SSH login with default or weak credentials", description: "The board is on the lab network with the documented default account still active.", vector: "local network", feasibility: F(5, 4, 5, 4, 5) },
              { title: "Serial console via physical access", description: "Documented pinouts and a USB-serial adapter reach a root console on the board.", vector: "physical", feasibility: F(4, 4, 4, 2, 4) },
            ],
            mitigations: ["Changed, unique credentials on every unit before deployment", "SSH disabled or key-only outside development", "Network isolation of the development fleet", "Independent hardware stop not reachable from the compute board"],
          },
          {
            title: "Rogue ROS 2 node joins the computation graph",
            stride: "spoofing",
            description: "An unauthenticated participant joins the ROS 2 graph on {A} and impersonates sensors, planners or safety monitors.",
            attackPaths: [
              { title: "Unauthenticated DDS participant on the robot network", description: "DDS discovery accepts any participant when DDS Security is not enabled, letting the attacker publish and subscribe freely.", vector: "local network", feasibility: F(4, 3, 4, 4, 5) },
            ],
            mitigations: ["DDS Security (SROS2) with per-participant authentication", "Network segmentation between robot, operator and lab networks", "Topic-level permissions and namespace isolation", "Anomaly detection on unexpected graph participants"],
          },
          {
            title: "Malicious package or system image side-loaded",
            stride: "tampering",
            description: "Attacker-controlled software reaches {A} through community packages or a reflashed system image.",
            attackPaths: [
              { title: "Trojanized ROS package from a community repository", description: "A trojanized package uploaded to a public repository is installed on the kit and runs with the robot's privileges.", vector: "remote", feasibility: F(3, 4, 5, 4, 5) },
              { title: "Modified system image flashed via recovery media", description: "The documented flashing procedure loads an attacker-modified OS image from boot media.", vector: "physical", feasibility: F(4, 4, 5, 2, 4) },
            ],
            mitigations: ["Pinned, hash-verified package sources", "Signed system images with verified boot", "Review and sandboxing for third-party robot software", "Change control for robot software deployments"],
          },
          {
            title: "Models, maps or captured data stolen from the board",
            stride: "informationDisclosure",
            description: "Storage on {A} is read out directly, taking models, maps and any recorded sensor or environment data.",
            attackPaths: [
              { title: "Storage read-out on a harvested board", description: "Removable or unencrypted on-board storage is mounted and copied from a kit in hand.", vector: "physical", feasibility: F(4, 4, 4, 2, 4) },
            ],
            mitigations: ["Encrypted storage for models, maps and captured data", "No production or customer data on development kits", "Minimal retention, with backups under access control", "Asset tracking and serialisation of kits"],
          },
        ],
      },

      {
        name: "RDK-based mobile robot",
        keywords: ["robot", "mobile robot", "amr", "delivery robot", "robot platform", "navigation", "teleoperation", "teleop", "service robot"],
        description: "A deployed mobile robot built on a D-Robotics RDK compute board: perception and navigation on the BPU, ROS 2 middleware, drive and actuator interfaces, and an optional cloud or teleoperation link.",
        securityProperties: ["integrity", "availability", "authenticity", "confidentiality"],
        damage: [
          { title: "Collision or unsafe motion harms people or property", description: "Manipulated navigation or commands move the robot into people, obstacles or restricted areas.", impact: { safety: 3, financial: 2, operational: 2, privacy: 0 } },
          { title: "Live camera and location streams intercepted", description: "The robot's cameras and position are watched by an unauthorised party.", impact: { safety: 0, financial: 1, operational: 1, privacy: 4 } },
          { title: "Robot fleet operations disrupted", description: "Availability attacks stop robots working, interrupting the service they support.", impact: { safety: 1, financial: 2, operational: 3, privacy: 0 } },
        ],
        threats: [
          {
            title: "Teleoperation or cloud command channel hijacked",
            stride: "spoofing",
            description: "An attacker impersonates the operator or cloud service towards {A} and controls the robot remotely.",
            attackPaths: [
              { title: "Stolen operator credentials used to control robots", description: "Phished or reused operator accounts give command access to deployed robots.", vector: "remote", feasibility: F(4, 4, 4, 4, 5) },
              { title: "Command channel interception on an unprotected link", description: "The teleoperation session is intercepted and commands injected or altered in transit.", vector: "local wireless", feasibility: F(3, 3, 4, 3, 4) },
            ],
            mitigations: ["Mutual TLS with per-robot and per-operator certificates", "Short-lived sessions with re-authentication for safety-relevant commands", "Rate limits, geofencing and speed caps on remote commands", "Independent local safe-stop not reachable from the network"],
          },
          {
            title: "Adversarial inputs mislead navigation",
            stride: "spoofing",
            description: "Crafted sensing or graph inputs make {A} navigate into danger or away from its task.",
            attackPaths: [
              { title: "Adversarial patch or placed object fools visual navigation", description: "Markers or patches placed in the operating area steer perception-based navigation.", vector: "physical", feasibility: F(4, 3, 4, 4, 4) },
              { title: "Forged localization or goals injected on the ROS graph", description: "An attacker on the robot network publishes false positions or goals to drive the planner.", vector: "local network", feasibility: F(3, 3, 3, 4, 4) },
            ],
            mitigations: ["Multi-sensor consistency checks and plausibility gates on motion plans", "Operating-area constraints (geofence, speed limit) enforced outside the navigation stack", "Authenticated safety monitors able to trigger safe stop", "Anomaly detection on navigation behaviour"],
          },
          {
            title: "Safety stop or robot availability disabled",
            stride: "denialOfService",
            description: "The attacker isolates or exhausts {A}, preventing safe operation and stopping the service.",
            attackPaths: [
              { title: "Wireless jamming or network flood isolates the robot", description: "Jamming or flooding cuts the robot off from operators and cloud oversight.", vector: "local wireless", feasibility: F(5, 4, 5, 5, 3) },
              { title: "Resource exhaustion on the compute board", description: "A compromised or hostile node starves the robot's software and watchdogs on the board.", vector: "local network", feasibility: F(3, 3, 4, 3, 5) },
            ],
            mitigations: ["Independent hardware/remote e-stop path outside the compute board", "Watchdogs and resource limits for robot software", "Graceful degradation to a safe halted state on communication loss", "Fleet monitoring and availability alerting"],
          },
        ],
      },

    ],
  },
];
