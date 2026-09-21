import { describe, expect, it } from "vitest";
import { mergeOsvResponses, osvEligibleComponents, type OsvFetchResult } from "./osv-fetch";
import { makeProject } from "./__fixtures__/project";
import { addBomComponent, continuousAssuranceStateOf, ensureProjectContinuousAssurance } from "./continuous-assurance";
import { addGovernanceMember, ensureProjectGovernance } from "./governance";

const T0 = "2026-09-01T08:00:00Z";

function bomState(): ReturnType<typeof continuousAssuranceStateOf> {
  let project = ensureProjectGovernance(makeProject(), T0, "gaudit-genesis");
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
  project = addBomComponent(project, { name: "mbedtls", version: "3.2.1", type: "library", purl: "pkg:generic/mbedtls@3.2.1" }, "owner", T0, "bom-1", "caudit-1");
  project = addBomComponent(project, { name: "mbedtls (duplicate purl)", version: "3.2.1", type: "library", purl: "pkg:generic/mbedtls@3.2.1" }, "owner", T0, "bom-2", "caudit-2");
  project = addBomComponent(project, { name: "no-purl lib", version: "1.0", type: "library" }, "owner", T0, "bom-3", "caudit-3");
  return continuousAssuranceStateOf(project);
}

describe("osvEligibleComponents", () => {
  it("lists one component per distinct purl, skipping purl-less ones", () => {
    const components = osvEligibleComponents(bomState());
    expect(components).toHaveLength(1);
    expect(components[0]).toMatchObject({ name: "mbedtls", purl: "pkg:generic/mbedtls@3.2.1" });
  });
});

describe("mergeOsvResponses", () => {
  const ok = (purl: string, vulns: unknown[]): OsvFetchResult => ({ purl, ok: true, body: JSON.stringify({ vulns }) });

  it("merges every successful body into one OSV document and names the failures", () => {
    const merged = mergeOsvResponses([
      ok("pkg:generic/mbedtls@3.2.1", [{ id: "GHSA-1111" }]),
      ok("pkg:generic/zlib@1.2", [{ id: "GHSA-2222" }, { id: "CVE-2026-1" }]),
      { purl: "pkg:generic/bad@1", ok: false, error: "OSV returned 503" },
    ]);
    expect(merged.fetchedPurls).toBe(2);
    expect(merged.advisories).toBe(3);
    expect(merged.failedPurls).toEqual(["pkg:generic/bad@1"]);
    const parsed = JSON.parse(merged.document) as { vulns: { id: string }[] };
    expect(parsed.vulns.map((vuln) => vuln.id)).toEqual(["GHSA-1111", "GHSA-2222", "CVE-2026-1"]);
  });

  it("treats an unparseable body as a failed purl and an empty vulns list as zero advisories", () => {
    const merged = mergeOsvResponses([
      { purl: "pkg:generic/garbage@1", ok: true, body: "<html>" },
      ok("pkg:generic/clean@1", []),
    ]);
    expect(merged.fetchedPurls).toBe(1);
    expect(merged.advisories).toBe(0);
    expect(merged.failedPurls).toEqual(["pkg:generic/garbage@1"]);
    expect(JSON.parse(merged.document)).toEqual({ vulns: [] });
  });
});
