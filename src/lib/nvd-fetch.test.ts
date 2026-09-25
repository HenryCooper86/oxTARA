import { describe, expect, it } from "vitest";
import { nvdEligibleComponents, nvdToGenericAdvisory, severityFromCvss } from "./nvd-fetch";
import { importAdvisoryDocument } from "./continuous-operations";
import { addBomComponent } from "./continuous-assurance";
import {
  addGovernanceMember, ensureProjectGovernance,
} from "./governance";
import { ensureProjectContinuousAssurance } from "./continuous-assurance";
import { newProject } from "./engine";
import type { Project } from "./types";

const NVD_BODY = JSON.stringify({
  resultsPerPage: 2,
  vulnerabilities: [
    {
      cve: {
        id: "CVE-2026-1234",
        descriptions: [{ lang: "en", value: "A flaw in the parser." }, { lang: "es", value: "Un fallo." }],
        published: "2026-01-02T00:00:00.000Z",
        lastModified: "2026-01-03T00:00:00.000Z",
        references: [{ url: "https://nvd.nist.gov/vuln/detail/CVE-2026-1234" }],
        metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.8, baseSeverity: "CRITICAL" } }] },
      },
    },
    {
      cve: {
        id: "CVE-2026-5678",
        descriptions: [],
        metrics: {}, // no CVSS — severity must fall through to unknown, never invented
      },
    },
  ],
});

describe("the NVD feed mapping", () => {
  it("maps NVD records into the generic advisory shape with CPE correlation", () => {
    const merged = nvdToGenericAdvisory([
      { cpe: "cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*", ok: true, body: NVD_BODY },
      { cpe: "cpe:2.3:a:example:lib:1.0:*:*:*:*:*:*:*", ok: false, error: "NVD returned 403" },
    ]);
    expect(merged.fetchedCpes).toBe(1);
    expect(merged.failedCpes).toEqual(["cpe:2.3:a:example:lib:1.0:*:*:*:*:*:*:*"]);
    const parsed = JSON.parse(merged.document);
    expect(parsed.vulnerabilities).toHaveLength(2);
    const first = parsed.vulnerabilities[0];
    expect(first.cveId).toBe("CVE-2026-1234");
    expect(first.summary).toBe("A flaw in the parser."); // English description preferred
    expect(first.severity).toBe("critical");
    expect(first.cvssScore).toBe(9.8);
    expect(first.cpes).toEqual(["cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*"]);
    expect(parsed.vulnerabilities[1].severity).toBe("unknown");
  });

  it("derives severity bands from scores and never invents one", () => {
    expect(severityFromCvss(9.1, undefined)).toBe("critical");
    expect(severityFromCvss(7.0, undefined)).toBe("high");
    expect(severityFromCvss(4.2, undefined)).toBe("medium");
    expect(severityFromCvss(1.1, undefined)).toBe("low");
    expect(severityFromCvss(undefined, undefined)).toBe("unknown");
    expect(severityFromCvss(undefined, "HIGH")).toBe("high");
  });

  it("targets one component per distinct CPE", () => {
    const components = [
      { id: "c1", cpe: "cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*" },
      { id: "c2", cpe: "cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*" },
      { id: "c3", cpe: undefined },
    ] as never;
    expect(nvdEligibleComponents({ components } as never)).toHaveLength(1);
  });

  it("correlates to a component by CPE through the sealed import path", () => {
    const T0 = "2026-09-25T10:00:00.000Z";
    let project: Project = ensureProjectGovernance(newProject({ id: "p1", name: "NVD fixture" }), T0, "gaudit");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
    project = ensureProjectContinuousAssurance(project, T0, "caudit");
    // The component must enter through the audited inventory path — hand-injecting it breaks
    // the sealed history chain, exactly as it should.
    project = addBomComponent(project, {
      name: "mbedtls",
      version: "3.2.1",
      type: "library",
      cpe: "cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*",
      bomRef: "comp-1",
    }, "owner", T0, "comp-1", "caudit-comp");
    const merged = nvdToGenericAdvisory([{ cpe: "cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*", ok: true, body: NVD_BODY }]);
    const imported = importAdvisoryDocument(project, {
      format: "genericAdvisory",
      sourceName: "NVD (live)",
      document: merged.document,
    }, "owner", T0, "import-1", "caudit-1");
    const vulnerabilities = imported.continuousAssurance!.vulnerabilities;
    expect(vulnerabilities.map((vulnerability) => vulnerability.cveId)).toEqual(["CVE-2026-1234", "CVE-2026-5678"]);
    expect(vulnerabilities[0].severity).toBe("critical");
    expect(vulnerabilities[0].componentIds).toEqual(["comp-1"]);
    expect(vulnerabilities[0].source).toBe("NVD (live)");
  });
});
