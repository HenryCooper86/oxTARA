// oxTARA — built-in automotive cybersecurity knowledge base (ISO/SAE 21434 flavoured).
// Used by the Threat Library view and as the offline ("heuristic") AI fallback.
import type {
  Asset, DamageScenario, FeasibilityMetrics, ImpactRating, SecProp, StrideCat, ThreatScenario,
} from "./types";
import { newAttackPath, newDamage, newThreat, uid } from "./engine";

export interface AttackPathTemplate {
  title: string;
  description: string;
  vector: string;
  feasibility: FeasibilityMetrics;
}

export interface ThreatTemplate {
  title: string;
  stride: StrideCat;
  description: string; // "{A}" is replaced with the asset name
  attackPaths: AttackPathTemplate[];
  mitigations: string[];
}

export interface AssetTemplate {
  name: string;
  keywords: string[];
  description: string;
  securityProperties: SecProp[];
  damage: { title: string; description: string; impact: ImpactRating }[];
  threats: ThreatTemplate[];
}

const F = (elapsedTime: number, specialistExpertise: number, knowledge: number, windowOfOpportunity: number, equipment: number): FeasibilityMetrics =>
  ({ elapsedTime, specialistExpertise, knowledge, windowOfOpportunity, equipment });

// ------------------------------------------------------------------ templates
/**
 * DIRECTION OF THE `F(...)` RATINGS — read this before adding or editing a template.
 *
 * Every number below is ISO/SAE 21434 attack *feasibility*, never attacker effort. A 5 means
 * "very high feasibility — the attack is easy to mount"; a 1 means "very low feasibility — the
 * attack is hard to mount". `engine.ts`'s `RISK_MATRIX` has rows ascending in feasibility (row 5
 * carries the highest risks) and `FEAS_LEVEL_LABELS[5]` reads "very high", so a HIGH number here
 * produces a HIGH risk in the report.
 *
 * The five metric names all read as attacker effort, which is the opposite convention and is how
 * this table was first written. Rate each metric by how much it HELPS an attacker:
 *   - elapsedTime          how quickly can it be done?     minutes 5 · hours 4 · days 3 · weeks 2 · months 1
 *   - specialistExpertise  how little skill does it need?  layman 5 · proficient 4 · expert 3 ·
 *                                                          rare specialism 2 · several fields at once 1
 *   - knowledge            how little insider knowledge?   public 5 · restricted 4 · sensitive 3 ·
 *                                                          proprietary internals 2 · keys or credentials 1
 *   - windowOfOpportunity  how available is the target?    always reachable 5 · easy 4 · moderate 3 ·
 *                                                          difficult 2 · narrow moment or teardown 1
 *   - equipment            how ordinary is the kit?        standard 5 · cheap commodity purchase 4 ·
 *                                                          specialised commercial 3 · bespoke 2 · lab-grade 1
 *
 * LEVEL 2 FOR EXPERTISE AND KNOWLEDGE. These two rows used to read "multiple experts 1-2" and
 * "proprietary/keys 1-2", which left level 2 undefined and let ratings drift into the gap. It is:
 *   - specialistExpertise 2 — one expert working well beyond routine practice, or a specialism
 *     with few practitioners: hardware glitching, 77 GHz radar work, cryptanalysis of a fielded
 *     protocol, exploit development against a hardened embedded target. Level 1 is reserved for
 *     attacks that need several different fields brought together at once.
 *   - knowledge 2 — proprietary internals that cannot be had without a leak or a substantial
 *     teardown: bootloader internals, a seed-key algorithm, a build pipeline's key custody.
 *     Level 1 is reserved for attacks that need the secret material itself — keys, certificates,
 *     credentials. If reverse engineering or observation of the target yields it, that is 3.
 *
 * EQUIPMENT COVERS SOFTWARE TOO. Under `max` this is the column `attackFeasibility` most
 * often reads, so the reading has to be written down rather than left to taste. It matters
 * under `average` too, just less sharply: there it contributes a fifth of the result instead
 * of, often, all of it. Rate everything the attacker must OBTAIN — hardware and software alike — by how readily
 * available it is. This follows ISO/SAE 21434 Annex G, which counts software available on the
 * internet as standard equipment and software that must be specially produced as bespoke:
 *   5  nothing beyond a computer, phone or browser they already own, plus freely available tools:
 *      curl, Burp, a cloud CLI, a published PoC for a known CVE
 *   4  one cheap item bought for the job: a CAN dongle, a USB stick, a receive-only SDR, a $30
 *      CC1101/Flipper-class sub-GHz transceiver (transmit-capable, but not an SDR), a HomePlug
 *      adapter, a JTAG/SWD probe, a rented commodity booter, commodity phone spyware
 *   3  specialised commercial gear, or software that is not publicly available: a general-purpose
 *      transmit-capable SDR (HackRF/USRP-class), a workshop tester, a projector, an OEM seed-key
 *      algorithm, a booter able to beat CDN-grade scrubbing, an exploit the attacker builds from
 *      published techniques against a common stack
 *   2  bespoke — hardware they must build, or an exploit that must be developed against this
 *      specific hardened target
 *   1  lab-grade — an optical bench, fault-injection or probe-station rigs, or several bespoke
 *      items needed together
 * The consequence is deliberate and worth knowing: a cloud or web intrusion that needs only a
 * laptop and free tools scores 5 here. Under `max` that one column then sets the whole attack
 * feasibility to 5 however long, skilled or well-informed the rest of the attack is — a property
 * of that aggregation, not an error in these numbers. It is also the reason `average` is now the
 * default (store.tsx): averaging keeps all five columns in the answer, so these ratings
 * discriminate between paths instead of collapsing a third of them onto 5. `max` remains
 * selectable as a deliberately pessimistic reading.
 *
 * A long elapsed time, rare expertise, deep insider knowledge, a narrow window or specialised
 * equipment all make an attack HARDER, so they score LOW. Do not invert.
 *
 * AVOID FLAT TUPLES. `F(4,4,4,4,4)` and `F(2,2,2,2,2)` are almost never five independent
 * judgements — they are a default wearing the costume of an assessment. Where every metric
 * genuinely lands on the same rung, the reason belongs in the fix report alongside the entry.
 *
 * These templates feed `draftAsset`, `suggestAssetDrafts`, `suggestThreats`, `suggestAttackPaths`
 * and `suggestFeasibility` — the Threat Library and the offline heuristic AI fallback — so an
 * inverted value here reaches signed-off risk ratings. `catalog.test.ts` fingerprints every number
 * in this table and in `GENERIC_ASSET`, so changing one is a deliberate act that re-pins the test.
 *
 * `GENERIC_ASSET` below and `suggestFeasibility`'s `F(3, 3, 3, 3, 3)` fallback use the same `F(...)`
 * helper and are governed by everything above.
 */
export const ASSET_TEMPLATES: AssetTemplate[] = [

  {
    name: "Infotainment / Head Unit",
    keywords: ["infotainment", "head unit", "headunit", "radio", "display", "multimedia", "ivi", "cluster", "carplay", "android auto"],
    description: "In-vehicle infotainment system with touchscreen, media playback, app connectivity and external interfaces (USB, Bluetooth, Wi-Fi).",
    securityProperties: ["integrity", "availability", "confidentiality"],
    damage: [
      { title: "Driver distraction leading to accident", description: "Compromised or manipulated infotainment content distracts or misleads the driver, increasing accident risk.", impact: { safety: 3, financial: 1, operational: 0, privacy: 0 } },
      { title: "Personal data exfiltration", description: "Contacts, messages, location history or media from the head unit are stolen.", impact: { safety: 0, financial: 1, operational: 0, privacy: 3 } },
      { title: "Malware persistence in the vehicle", description: "Infotainment compromise becomes a foothold for wider vehicle attacks.", impact: { safety: 1, financial: 2, operational: 2, privacy: 1 } },
    ],
    threats: [
      {
        title: "Malicious media file exploits the media player",
        stride: "elevationOfPrivilege",
        description: "A crafted audio/video file (USB stick or Bluetooth) exploits a media-parsing vulnerability and executes code on {A}.",
        attackPaths: [
          { title: "USB drive with crafted media file", description: "Attacker hands over or leaves a USB stick with a malicious file; playback triggers code execution.", vector: "physical", feasibility: F(3, 2, 3, 4, 3) },
          { title: "Bluetooth-paired phone streams crafted media", description: "A paired device streams a malicious media object over A2DP/BLE.", vector: "local wireless", feasibility: F(3, 2, 3, 3, 3) },
        ],
        mitigations: ["Media parsers in sandboxed, memory-safe runtimes", "Fuzz testing of media decoders", "USB device authentication / allow-listing", "OS-level privilege separation and SELinux/AppArmor policies", "Auto-update mechanism for media stack"],
      },
      {
        title: "Rogue app or firmware update installs malware",
        stride: "tampering",
        description: "An unsigned or forged update/app is installed on {A}, giving the attacker control over the unit.",
        attackPaths: [
          { title: "Forged update package over the network", description: "Attacker performs a man-in-the-middle on the update channel or social-engineers sideloading of a fake package.", vector: "remote", feasibility: F(2, 2, 3, 3, 4) },
          { title: "Side-loaded malicious app via USB", description: "Attacker with brief physical access installs an unsigned package.", vector: "physical", feasibility: F(4, 4, 3, 3, 4) },
        ],
        mitigations: ["Signed updates with verified chain of trust", "Hardware-backed secure boot and update verification (HSM)", "Trusted execution environment for keys", "Sideloading disabled on production units"],
      },
      {
        title: "Infotainment network flooded to cause denial of service",
        stride: "denialOfService",
        description: "An attacker floods the infotainment's network interfaces, freezing the UI and blocking safety-relevant notifications.",
        attackPaths: [
          { title: "Wi-Fi deauthentication and flood", description: "Repeated deauth frames and traffic floods on the vehicle Wi-Fi break the hotspot and starve the unit.", vector: "local wireless", feasibility: F(5, 4, 5, 4, 4) },
        ],
        mitigations: ["Network rate limiting and traffic shaping", "Separation of infotainment from safety domains", "IDS/IPS on the in-vehicle network", "Watchdog-driven recovery and safe state"],
      },
      {
        title: "Identity spoofing of connected services",
        stride: "spoofing",
        description: "The head unit is impersonated towards backend services (or vice versa), enabling data theft or command injection.",
        attackPaths: [
          { title: "Stolen device credentials replayed to backend", description: "Attacker extracts session tokens/device identity and impersonates the vehicle to cloud services.", vector: "remote", feasibility: F(2, 2, 2, 3, 4) },
        ],
        mitigations: ["Mutual TLS with per-vehicle certificates", "Hardware-backed key storage", "Certificate pinning and rotation", "Backend anomaly detection"],
      },
    ],
  },

  {
    name: "Telematics / Connectivity Unit (TCU)",
    keywords: ["telematics", "tcu", "connectivity", "cellular", "modem", "e-call", "ecall", "4g", "5g", "sim", "v2n", "connected car"],
    description: "Cellular connectivity unit providing internet access, eCall, remote services and vehicle-to-cloud communication.",
    securityProperties: ["integrity", "availability", "confidentiality", "authenticity"],
    damage: [
      { title: "Vehicle tracking and location leakage", description: "Attacker obtains live or historical vehicle location from the TCU or backend.", impact: { safety: 1, financial: 1, operational: 1, privacy: 4 } },
      { title: "Remote command injection into the vehicle", description: "Compromised TCU is used to send forged commands to vehicle functions (lock, unlock, start, fleet functions).", impact: { safety: 2, financial: 3, operational: 2, privacy: 0 } },
      { title: "Loss of eCall / emergency services", description: "eCall availability is disrupted, delaying emergency response after a crash.", impact: { safety: 4, financial: 0, operational: 1, privacy: 0 } },
    ],
    threats: [
      {
        title: "Rogue base station impersonates the network",
        stride: "spoofing",
        description: "A fake GSM/4G base station (IMSI catcher) impersonates the carrier and intercepts or injects traffic to/from the TCU.",
        attackPaths: [
          { title: "IMSI catcher on the roadside", description: "Attacker operates a fake base station near the vehicle, downgrades the link and MITMs traffic.", vector: "remote", feasibility: F(4, 3, 4, 3, 3) },
        ],
        mitigations: ["Mutual TLS end-to-end to backend", "Reject 2G fallback / algorithm downgrade", "Certificate pinning in TCU", "Anomaly detection on radio parameters"],
      },
      {
        title: "Firmware image tampered over the air",
        stride: "tampering",
        description: "An attacker alters the TCU firmware during OTA transfer or injects a malicious image.",
        attackPaths: [
          { title: "MITM on OTA download", description: "Traffic interception or DNS/APN manipulation redirects the TCU to a malicious update server.", vector: "remote", feasibility: F(3, 2, 3, 2, 3) },
        ],
        mitigations: ["Signed and encrypted OTA images", "Secure boot with hardware root of trust", "Uptane-style meta-data signing", "Dual-bank flash with rollback protection"],
      },
      {
        title: "TCU network interfaces flooded",
        stride: "denialOfService",
        description: "Radio resource exhaustion or network flooding disables telematics and eCall functions.",
        attackPaths: [
          { title: "SMS/PDU flood to the TCU", description: "Attacker mass-sends SMS/PDUs exploiting the TCU modem stack.", vector: "remote", feasibility: F(4, 3, 3, 4, 4) },
          { title: "Congestion at the cellular edge", description: "Local jamming or congestion collapses the modem link.", vector: "local wireless", feasibility: F(5, 4, 5, 5, 3) },
        ],
        mitigations: ["Modem input validation and rate limiting", "eCall over independent channel", "Fail-safe fallback to legacy networks", "Network resilience design"],
      },
      {
        title: "Sensitive telemetry data disclosed",
        stride: "informationDisclosure",
        description: "Telemetry (location, driving behaviour, voice) is intercepted or read from insecure storage on the TCU.",
        attackPaths: [
          { title: "Debug port read-out of stored data", description: "Attacker with physical access reads telemetry/logs from debug interfaces.", vector: "physical", feasibility: F(3, 3, 2, 2, 4) },
        ],
        mitigations: ["Encryption of data at rest", "Minimal data retention / pseudonymisation", "Secure debug access (authenticated, disabled in production)", "Data minimisation by design"],
      },
    ],
  },

  {
    name: "OTA Update Service / Backend",
    keywords: ["ota", "update", "software update", "firmware update", "over-the-air", "sw update", "campaign"],
    description: "Over-the-air software update pipeline: backend, update packages, vehicle-side update manager and rollback handling.",
    securityProperties: ["integrity", "authenticity", "availability", "nonRepudiation"],
    damage: [
      { title: "Malicious firmware installed fleet-wide", description: "A forged update is installed on thousands of vehicles, enabling full remote control or bricking.", impact: { safety: 4, financial: 4, operational: 3, privacy: 0 } },
      { title: "Rollback to vulnerable version", description: "Attacker downgrades ECU firmware to a version with known vulnerabilities.", impact: { safety: 3, financial: 2, operational: 2, privacy: 0 } },
      { title: "Update service unavailable at critical time", description: "Recalls or security fixes cannot be delivered because the update pipeline is down.", impact: { safety: 2, financial: 3, operational: 2, privacy: 0 } },
    ],
    threats: [
      {
        title: "Malicious update package signed with stolen or forged key",
        stride: "tampering",
        description: "An attacker produces an update that passes verification (key compromise or verification flaw) and installs arbitrary code.",
        attackPaths: [
          { title: "Compromised signing key in CI/CD", description: "Attacker exfiltrates the private signing key from the build pipeline and signs a malicious image.", vector: "remote", feasibility: F(1, 1, 1, 2, 5) },
          { title: "Exploited verification bypass in updater", description: "CVE in the update verification logic (e.g. path traversal, hash confusion) lets unsigned images pass.", vector: "remote", feasibility: F(3, 4, 4, 3, 5) },
        ],
        mitigations: ["HSM-backed key management with separation of duties", "Multi-signature / Uptane metadata", "Short-lived signing certificates with rotation", "Independent verification in the vehicle (secure boot chain)", "Penetration testing of the update client"],
      },
      {
        title: "Rollback attack to vulnerable firmware",
        stride: "tampering",
        description: "An attacker replays an old, vulnerable update package to downgrade ECU firmware.",
        attackPaths: [
          { title: "Replay of captured old package", description: "Attacker captures a legitimately signed older image and replays it, defeating anti-rollback.", vector: "remote", feasibility: F(3, 3, 4, 3, 4) },
        ],
        mitigations: ["Anti-rollback version counters in secure storage", "Server-side update manifest with minimum versions", "Tamper-evident ECU state", "Blocked-list of known-bad versions"],
      },
      {
        title: "Update server compromised / DoS",
        stride: "denialOfService",
        description: "Attacker takes the update backend down or compromises it to serve malicious packages.",
        attackPaths: [
          { title: "DDoS on update CDN", description: "Update distribution endpoint is flooded, blocking legitimate updates.", vector: "remote", feasibility: F(3, 3, 4, 4, 3) },
          { title: "Compromised backend admin panel", description: "Weak admin credentials / exposed tooling lets the attacker control campaigns.", vector: "remote", feasibility: F(4, 4, 3, 3, 5) },
        ],
        mitigations: ["Defence-in-depth on backend (MFA, network segmentation, logging)", "CDN resilience and caching", "Campaign approval workflows", "Monitoring and incident response"],
      },
    ],
  },

  {
    name: "In-vehicle Network (CAN / Ethernet backbone)",
    keywords: ["can", "can bus", "can-bus", "lin", "flexray", "ethernet", "backbone", "in-vehicle network", "ivn", "some/ip", "diagnostic bus"],
    description: "Vehicle-internal communication network connecting ECUs (CAN FD / Ethernet / LIN / FlexRay).",
    securityProperties: ["integrity", "availability", "authenticity"],
    damage: [
      { title: "Forged messages trigger unintended functions", description: "Injected bus messages activate functions (braking, steering, wipers, doors) without driver intent, causing accidents.", impact: { safety: 4, financial: 2, operational: 2, privacy: 0 } },
      { title: "Fleet operation disruption", description: "Widespread bus interference disables fleet vehicles (taxi/rental/sharing).", impact: { safety: 1, financial: 3, operational: 3, privacy: 0 } },
      { title: "Wiretap of vehicle data", description: "Passive listening on the bus reveals driving data, positions or internal state.", impact: { safety: 0, financial: 1, operational: 0, privacy: 2 } },
    ],
    threats: [
      {
        title: "Arbitrary CAN frame injection",
        stride: "spoofing",
        description: "Attacker injects crafted CAN frames that are accepted as genuine by receivers (no sender authentication).",
        attackPaths: [
          { title: "Malicious device attached to OBD-II port", description: "Attacker plugs a CAN injector into the diagnostic port.", vector: "physical", feasibility: F(5, 4, 3, 5, 4) },
          { title: "Compromised low-security ECU forwards frames", description: "An ECU with a vulnerable external interface (e.g. head unit) is used to broadcast forged frames.", vector: "local network", feasibility: F(2, 2, 2, 3, 3) },
        ],
        mitigations: ["Message authentication (CANsec / MACs on critical signals)", "Gateway filtering and ID allow-lists", "Network segmentation (zones)", "IDS with anomaly detection", "Secure boot of all transmitting ECUs"],
      },
      {
        title: "Frame tampering / replay on the bus",
        stride: "tampering",
        description: "Captured frames are modified or replayed (e.g. rolling-coder bypass, spoofed sensor values).",
        attackPaths: [
          { title: "Replay of captured unlock/door frames", description: "Attacker sniffs lock/unlock traffic and replays it later.", vector: "physical", feasibility: F(3, 4, 4, 2, 4) },
        ],
        mitigations: ["Freshness values / rolling counters in signals", "Authenticated signalling with MACs", "Timestamped secure gateway logging"],
      },
      {
        title: "Bus flooding denial of service",
        stride: "denialOfService",
        description: "Attacker floods the bus with high-priority frames, starving safety-relevant traffic (bus-off condition).",
        attackPaths: [
          { title: "CAN bus flood from OBD-II device", description: "Device continuously transmits highest-priority arbitration IDs.", vector: "physical", feasibility: F(5, 5, 5, 5, 4) },
        ],
        mitigations: ["Gateway rate limiting and firewall rules", "Bus-off monitoring with fail-safe fallback", "Separation of safety-critical sub-networks", "IDS with arbitration monitoring"],
      },
    ],
  },

  {
    name: "Central Gateway",
    keywords: ["gateway", "central gateway", "zonal", "zone controller", "router", "firewall", "proxy"],
    description: "Central network gateway that routes and filters traffic between vehicle domains (powertrain, chassis, infotainment, telematics).",
    securityProperties: ["integrity", "availability", "authorization"],
    damage: [
      { title: "Unauthorized cross-domain access", description: "Attacker pivots from a compromised low-security domain into safety-critical domains through a misconfigured gateway.", impact: { safety: 4, financial: 2, operational: 2, privacy: 0 } },
      { title: "Gateway disabled stops all communication", description: "Loss of the gateway isolates safety functions.", impact: { safety: 4, financial: 1, operational: 2, privacy: 0 } },
    ],
    threats: [
      {
        title: "Gateway firewall bypass",
        stride: "elevationOfPrivilege",
        description: "Attacker exploits a routing/filtering flaw to reach domains the gateway should isolate.",
        attackPaths: [
          { title: "SOME/IP service discovery abuse", description: "Attacker publishes/consumes services across zones exploiting misconfigured SOME/IP firewall rules.", vector: "local network", feasibility: F(3, 3, 4, 2, 4) },
          { title: "Diagnostic session routed to safety domain", description: "Extended diagnostic sessions (UDS 0x10 0x03) are allowed through the gateway to safety ECUs.", vector: "physical", feasibility: F(4, 3, 3, 4, 4) },
        ],
        mitigations: ["Deny-by-default zonal firewall", "SOME/IP service allow-lists per zone", "UDS session/security access enforcement at the gateway", "Intrusion detection on cross-domain traffic", "Regular security testing of filter rules"],
      },
      {
        title: "Gateway firmware tampering",
        stride: "tampering",
        description: "Gateway is reflashed with attacker-controlled firmware (e.g. via bootloader unlock).",
        attackPaths: [
          { title: "Bootloader exploit via debug interface", description: "Attacker with physical access exploits the bootloader or debug port to write custom firmware.", vector: "physical", feasibility: F(2, 3, 2, 2, 2) },
        ],
        mitigations: ["Secure boot with fused keys", "Debug interfaces disabled in production", "Authenticated reflashing (OEM tooling only)", "Tamper detection and logging"],
      },
    ],
  },

  {
    name: "ADAS Sensor (Camera / LiDAR / Radar)",
    keywords: ["adas", "camera", "lidar", "radar", "sensor", "autonomous", "self-driving", "perception", "ultrasonic", "drive assist", "aeb", "autopilot"],
    description: "Environment perception sensor feeding ADAS/AD functions (camera, LiDAR, radar, ultrasonic).",
    securityProperties: ["integrity", "availability", "authenticity"],
    damage: [
      { title: "Perception manipulation causes collision", description: "Falsified sensor data makes ADAS miss obstacles or brake unexpectedly, causing an accident.", impact: { safety: 4, financial: 2, operational: 1, privacy: 0 } },
      { title: "Sensor blinding disables ADAS", description: "ADAS functions become unavailable, shifting safety burden to the driver.", impact: { safety: 3, financial: 1, operational: 1, privacy: 0 } },
    ],
    threats: [
      {
        title: "Adversarial sensor spoofing",
        stride: "spoofing",
        description: "Attacker presents crafted physical or optical signals that the perception stack misinterprets (phantom objects, erased objects).",
        attackPaths: [
          { title: "Optical projection attack on camera", description: "Projected images trick the camera (e.g. fake stop sign, obscured pedestrian).", vector: "physical", feasibility: F(4, 3, 3, 4, 3) },
          { title: "Radar jamming / spoofing", description: "RF interference or spoofed radar returns create false targets or mask real ones.", vector: "local wireless", feasibility: F(4, 2, 3, 4, 2) },
          { title: "LiDAR spoofing with replayed pulses", description: "Replayed LiDAR pulses inject ghost objects.", vector: "physical", feasibility: F(2, 1, 2, 2, 1) },
        ],
        mitigations: ["Multi-sensor fusion with consistency checks", "Sensor data authentication on the vehicle bus", "Out-of-distribution detection in perception", "Failsafe graceful degradation (limited op mode)", "Redundant sensors with diverse tech"],
      },
      {
        title: "Sensor data tampering on the bus",
        stride: "tampering",
        description: "Attacker modifies sensor frames between the sensor and the perception ECU.",
        attackPaths: [
          { title: "Injection of forged sensor frames", description: "Once on the bus, attacker broadcasts forged object lists.", vector: "local network", feasibility: F(3, 3, 2, 3, 4) },
        ],
        mitigations: ["Authenticated sensor links (MACs)", "Plausibility checks on object data", "Secure boot and integrity of perception ECUs"],
      },
    ],
  },

  {
    name: "Braking / Steering / Chassis Control Unit",
    keywords: ["brake", "braking", "abs", "esp", "steering", "eps", "chassis", "powertrain", "engine control", "vcu", "transmission", "airbag", "restraint"],
    description: "Safety-critical motion-control ECU (braking, steering, powertrain).",
    securityProperties: ["integrity", "availability", "authenticity"],
    damage: [
      { title: "Loss of braking or steering control", description: "Attacker disables or manipulates braking/steering, causing a severe accident.", impact: { safety: 4, financial: 3, operational: 1, privacy: 0 } },
      { title: "Unintended acceleration / actuation", description: "Forged torque or throttle requests move the vehicle without driver intent.", impact: { safety: 4, financial: 3, operational: 1, privacy: 0 } },
    ],
    threats: [
      {
        title: "Remote code execution on the control unit",
        stride: "elevationOfPrivilege",
        description: "Attacker executes code on the safety ECU (via chain: infotainment → gateway → ECU) and controls actuators.",
        attackPaths: [
          { title: "Multi-hop attack from telematics/infotainment", description: "Attacker pivots through compromised domains to flash or exploit the control ECU.", vector: "local network", feasibility: F(1, 1, 1, 2, 2) },
          { title: "Direct diagnostic flash with forged session", description: "Security access (UDS 0x27) bypass lets attacker reflash the ECU via OBD-II.", vector: "physical", feasibility: F(2, 2, 2, 4, 3) },
        ],
        mitigations: ["Defence-in-depth network segmentation", "Signed firmware + secure boot", "Strong UDS security access (challenge-response, rate-limited)", "Intrusion detection on safety domains", "Fail-safe/safe-state design (ASIL requirements)"],
      },
      {
        title: "Forged actuation commands injected",
        stride: "spoofing",
        description: "Attacker injects forged commands that the control unit accepts as genuine.",
        attackPaths: [
          { title: "Bus injection from OBD-II", description: "CAN injection device sends fake torque/brake requests.", vector: "physical", feasibility: F(4, 4, 3, 5, 4) },
        ],
        mitigations: ["Message authentication (MACs) on safety signals", "Plausibility checks (request vs. vehicle state)", "Gateway filtering", "Secure hardware modules (HSM) in the ECU"],
      },
    ],
  },

  {
    name: "Battery Management System (BMS)",
    keywords: ["battery", "bms", "battery management", "cell", "battery pack", "thermal"],
    description: "High-voltage battery management and charging control system in electric vehicles.",
    securityProperties: ["integrity", "availability"],
    damage: [
      { title: "Battery thermal runaway / fire", description: "Manipulated charging or cell-balancing parameters cause overcharging and thermal runaway.", impact: { safety: 4, financial: 3, operational: 2, privacy: 0 } },
      { title: "Charging fraud / billing manipulation", description: "Charging sessions or energy metering are manipulated for fraud.", impact: { safety: 0, financial: 3, operational: 1, privacy: 0 } },
    ],
    threats: [
      {
        title: "Charging communication manipulated",
        stride: "tampering",
        description: "Attacker alters the charging conversation (PLC/ISO 15118) to push unsafe charge profiles or fake metering.",
        attackPaths: [
          { title: "Malicious EVSE at public charger", description: "Attacker-controlled charger sends crafted ISO 15118 messages.", vector: "local network", feasibility: F(3, 2, 3, 3, 2) },
          { title: "Firmware tampering via diagnostic port", description: "Physical access reflashes BMS firmware or calibration.", vector: "physical", feasibility: F(2, 2, 2, 2, 3) },
        ],
        mitigations: ["Authenticated ISO 15118 (TLS + signed contracts)", "Charge profile validation and limits in BMS", "Signed BMS firmware + secure boot", "Plausibility checks on cell measurements"],
      },
      {
        title: "BMS denial of service",
        stride: "denialOfService",
        description: "Attacker blocks charging or forces the vehicle into an unsafe charging state.",
        attackPaths: [
          { title: "CAN flood on the battery domain", description: "Bus flooding starves BMS communication.", vector: "physical", feasibility: F(5, 5, 4, 4, 4) },
        ],
        mitigations: ["Domain isolation and gateway filtering", "Independent safety monitoring (ASIL)", "Fail-safe state on communication loss"],
      },
    ],
  },

  {
    name: "Keyless Entry / Digital Key",
    keywords: ["keyless", "key", "immobilizer", "digital key", "nfc", "uwb", "bluetooth low energy", "ble", "remote key", "fob", "pke", "rfid"],
    description: "Passive keyless entry and start system (RFID/NFC/BLE/UWB key fob or smartphone digital key).",
    securityProperties: ["authenticity", "integrity", "authorization"],
    damage: [
      { title: "Vehicle theft via relay attack", description: "Attacker relays the owner's key signal to unlock and start the vehicle.", impact: { safety: 1, financial: 3, operational: 2, privacy: 1 } },
      { title: "Unauthorized access to vehicle content", description: "Thief opens the vehicle and steals valuables or personal data.", impact: { safety: 0, financial: 2, operational: 1, privacy: 2 } },
    ],
    threats: [
      {
        title: "Relay attack on passive keyless entry",
        stride: "spoofing",
        description: "Two attackers relay RF between the key and the car, authenticating as the legitimate key holder.",
        attackPaths: [
          { title: "Two-person relay over the air", description: "Relay device near the owner's home forwards signals to a device near the car.", vector: "local wireless", feasibility: F(5, 5, 5, 4, 3) },
        ],
        mitigations: ["UWB ranging to defeat relay (distance bounding)", "BLE with secure pairing and challenge-response", "Motion detection in the key (sleep mode)", "Remote disable of lost keys"],
      },
      {
        title: "Replay of captured unlock frames",
        stride: "tampering",
        description: "Captured lock/unlock RF frames are replayed later (rolling-code bypass).",
        attackPaths: [
          { title: "Sniff and replay of rolling code", description: "Attacker captures several frames and exploits weak counters to predict the next code.", vector: "local wireless", feasibility: F(3, 2, 3, 3, 4) },
        ],
        mitigations: ["Cryptographic rolling codes with wide counters", "AES-128 authenticated fob protocol", "Fob hardware secure element"],
      },
    ],
  },

  {
    name: "V2X Communication Unit",
    keywords: ["v2x", "v2v", "v2i", "dsrc", "c-v2x", "cellular v2x", "cam", "denm", "cooperative", "platooning"],
    description: "Vehicle-to-everything communication (V2V/V2I) exchanging cooperative awareness and safety messages.",
    securityProperties: ["authenticity", "integrity", "availability", "confidentiality"],
    damage: [
      { title: "Fake safety messages cause accidents", description: "Spoofed CAM/DENM messages (phantom obstacles, wrong traffic light status) cause dangerous reactions.", impact: { safety: 4, financial: 2, operational: 1, privacy: 0 } },
      { title: "Vehicle traceability via V2X", description: "V2X messages allow tracking of vehicles and drivers.", impact: { safety: 0, financial: 0, operational: 0, privacy: 3 } },
    ],
    threats: [
      {
        title: "Spoofed V2X safety messages",
        stride: "spoofing",
        description: "Attacker broadcasts forged CAM/DENM messages accepted by nearby vehicles.",
        attackPaths: [
          { title: "Software-defined radio broadcasts fake CAMs", description: "SDR emits valid-looking messages with stolen/forged certificates.", vector: "local wireless", feasibility: F(2, 2, 2, 3, 3) },
        ],
        mitigations: ["PKI with short-lived certificates and revocation", "Message plausibility checks (physical world consistency)", "Position verification techniques", "Misbehaviour detection and reporting"],
      },
      {
        title: "V2X channel jamming",
        stride: "denialOfService",
        description: "Attacker jams the V2X channel, disabling cooperative safety functions.",
        attackPaths: [
          { title: "Jamming on the ITS band", description: "Continuous interference on 5.9 GHz blocks V2X reception.", vector: "local wireless", feasibility: F(5, 5, 5, 5, 3) },
        ],
        mitigations: ["Graceful degradation to on-board sensing", "Multi-channel redundancy", "Monitoring of channel availability"],
      },
    ],
  },

  {
    name: "OBD-II Diagnostic Port & Tools",
    keywords: ["obd", "obd-ii", "obd2", "diagnostic", "uds", "diagnostics", "doip", "tester"],
    description: "On-board diagnostics port and UDS diagnostic services (physical and DoIP).",
    securityProperties: ["authorization", "integrity", "confidentiality"],
    damage: [
      { title: "Unauthorized ECU reprogramming", description: "Attacker reflashes ECUs (engine tuning, malware, removed safety limits) via the diagnostic port.", impact: { safety: 3, financial: 2, operational: 2, privacy: 0 } },
      { title: "Diagnostic data leakage", description: "Sensitive data (VIN, configurations, driving data) read out through diagnostic services.", impact: { safety: 0, financial: 1, operational: 0, privacy: 2 } },
    ],
    threats: [
      {
        title: "Unauthorized diagnostic session access",
        stride: "elevationOfPrivilege",
        description: "Attacker bypasses security access (UDS 0x27) to enter extended sessions and issue privileged services.",
        attackPaths: [
          { title: "Security access brute force / bypass", description: "Weak seed-key algorithm or unlimited retries lets the attacker unlock privileged services.", vector: "physical", feasibility: F(3, 3, 3, 5, 4) },
          { title: "DoIP exposed on vehicle Ethernet", description: "Remote tester access via exposed DoIP (e.g. via infotainment Wi-Fi bridge) with weak auth.", vector: "local network", feasibility: F(4, 3, 3, 3, 5) },
        ],
        mitigations: ["Strong challenge-response security access with rate limiting", "Cryptographic authentication of testers", "DoIP firewalled and TLS-protected", "Audit logging of diagnostic sessions", "Role-based service restrictions"],
      },
      {
        title: "Malware on diagnostic tools",
        stride: "tampering",
        description: "Infected OBD tools (dongles, workshop equipment) push malicious frames while a legit session is active.",
        attackPaths: [
          { title: "Infected workshop tester", description: "Workshop tool with malware performs unauthorized writes during routine service.", vector: "physical", feasibility: F(2, 2, 2, 2, 3) },
        ],
        mitigations: ["Authenticate and verify tester software", "Network isolation of diagnostic gateway", "Write-protection for non-service ECUs", "Endpoint security for workshop tooling"],
      },
    ],
  },

  {
    name: "Connected Vehicle Mobile App",
    keywords: ["app", "mobile app", "smartphone", "phone", "remote start", "remote control", "vehicle app", "telematics app", "companion app"],
    description: "Smartphone app for remote vehicle services (lock/unlock, remote start, charging, location).",
    securityProperties: ["confidentiality", "integrity", "authorization", "authenticity"],
    damage: [
      { title: "Account takeover enables vehicle theft", description: "Stolen app credentials let the attacker unlock/start vehicles or track them.", impact: { safety: 1, financial: 3, operational: 2, privacy: 3 } },
      { title: "Location and driving data exposure", description: "App data leaks expose the user's location, habits and vehicle status.", impact: { safety: 1, financial: 1, operational: 0, privacy: 4 } },
    ],
    threats: [
      {
        title: "Credential theft and replay",
        stride: "spoofing",
        description: "Attacker steals app credentials/tokens (phishing, malware, weak backend) and impersonates the user.",
        attackPaths: [
          { title: "Phishing or credential stuffing", description: "User credentials obtained via phishing or reused passwords.", vector: "remote", feasibility: F(4, 5, 5, 4, 5) },
          { title: "Token replay from compromised phone", description: "Malware on the user's phone exfiltrates session tokens.", vector: "remote", feasibility: F(3, 3, 4, 3, 4) },
        ],
        mitigations: ["MFA / passkeys for vehicle accounts", "Short-lived tokens with rotation", "Device attestation and binding", "Backend anomaly detection (new device, geo)", "Secure storage (keystore/Keychain)"],
      },
      {
        title: "Insecure API exposes vehicle functions",
        stride: "elevationOfPrivilege",
        description: "API bugs (IDOR, missing authZ) let attackers invoke vehicle commands for other users.",
        attackPaths: [
          { title: "IDOR on vehicle command API", description: "Enumerating vehicle IDs in API calls controls other users' vehicles.", vector: "remote", feasibility: F(4, 4, 3, 4, 5) },
        ],
        mitigations: ["Object-level authorization checks", "Penetration testing of APIs", "Command rate limiting and risk checks", "Second factor for safety-relevant commands"],
      },
    ],
  },

  {
    name: "Cloud / Connected Services Backend",
    keywords: ["cloud", "backend", "server", "api", "platform", "connected services", "fleet", "server-side", "portal", "billing"],
    description: "Cloud platform hosting vehicle APIs, fleet management, telemetry and user accounts.",
    securityProperties: ["confidentiality", "integrity", "availability", "authorization"],
    damage: [
      { title: "Fleet-wide vehicle manipulation", description: "Compromised backend is used to push malicious commands or updates to entire fleets.", impact: { safety: 3, financial: 4, operational: 3, privacy: 0 } },
      { title: "Massive personal data breach", description: "Customer PII, location history and vehicle data are exfiltrated from the backend.", impact: { safety: 0, financial: 4, operational: 1, privacy: 4 } },
    ],
    threats: [
      {
        title: "Compromised backend / admin credentials",
        stride: "elevationOfPrivilege",
        description: "Weak security in cloud infrastructure lets attackers control services or data.",
        attackPaths: [
          { title: "Stolen admin credentials / misconfigured IAM", description: "Overprivileged service accounts or leaked keys compromise the platform.", vector: "remote", feasibility: F(3, 3, 2, 2, 5) },
          { title: "Exploited web application vulnerability", description: "RCE in a web portal (e.g. SSRF, deserialisation) gives server access.", vector: "remote", feasibility: F(3, 3, 4, 5, 5) },
        ],
        mitigations: ["Zero-trust IAM with MFA and short-lived credentials", "Secrets management (vault)", "Regular pen tests and bug bounty", "Network segmentation and egress control", "SIEM with 24/7 monitoring"],
      },
      {
        title: "Vehicle API abuse and data scraping",
        stride: "informationDisclosure",
        description: "Attackers abuse open APIs to collect vehicle data or enumerate users.",
        attackPaths: [
          { title: "Scraping of telemetry endpoints", description: "Missing rate limits allow bulk data collection.", vector: "remote", feasibility: F(4, 5, 4, 5, 5) },
        ],
        mitigations: ["API rate limiting and quotas", "Authentication on all endpoints", "Data minimisation and pseudonymisation", "Anomaly detection on access patterns"],
      },
    ],
  },

  {
    name: "EV Charging / ISO 15118 Interface",
    keywords: ["charging", "charger", "evse", "15118", "plug", "ccs", "charge session", "billing", "plc"],
    description: "Electric vehicle charging interface and billing communication (ISO 15118 PLC / plug-and-charge).",
    securityProperties: ["integrity", "authenticity", "confidentiality", "authorization"],
    damage: [
      { title: "Unsafe charging conditions", description: "Manipulated charging parameters risk battery damage or fire.", impact: { safety: 3, financial: 3, operational: 2, privacy: 0 } },
      { title: "Billing and identity fraud", description: "Charging sessions billed to the wrong user or energy theft.", impact: { safety: 0, financial: 2, operational: 1, privacy: 1 } },
    ],
    threats: [
      {
        title: "Malicious EVSE impersonation",
        stride: "spoofing",
        description: "Attacker-controlled charger impersonates a legitimate one to negotiate unsafe or fraudulent sessions.",
        attackPaths: [
          { title: "Rogue charger at public location", description: "Attacker modifies or builds an EVSE that sends crafted ISO 15118 messages.", vector: "physical", feasibility: F(2, 2, 3, 3, 2) },
        ],
        mitigations: ["TLS with authenticated charger identity (contract certificates)", "Signed charge records (e-mobility protocols)", "Vehicle-side validation of charge profiles", "Certificate management for plug & charge"],
      },
      {
        title: "Charging communication interception",
        stride: "informationDisclosure",
        description: "Attacker eavesdrops on the PLC link to harvest identity or session data.",
        attackPaths: [
          { title: "Passive PLC tap at the charger", description: "Hardware tap or software radio captures the charging session.", vector: "physical", feasibility: F(4, 4, 4, 3, 4) },
        ],
        mitigations: ["Encrypted charging communication", "Minimal disclosure of identity data", "Session binding to the vehicle contract certificate"],
      },
    ],
  },
];

// Generic fallback when nothing matches
// Feasibility direction convention: see the anchor comment at the top of this file (line ~37).
const GENERIC_ASSET: AssetTemplate = {
  name: "Generic ECU / Electronic Control Unit",
  keywords: [],
  description: "An electronic control unit with firmware, communication interfaces and possible external connectivity.",
  securityProperties: ["integrity", "availability", "authenticity"],
  damage: [
    { title: "Unauthorized modification of ECU behaviour", description: "Attacker changes firmware or calibration, altering vehicle behaviour in unsafe ways.", impact: { safety: 3, financial: 2, operational: 1, privacy: 0 } },
    { title: "ECU becomes a pivot point", description: "Compromised ECU is used to attack other vehicle systems.", impact: { safety: 2, financial: 2, operational: 2, privacy: 1 } },
  ],
  threats: [
    {
      title: "Firmware extraction and reverse engineering",
      stride: "informationDisclosure",
      description: "Attacker dumps ECU firmware via debug or read-out services to find vulnerabilities.",
      attackPaths: [
        { title: "Debug port (JTAG/SWD) read-out", description: "Physical access to the debug interface reads flash contents.", vector: "physical", feasibility: F(3, 3, 3, 2, 4) },
      ],
      mitigations: ["Debug interfaces disabled in production", "Secure boot and encrypted firmware images", "Tamper-resistant packaging", "Code obfuscation for critical IP"],
    },
    {
      title: "Unauthorized diagnostic write access",
      stride: "tampering",
      description: "Attacker uses diagnostic services to write calibration or state data.",
      attackPaths: [
        { title: "Security access bypass on UDS", description: "Weak seed-key algorithm allows session unlock.", vector: "physical", feasibility: F(3, 3, 3, 4, 4) },
      ],
      mitigations: ["Strong security access", "Signed data entries", "Write audit logging", "ECU authentication of testers"],
    },
    {
      title: "Malicious firmware installation",
      stride: "tampering",
      description: "Attacker flashes attacker-controlled firmware onto the ECU.",
      attackPaths: [
        { title: "Bootloader reflash via exploit", description: "Bootloader vulnerability allows unsigned code execution.", vector: "physical", feasibility: F(2, 3, 3, 2, 2) },
      ],
      mitigations: ["Secure boot chain with fused root key", "Signed bootloader and application images", "Anti-rollback counters"],
    },
  ],
};


// ------------------------------------------------------------------ matching

/** Match complete words/phrases, treating separators such as CAN-bus and CAN bus alike. */
function normalizedTerms(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function matchTemplates(text: string): AssetTemplate[] {
  const terms = ` ${normalizedTerms(text)} `;
  const ranked = ASSET_TEMPLATES.map((template) => {
    const matches = template.keywords.map(normalizedTerms).filter((keyword) => terms.includes(` ${keyword} `));
    // Specific phrases outrank broad interface words; equal scores retain catalog order.
    return { template, score: matches.length ? Math.max(...matches.map((keyword) => keyword.length)) : 0 };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
  return [...ranked.map(({ template }) => template), GENERIC_ASSET];
}

const fill = (s: string, name: string) => s.split("{A}").join(name);

// ------------------------------------------------------------------ heuristics

export interface DamageDraft { title: string; description: string; impact: ImpactRating }
export interface ThreatDraft { title: string; description: string; stride: StrideCat; attackPaths: AttackPathTemplate[]; mitigations: string[] }
export interface AssetDraft { name: string; description: string; securityProperties: SecProp[]; damageScenarios: DamageDraft[]; threatScenarios: ThreatDraft[] }

export function suggestAssetDrafts(itemName: string, itemDescription: string): AssetDraft[] {
  const text = [itemName, itemDescription].join(" ");
  const tpls = matchTemplates(text).slice(0, 5);
  return tpls.map((t) => ({
    name: t.name,
    description: fill(t.description, t.name),
    securityProperties: [...t.securityProperties],
    damageScenarios: t.damage.map((d) => ({
      title: d.title,
      description: fill(d.description, t.name),
      impact: { ...d.impact },
    })),
    threatScenarios: t.threats.map((th) => ({
      title: th.title,
      description: fill(th.description, t.name),
      stride: th.stride,
      attackPaths: th.attackPaths.map((ap) => ({
        title: fill(ap.title, t.name),
        description: fill(ap.description, t.name),
        vector: ap.vector,
        feasibility: { ...ap.feasibility },
      })),
      mitigations: [...th.mitigations],
    })),
  }));
}

export function templateFor(assetName: string, description = ""): AssetTemplate {
  const named = matchTemplates(assetName)[0];
  return named !== GENERIC_ASSET ? named : matchTemplates(description)[0];
}

export function suggestDamage(assetName: string): DamageDraft[] {
  const t = templateFor(assetName);
  return t.damage.map((d) => ({
    title: d.title,
    description: fill(d.description, assetName),
    impact: { ...d.impact },
  }));
}

export function suggestThreats(assetName: string, assetDescription: string): ThreatDraft[] {
  const t = templateFor(assetName, assetDescription);
  return t.threats.map((th) => ({
    title: th.title,
    description: fill(th.description, assetName),
    stride: th.stride,
    attackPaths: th.attackPaths.map((ap) => ({
      title: fill(ap.title, assetName),
      description: fill(ap.description, assetName),
      vector: ap.vector,
      feasibility: { ...ap.feasibility },
    })),
    mitigations: [...th.mitigations],
  }));
}

export function suggestAttackPaths(assetName: string, threatTitle: string): AttackPathTemplate[] {
  const t = templateFor(assetName);
  const firstWord = threatTitle.trim().toLowerCase().split(" ")[0] ?? "";
  // An empty title makes `includes("")` true and an unmatched title used to fall back to the
  // first template threat — both return arbitrary paths presented as suggestions. The only
  // caller (the offline AI fallback) renders the list as-is, so an empty list is the
  // graceful "no suggestions" answer.
  if (!firstWord) return [];
  const th = t.threats.find((x) => x.title.toLowerCase().includes(firstWord));
  return th ? th.attackPaths : [];
}

export function suggestFeasibility(assetName: string): FeasibilityMetrics {
  const t = templateFor(assetName);
  // Feasibility direction convention: see the anchor comment at the top of this file (line ~37).
  // F(3,3,3,3,3) is a flat tuple, which the "AVOID FLAT TUPLES" rule above normally forbids -- but
  // templateFor() always resolves to ASSET_TEMPLATES or GENERIC_ASSET, and every one of those has
  // threats[0].attackPaths[0] set, so this `??` branch is unreachable. It is a type-safe default
  // required by the optional-chain syntax, not a feasibility judgement, so it is exempt from that
  // rule rather than in violation of it.
  const ap = t.threats[0]?.attackPaths[0]?.feasibility ?? F(3, 3, 3, 3, 3);
  return { ...ap };
}

export function suggestMitigations(stride: StrideCat): string[] {
  return STRIDE_MITIGATIONS[stride].slice(0, 4);
}

/** Instantiate an asset directly from a given template. The single instantiation path shared
 *  by the built-in catalog (`draftAsset`) and the explicit platform packs in platform-catalog.ts. */
export function draftAssetFromTemplate(t: AssetTemplate, name = t.name, description = ""): Asset {
  const asset: Asset = {
    id: uid("ast"),
    name,
    description: description || fill(t.description, name),
    securityProperties: [...t.securityProperties],
    damageScenarios: t.damage.map((d) => newDamage({
      title: d.title,
      description: fill(d.description, name),
      impact: { ...d.impact },
    })),
    threatScenarios: t.threats.map((th) => newThreat({
      title: th.title,
      description: fill(th.description, name),
      stride: th.stride,
      attackPaths: th.attackPaths.map((ap) => newAttackPath({
        title: fill(ap.title, name),
        description: fill(ap.description, name),
        vector: ap.vector,
        feasibility: { ...ap.feasibility },
      })),
      pendingControlTitles: [...th.mitigations],
    })),
  };
  return asset;
}

export function draftAsset(name: string, description: string): Asset {
  return draftAssetFromTemplate(templateFor(name, description), name, description);
}

export function draftDamage(name: string, description: string): DamageScenario[] {
  const t = templateFor(name, description);
  return t.damage.map((d) => newDamage({
    title: d.title,
    description: fill(d.description, name),
    impact: { ...d.impact },
  }));
}

export function draftThreats(name: string, description: string): ThreatScenario[] {
  const t = templateFor(name, description);
  return t.threats.map((th) => newThreat({
    title: th.title,
    description: fill(th.description, name),
    stride: th.stride,
    attackPaths: th.attackPaths.map((ap) => newAttackPath({
      title: fill(ap.title, name),
      description: fill(ap.description, name),
      vector: ap.vector,
      feasibility: { ...ap.feasibility },
    })),
    pendingControlTitles: [...th.mitigations],
  }));
}

// ------------------------------------------------------------------ mitigation catalog

export const STRIDE_MITIGATIONS: Record<StrideCat, string[]> = {
  spoofing: [
    "Message authentication (MACs / CANsec) on critical signals",
    "Mutual TLS with per-vehicle certificates",
    "UWB ranging for keyless entry (distance bounding)",
    "PKI with short-lived certificates and revocation for V2X",
    "Strong challenge-response authentication for testers",
  ],
  tampering: [
    "Signed firmware and OTA images with secure boot chain",
    "HSM-backed integrity measurement and attestation",
    "Anti-rollback version counters",
    "Write-protected configuration via authenticated sessions",
    "Intrusion detection monitoring integrity events",
  ],
  repudiation: [
    "Signed audit logs (tamper-evident logging)",
    "Non-repudiable update and diagnostic records",
    "Hardware unique keys binding actions to device",
    "Certificate-based identity for ECUs and backend",
  ],
  informationDisclosure: [
    "Encryption of data at rest and in transit (TLS)",
    "Data minimisation and pseudonymisation",
    "Secure debug interfaces (disabled in production)",
    "Access control with least privilege",
    "Secure key storage in HSM/secure element",
  ],
  denialOfService: [
    "Gateway filtering, rate limiting and firewalling",
    "Network segmentation into security zones",
    "Fail-safe graceful degradation (safe state)",
    "IDS with anomaly detection on bus and radio",
    "Redundant communication paths for safety functions",
  ],
  elevationOfPrivilege: [
    "Secure boot with hardware root of trust",
    "Privilege separation (hypervisor / TEE / sandboxing)",
    "Strong UDS security access with rate limiting",
    "Timely patching of known vulnerabilities",
    "Fuzz testing of exposed parsers",
  ],
};

export const GENERIC_MITIGATIONS = [
  "Secure software development lifecycle (SSDLC) with threat modelling",
  "Hardware security module (HSM) for key operations",
  "Penetration testing before release",
  "Security monitoring and incident response",
  "Cybersecurity management per ISO/SAE 21434",
];

// ------------------------------------------------------------------ offline Q&A

export interface QAPair { keywords: string[]; answer: string }

export const OFFLINE_QA: QAPair[] = [

  { keywords: ["feasibility","attack feasibility","elapsed time","equipment","window of opportunity","expertise","knowledge"], answer: "## Attack feasibility (ISO/SAE 21434)\nAttack feasibility is derived from five metrics, each rated 1 (very low feasibility) to 5 (very high feasibility):\n1. **Elapsed time** — how long the attack takes\n2. **Specialist expertise** — the skill level required\n3. **Knowledge of the item** — how much insider knowledge is needed\n4. **Window of opportunity** — how accessible the target is\n5. **Equipment** — how specialised the hardware/software must be\nRate each metric by how much it **helps** an attacker, not by how much work it represents: a long elapsed time, rare expertise or specialised equipment make an attack *harder*, so they score **low**. A value of 5 means the attack demands very little — an attacker can pull it off easily.\nThe overall feasibility value combines the five metrics by the analysis's method, chosen in Settings: an Annex G-derived **attack potential** (the default for new analyses; a 5-level adaptation of the standard's 4-level tables, with its High band split in two), their **average**, or their **maximum**. Existing analyses keep the method they were rated under. This value feeds the risk matrix together with the impact value." },
  { keywords: ["risk matrix","risk value","risk level","acceptable","treatment","critical","high risk"], answer: "## Risk value and treatment\nRisk value is computed from **impact value × attack feasibility** using a 5×5 matrix (see the Report view for the matrix itself):\n- **1 — none**, **2 — low**: acceptable, risk can be accepted\n- **3 — medium**: needs review and justification\n- **4 — high**, **5 — critical**: not acceptable — risk treatment (mitigation) required before release\nImpact value comes from the worst category of each damage scenario (safety, financial, operational, privacy), each rated 0–4. Per ISO/SAE 21434, risk treatment options are: risk reduction (mitigations), risk avoidance, risk sharing (insurance), and risk acceptance (with justification)." },
  { keywords: ["damage scenario","damage","impact"], answer: "## Damage scenarios\nA damage scenario describes the **consequences** for the vehicle, occupants, other road users, or the organisation if an asset's security properties are violated — e.g. “loss of braking control leads to an accident” or “personal data is exfiltrated”.\nRate the impact in four categories, each 0–4:\n- **Safety (S)** — harm to persons\n- **Financial (F)** — monetary loss\n- **Operational (O)** — impact on vehicle/fleet operation\n- **Privacy (P)** — personal data impact\nThe worst category + 1 gives the impact value (1–5) used in the risk matrix." },
  { keywords: ["threat scenario","stride","attack path"], answer: "## Threat scenarios and attack paths\nA threat scenario describes **how an attacker could violate** the asset's security properties (the “what could happen”), while attack paths describe the concrete **steps and entry points** (the “how”).\nSTRIDE categories are a practical way to classify threat scenarios:\n- **Spoofing** — faking identity (e.g. forged bus messages, rogue base station)\n- **Tampering** — modifying data or code (e.g. unsigned firmware)\n- **Repudiation** — denying actions (e.g. forged diagnostic records)\n- **Information disclosure** — data leaks (e.g. wiretapping)\n- **Denial of service** — availability loss (e.g. bus flooding)\n- **Elevation of privilege** — gaining more rights (e.g. RCE via media parsing)\nEach attack path carries its own feasibility metrics and optionally references a damage scenario, so you can compute per-path risk." },
  { keywords: ["mitigation","countermeasure","reduce","protect","secure boot","hsm"], answer: "## Mitigations\nMitigations reduce risk by lowering **attack feasibility**, **impact**, or both. Automotive best practice includes:\n- **Secure boot + HSM** — hardware root of trust for firmware and keys\n- **Signed OTA updates** with anti-rollback (e.g. Uptane)\n- **Message authentication (CANsec/MACs)** on safety-critical signals\n- **Network segmentation** with zonal firewalls and a hardened gateway\n- **Intrusion detection (IDS)** on the in-vehicle network\n- **Strong UDS security access** with rate limiting\n- **Data minimisation and encryption** for privacy\n- **Backend zero-trust** (MFA, short-lived credentials, monitoring)\nMitigations are stored per threat scenario; the Report view marks threats without mitigations as a gap." },
  { keywords: ["iso","21434","standard","compliance","procedure","methodology"], answer: "## ISO/SAE 21434 methodology\nThe standard defines a cybersecurity engineering process for road vehicles. The TARA workflow this app implements:\n1. **Item definition** — scope and components of the item under analysis\n2. **Asset identification** — assets and their security properties\n3. **Damage scenarios** — impact assessment (S/F/O/P, 0–4)\n4. **Threat scenarios** — STRIDE-based, with attack paths\n5. **Attack feasibility** — five metrics (time, expertise, knowledge, window, equipment)\n6. **Risk value** — impact × feasibility via a 5×5 matrix\n7. **Risk treatment** — mitigations for risks above the acceptance threshold\n8. **Reporting** — the generated report mirrors this structure" },
  { keywords: ["asset","security property","confidentiality","integrity","availability","authenticity"], answer: "## Assets and security properties\nAn asset is something that needs protection — an ECU, a data set, a communication channel, a service. For each asset you define its **security properties** (what must hold):\n- **Confidentiality** — no unauthorised read access\n- **Integrity** — no unauthorised modification\n- **Availability** — accessible when needed\n- **Authenticity** — genuine origin of data/entities\n- **Authorization** — only authorised actors act\n- **Non-repudiation** — actions cannot be denied\nThe built-in library ships templates for common automotive assets (infotainment, TCU, OTA, CAN backbone, gateway, ADAS, braking, BMS, keyless, V2X, OBD, mobile app, cloud, charging) — browse them in the Threat Library and add them to a project with one click." },
  { keywords: ["hello","hi ","help","what can you do","who are you"], answer: "## oxTARA\nI'm your AI cybersecurity TARA assistant for automotive threat analysis and risk assessment (ISO/SAE 21434).\nI can help you:\n- **Draft items and assets** from a short description\n- **Generate damage scenarios** with S/F/O/P impact ratings\n- **Propose threat scenarios** (STRIDE) with concrete attack paths\n- **Assess attack feasibility** for each path\n- **Recommend mitigations** for unacceptable risks\n- **Explain methodology** and terminology\nRight now I'm running on the **built-in automotive knowledge base**. To use an LLM (OpenAI-compatible API or Ollama), configure it in Settings. My suggestions can be inserted into your TARA model with one click." },

];

export function offlineAnswer(question: string): string | null {
  const q = question.toLowerCase();
  for (const pair of OFFLINE_QA) {
    if (pair.keywords.some((k) => q.includes(k))) return pair.answer;
  }
  return null;
}
