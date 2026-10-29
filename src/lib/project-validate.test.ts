// Import-boundary validation of the architecture (DFD) slice. The rule pack
// (dfd.ts) consumes security-profile flags as booleans and canvas/edit code
// keys on element/flow/boundary ids, so a hand-edited project file that swaps a
// boolean for a truthy string or reuses an id must be refused at the import
// boundary, not discovered as a duplicate record or a silently asserted
// protection later.
import { describe, expect, it } from "vitest";
import { validateImportedProject } from "./project-validate";
import { makeProject } from "./__fixtures__/project";
import type { ArchElement, DataFlow, Project } from "./types";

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
