// Single source of truth for the domain vocabulary an engineer meets in the UI.
// Wording is kept consistent with the app's own guidance (catalog.ts methodology
// answers, ASIL_META in safety.ts, the CAL panel). Each definition is ONE sentence.
// `clause` is set only where the reference is certain; otherwise it is omitted
// rather than guessed. Rendered by components/ui/Term.tsx.

export interface GlossaryEntry {
  /** Short label as shown in the UI. */
  term: string;
  /** Spelled-out form. */
  expansion: string;
  /** One plain-language sentence. */
  definition: string;
  /** Standard and part/annex the term comes from, when certain. */
  clause?: string;
}

export const GLOSSARY = {
  hara: {
    term: "HARA",
    expansion: "Hazard analysis and risk assessment",
    definition: "The functional-safety analysis that identifies hazardous events and rates each one to derive its ASIL and safety goal.",
    clause: "ISO 26262-3",
  },
  sec: {
    term: "S/E/C",
    expansion: "Severity / Exposure / Controllability",
    definition: "The three ratings of a hazardous event (how bad the harm, how often the situation occurs, how well a driver can avoid it) that together determine its ASIL.",
    clause: "ISO 26262-3",
  },
  asil: {
    term: "ASIL",
    expansion: "Automotive Safety Integrity Level",
    definition: "The risk class from A (lowest) to D (highest) that sets how rigorous the safety measures for a hazardous event must be.",
    clause: "ISO 26262-3",
  },
  qm: {
    term: "QM",
    expansion: "Quality management",
    definition: "The rating for events whose risk is low enough that ordinary quality management suffices and no ASIL-specific safety measures are required.",
    clause: "ISO 26262-3",
  },
  ftti: {
    term: "FTTI",
    expansion: "Fault tolerant time interval",
    definition: "The shortest time from a fault occurring to a possible hazardous event if no safety mechanism reacts, so detection and reaction must complete within it.",
    clause: "ISO 26262-1",
  },
  safeState: {
    term: "Safe state",
    expansion: "Safe state",
    definition: "The operating mode, free of unreasonable risk, that the system must reach and hold when a fault or failure is detected.",
    clause: "ISO 26262-1",
  },
  vex: {
    term: "VEX",
    expansion: "Vulnerability Exploitability eXchange",
    definition: "A statement of whether a product is actually affected by a known vulnerability (CVE), with a justification when it is not.",
  },
  bom: {
    term: "BOM",
    expansion: "Bill of materials (SBOM when it lists software)",
    definition: "The inventory of every component, with its version and supplier, that makes up the product, so a newly published vulnerability can be matched to what you actually ship.",
  },
  sealedRecord: {
    term: "Sealed record",
    expansion: "Sealed record",
    definition: "An entry whose content is locked by a SHA-256 digest and chained into the audit history, so any later change to it is detectable.",
  },
  attackPotential: {
    term: "Attack potential",
    expansion: "Attack potential-based approach",
    definition: "An attack feasibility rating derived from the effort an attacker needs (elapsed time, expertise, knowledge of the item, window of opportunity and equipment).",
    clause: "ISO/SAE 21434 Annex G",
  },
  cal: {
    term: "CAL",
    expansion: "Cybersecurity Assurance Level",
    definition: "A level from 1 to 4 that sets how much rigor the cybersecurity activities for an item or component need.",
    clause: "ISO/SAE 21434 Annex E",
  },
} as const satisfies Record<string, GlossaryEntry>;

export type GlossaryKey = keyof typeof GLOSSARY;
