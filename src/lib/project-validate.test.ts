// Import-boundary validation of the architecture (DFD) slice. The rule pack
// (dfd.ts) consumes security-profile flags as booleans and canvas/edit code
// keys on element/flow/boundary ids, so a hand-edited project file that swaps a
// boolean for a truthy string or reuses an id must be refused at the import
// boundary, not discovered as a duplicate record or a silently asserted
// protection later.
import { describe, expect, it } from "vitest";
import { validateImportedProject } from "./project-validate";
import { makeProject } from "./__fixtures__/project";
import { CONTINUOUS_ASSURANCE_GENESIS_HASH, ensureProjectContinuousAssurance } from "./continuous-assurance";
import { canonicalJson, sha256 } from "./governance";
import type { ArchElement, BomComponent, DataFlow, Project } from "./types";

function element(over: Partial<ArchElement> = {}): ArchElement {
  return {
    id: "elm-1",
    name: "Gateway",
    kind: "process",
    description: "Central gateway",
    boundaries: [],
    ...over,
  };
}

function flow(over: Partial<DataFlow> = {}): DataFlow {
  return {
    id: "flow-1",
    name: "CAN frames",
    sourceId: "elm-1",
    targetId: "elm-2",
    protocol: "CAN",
    crossesBoundary: false,
    authenticated: false,
    description: "Bus traffic",
    ...over,
  };
}

function projectWith(architecture: Project["architecture"]): Project {
  return makeProject({ architecture });
}

describe("validateImportedProject architecture", () => {
  it("accepts a coherent architecture with typed security profiles", () => {
    const project = projectWith({
      elements: [
        element({ id: "elm-1", security: { secureBoot: true, outOfScopeReason: "" } }),
        element({ id: "elm-2", kind: "dataStore" }),
      ],
      flows: [flow({ security: { integrityProtected: true } })],
    });
    expect(validateImportedProject(project)).toBeNull();
  });

  it("refuses a wrong-typed element security flag that threat generation would read as truthy", () => {
    // "false" is truthy: without this check the imported model would assert
    // secure boot the element does not have, suppressing tampering candidates.
    const project = projectWith({
      elements: [element({ security: { secureBoot: "false" as unknown as boolean } })],
      flows: [flow()],
    });
    expect(validateImportedProject(project)).toMatch(/non-boolean secureBoot flag/);
  });

  it("refuses a wrong-typed flow security flag that would suppress a rule-pack candidate", () => {
    const project = projectWith({
      elements: [element({ id: "elm-1" }), element({ id: "elm-2", kind: "dataStore" })],
      flows: [flow({ security: { integrityProtected: "false" as unknown as boolean } })],
    });
    expect(validateImportedProject(project)).toMatch(/non-boolean integrityProtected flag/);
  });

  it("refuses duplicate element, flow, and boundary ids", () => {
    const duplicatedElement = projectWith({
      elements: [element(), element({ name: "Gateway copy" })],
      flows: [flow()],
    });
    expect(validateImportedProject(duplicatedElement)).toMatch(/Architecture element id elm-1 is used more than once\./);

    const duplicatedFlow = projectWith({
      elements: [element(), element({ id: "elm-2", kind: "dataStore" })],
      flows: [flow(), flow({ name: "CAN copy" })],
    });
    expect(validateImportedProject(duplicatedFlow)).toMatch(/Data flow id flow-1 is used more than once\./);

    const duplicatedBoundary = projectWith({
      elements: [element(), element({ id: "elm-2", kind: "dataStore" })],
      flows: [flow()],
      boundaries: [
        { id: "bnd-1", name: "Vehicle", x: 0, y: 0, width: 10, height: 10 },
        { id: "bnd-1", name: "Powertrain", x: 20, y: 20, width: 10, height: 10 },
      ],
    });
    expect(validateImportedProject(duplicatedBoundary)).toMatch(/Trust boundary id bnd-1 is used more than once\./);
  });
});

describe("validateImportedProject architecture record fields", () => {
  // Guards against a validation rewrite that kept the duplicate-id checks but
  // silently dropped the field checks: consumers call .toLowerCase() on these
  // names, so a malformed record must be refused at the boundary.
  it("refuses an element, flow, or boundary whose name is not a string", () => {
    const missingElementName = projectWith({
      elements: [element({ name: undefined as unknown as string })],
      flows: [flow()],
    });
    expect(validateImportedProject(missingElementName)).toMatch(/Architecture element elm-1 is missing a name\./);

    const missingFlowName = projectWith({
      elements: [element(), element({ id: "elm-2", kind: "dataStore" })],
      flows: [flow({ name: 7 as unknown as string })],
    });
    expect(validateImportedProject(missingFlowName)).toMatch(/Data flow flow-1 is missing a name\./);

    const missingBoundaryName = projectWith({
      elements: [element(), element({ id: "elm-2", kind: "dataStore" })],
      flows: [flow()],
      boundaries: [{ id: "bnd-1", name: null as unknown as string, x: 0, y: 0, width: 10, height: 10 }],
    });
    expect(validateImportedProject(missingBoundaryName)).toMatch(/Trust boundary bnd-1 is missing a name\./);
  });
});

describe("assurance claim history on import", () => {
  const archived = { status: "rejected", statement: "Display timing verified", rationale: "" };
  function check(history: unknown) {
    return validateImportedProject({ ...makeProject(), assurance: {
      goals: [], claims: [{ id: "display", decisionHistory: history }],
    } });
  }
  it("accepts legacy claims and prior decisions with missing attribution", () => {
    expect(check(undefined)).toBeNull();
    expect(check([archived])).toBeNull();
  });
  it("identifies unreadable history entries at import", () => {
    expect(check("rejected")).toMatch(/list of previous decisions/);
    expect(check([{ ...archived, status: "draft" }])).toMatch(/previous decision 1/);
    expect(check([{ ...archived, rationale: [] }])).toMatch(/rationale as text/);
    expect(check([{ ...archived, decidedBy: {} }])).toMatch(/reviewer must be text/);
  });
});

describe("validateImportedProject continuous assurance", () => {
  const T0 = "2026-08-25T10:00:00.000Z";

  function assured(): Project {
    return ensureProjectContinuousAssurance(makeProject({ id: "project-1" }), T0, "caudit-genesis");
  }

  it("accepts a verified current-schema history", () => {
    expect(validateImportedProject(assured())).toBeNull();
  });

  it("refuses a state that is not a record", () => {
    const project = { ...assured(), continuousAssurance: "sealed" } as unknown as Project;
    expect(validateImportedProject(project)).toMatch(/The project's continuous-assurance state must be an object\./);
  });

  it("refuses a schema version this oxTARA cannot read", () => {
    const project = assured();
    const unreadable = { ...project.continuousAssurance!, schemaVersion: 3 } as unknown as Project["continuousAssurance"];
    expect(validateImportedProject({ ...project, continuousAssurance: unreadable }))
      .toMatch(/continuous-assurance schema version 3 is not supported/);
  });

  it("refuses a tampered audit entry", () => {
    // The tampering shape follows continuous-assurance.test.ts's integrity cases:
    // rewrite one field behind the chain's back and the seal must notice.
    const project = assured();
    const tampered = structuredClone(project.continuousAssurance!);
    tampered.auditLog[0].summary = "Altered after sealing";
    expect(validateImportedProject({ ...project, continuousAssurance: tampered }))
      .toMatch(/continuous-assurance history is invalid: a continuous-assurance audit entry was modified\./);
  });

  it("refuses a broken hash chain", () => {
    const project = assured();
    const tampered = structuredClone(project.continuousAssurance!);
    tampered.auditLog[0].previousHash = "f".repeat(64);
    expect(validateImportedProject({ ...project, continuousAssurance: tampered }))
      .toMatch(/continuous-assurance history is invalid: the continuous-assurance hash chain is broken\./);
  });

  it("refuses records rewritten behind the sealed history", () => {
    const project = assured();
    const tampered = structuredClone(project.continuousAssurance!);
    tampered.components.push({ id: "component-extra" } as unknown as BomComponent);
    expect(validateImportedProject({ ...project, continuousAssurance: tampered }))
      .toMatch(/continuous-assurance history is invalid: the assurance records no longer match the sealed history\./);
  });

  it("refuses a malformed state instead of throwing on it", () => {
    const project = assured();
    const truncated = { schemaVersion: 2 } as unknown as Project["continuousAssurance"];
    expect(validateImportedProject({ ...project, continuousAssurance: truncated }))
      .toMatch(/continuous-assurance history is malformed and cannot be verified\./);
  });

  it("still accepts a genuine version-1 history, leaving its upgrade to the storage migration", () => {
    // Hand-minted with governance's own digest primitives, the same way
    // continuous-assurance.test.ts reseals chains: verification checks the seal
    // over whatever fields are present, so this minimal v1 shape is exactly
    // what a pre-Phase-6 producer wrote. The version gate must let it through —
    // only the v1→v2 migration downstream may upgrade it.
    const stateHash = sha256(canonicalJson({
      schemaVersion: 1,
      components: [],
      vulnerabilities: [],
      vexStatements: [],
      testEvidence: [],
      changeImpacts: [],
    }));
    const unsigned = {
      id: "caudit-genesis",
      occurredAt: T0,
      action: "continuousAssurance.initialized",
      entityType: "continuousAssurance",
      entityId: "project-1",
      summary: "Continuous-assurance controls initialized",
      sequence: 1,
      previousHash: CONTINUOUS_ASSURANCE_GENESIS_HASH,
      stateHash,
    };
    const v1 = {
      schemaVersion: 1,
      components: [],
      vulnerabilities: [],
      vexStatements: [],
      testEvidence: [],
      changeImpacts: [],
      auditLog: [{ ...unsigned, hash: sha256(canonicalJson(unsigned)) }],
    } as unknown as Project["continuousAssurance"];
    expect(validateImportedProject({ ...assured(), continuousAssurance: v1 })).toBeNull();
  });
});
