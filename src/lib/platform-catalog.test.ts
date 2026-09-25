import { describe, expect, it } from "vitest";
import { BOM_PRESET_UNPINNED_VERSION, PLATFORM_PACKS, applyArchitectureTemplate, linkAssetIntoArchitecture, platformBomRef, seedPlatformBom } from "./platform-catalog";
import { ASSET_TEMPLATES, draftAssetFromTemplate, templateFor } from "./catalog";
import { ensureProjectContinuousAssurance } from "./continuous-assurance";
import { validateArchitecture } from "./dfd";
import { evidenceFingerprint } from "./evidence";
import { newProject } from "./engine";
import { GovernanceAuthorizationError, addGovernanceMember, ensureProjectGovernance } from "./governance";
import type { AttackPathTemplate } from "./catalog";
import type { Project } from "./types";
import type { FeasibilityMetrics } from "./types";

/**
 * platform-catalog.ts ships vendor content (Horizon Robotics, D-Robotics) that reaches signed-off
 * ratings through `draftAssetFromTemplate`, so its feasibility numbers get the same pinning and
 * shape invariants as the built-in catalog (catalog.test.ts) — plus the placement guard that keeps
 * vendor templates out of the automatic matcher.
 */

interface RatedPath extends AttackPathTemplate {
  asset: string;
  vendor: string;
}

const pathsOf = (packs: typeof PLATFORM_PACKS): RatedPath[] =>
  packs.flatMap((pack) =>
    pack.templates.flatMap((asset) =>
      asset.threats.flatMap((threat) =>
        threat.attackPaths.map((path) => ({ ...path, asset: asset.name, vendor: pack.vendor })))));

const allPaths = () => pathsOf(PLATFORM_PACKS);

/** Exactly the data the pin is about: which attack, over which vector, at which five numbers. */
const ratings = (paths: RatedPath[]) =>
  paths.map((path) => ({
    asset: path.asset,
    title: path.title,
    vector: path.vector,
    feasibility: path.feasibility,
  }));

const METRICS: (keyof FeasibilityMetrics)[] = [
  "elapsedTime", "specialistExpertise", "knowledge", "windowOfOpportunity", "equipment",
];

function ratingFor(title: string): FeasibilityMetrics {
  const hit = allPaths().find((path) => path.title === title);
  if (!hit) throw new Error(`no attack path titled "${title}" -- the pin below has to be re-aimed`);
  return hit.feasibility;
}

const meanOf = (vector: string, metric: keyof FeasibilityMetrics) => {
  const paths = allPaths().filter((path) => path.vector === vector);
  expect(paths.length).toBeGreaterThan(0);
  return paths.reduce((sum, path) => sum + path.feasibility[metric], 0) / paths.length;
};

const platformNames = () => PLATFORM_PACKS.flatMap((pack) => pack.templates.map((t) => t.name));

describe("the platform packs", () => {
  it("covers two vendors and four templates with rated paths", () => {
    expect(PLATFORM_PACKS.map((pack) => pack.vendor)).toEqual(["Horizon Robotics", "D-Robotics"]);
    expect(platformNames()).toHaveLength(4);
    // 23 paths x 5 metrics = the 115 numbers the fingerprint below covers.
    expect(allPaths()).toHaveLength(23);
  });

  it("keeps platform names out of the built-in catalog", () => {
    const builtIn = ASSET_TEMPLATES.map((t) => t.name);
    for (const name of platformNames()) {
      expect(builtIn, name).not.toContain(name);
    }
  });

  it("never resolves a platform template through templateFor", () => {
    // The placement rule: vendor content enters an analysis only through an explicit Library
    // action. templateFor is the automatic path (suggestions, offline fallback), so no platform
    // name+description may resolve to a platform template there.
    const names = platformNames();
    for (const pack of PLATFORM_PACKS) {
      for (const t of pack.templates) {
        const resolved = templateFor(t.name, t.description);
        expect(names, t.name).not.toContain(resolved.name);
      }
    }
  });

  it("rates every metric of every path in range", () => {
    for (const path of allPaths()) {
      for (const metric of METRICS) {
        expect(path.feasibility[metric], `${path.title} / ${metric}`).toBeGreaterThanOrEqual(1);
        expect(path.feasibility[metric], `${path.title} / ${metric}`).toBeLessThanOrEqual(5);
      }
    }
  });

  it("gives every path at least two distinct metric values", () => {
    expect(allPaths()).toHaveLength(23);
    const flat = allPaths()
      .filter((path) => new Set(METRICS.map((metric) => path.feasibility[metric])).size === 1)
      .map((path) => `${path.asset} / ${path.title}`);
    expect(flat).toEqual([]);
  });

  it("never rates a physical attack as needing no equipment at all", () => {
    expect(allPaths()).toHaveLength(23);
    const offenders = allPaths()
      .filter((path) => path.vector === "physical" && path.feasibility.equipment === 5)
      .map((path) => path.title);
    expect(offenders).toEqual([]);
  });

  it("needs less equipment to attack over the internet than in person", () => {
    const remote = meanOf("remote", "equipment");
    const physical = meanOf("physical", "equipment");
    expect(remote - physical).toBeGreaterThan(0.5);
  });
});

describe("the platform rating numbers are pinned", () => {
  // Same deliberate-act semantics as catalog.test.ts: a red result here means vendor data that
  // feeds signed-off risk ratings changed -- re-derive from the anchor table in catalog.ts's
  // header comment, record the reasoning, then re-pin.
  it("fingerprints every rated platform path", () => {
    expect(evidenceFingerprint(ratings(allPaths()))).toBe("fp1-96c7ed1836ebd52b");
  });

  it("pins the most feasible path in the pack", () => {
    // Default developer credentials on the lab network: minutes, documented in public vendor
    // material, always reachable, nothing to buy. Equipment 5 is available here because the
    // vector is the network, not a hand on the board.
    expect(ratingFor("SSH login with default or weak credentials")).toEqual({
      elapsedTime: 5, specialistExpertise: 4, knowledge: 5, windowOfOpportunity: 4, equipment: 5,
    });
  });

  it("pins the least feasible path in the pack", () => {
    // Taking the signing service's private material out of a vendor-side pipeline: months,
    // a hard target, proprietary pipeline internals -- but the kit is a laptop and standard
    // tooling, which is what the anchor says equipment 5 means. Mirrors the built-in catalog's
    // CI/CD signing-key entry.
    expect(ratingFor("Exfiltrated key from the signing service")).toEqual({
      elapsedTime: 1, specialistExpertise: 2, knowledge: 2, windowOfOpportunity: 2, equipment: 5,
    });
  });
});

describe("platform template instantiation", () => {
  it("stages draftAssetFromTemplate output as pendingControlTitles, with no links yet", () => {
    for (const pack of PLATFORM_PACKS) {
      for (const t of pack.templates) {
        const asset = draftAssetFromTemplate(t);
        expect(asset.name).toBe(t.name);
        expect(asset.threatScenarios.length).toBe(t.threats.length);
        asset.threatScenarios.forEach((threat, i) => {
          expect(threat.pendingControlTitles).toEqual(t.threats[i].mitigations);
          expect(threat.controlLinks).toEqual([]);
        });
      }
    }
  });
});

describe("the platform architecture starters", () => {
  const starters = () => PLATFORM_PACKS.flatMap((pack) => pack.architectures);

  it("ships one starter per vendor with a pinned shape", () => {
    expect(PLATFORM_PACKS.map((pack) => pack.architectures.length)).toEqual([1, 1]);
    const [j6, rdk] = starters();
    expect(j6.id).toBe("arch-journey-adas-domain-controller");
    expect(j6.elements).toHaveLength(10);
    expect(j6.flows).toHaveLength(9);
    expect(rdk.id).toBe("arch-rdk-robot-platform");
    expect(rdk.elements).toHaveLength(8);
    expect(rdk.flows).toHaveLength(9);
  });

  it("applies to an Architecture with resolvable endpoints and no validation errors", () => {
    for (const starter of starters()) {
      const architecture = applyArchitectureTemplate(starter);
      const ids = new Set(architecture.elements.map((element) => element.id));
      for (const flow of architecture.flows) {
        expect(ids.has(flow.sourceId), `${starter.id} / ${flow.name} source`).toBe(true);
        expect(ids.has(flow.targetId), `${starter.id} / ${flow.name} target`).toBe(true);
      }
      expect(architecture.diagramName).toBe(starter.name);
      expect(architecture.template).toEqual({ id: starter.id, name: starter.name, version: starter.version });
      // The starters must open clean in the canvas: warnings for unauthenticated boundary
      // crossings are the honest point of the exercise, structural errors are not.
      const errors = validateArchitecture(architecture).filter((message) => message.severity === "error");
      expect(errors, starter.id).toEqual([]);
    }
  });

  it("mints fresh ids on every apply", () => {
    for (const starter of starters()) {
      const a = applyArchitectureTemplate(starter);
      const b = applyArchitectureTemplate(starter);
      const bIds = new Set([...b.elements.map((element) => element.id), ...b.flows.map((flow) => flow.id)]);
      const shared = [...a.elements, ...a.flows].map(({ id }) => id).filter((id) => bIds.has(id));
      expect(shared, starter.id).toEqual([]);
    }
  });

  it("ships no pre-asserted element controls, and authenticates only authenticating protocols", () => {
    // Modeled controls are the analyst's claims about a real product: a starter leaves them
    // unset. Authentication is only marked where the protocol authenticates by construction.
    for (const starter of starters()) {
      const architecture = applyArchitectureTemplate(starter);
      for (const element of architecture.elements) {
        expect(element.security, `${starter.id} / ${element.name}`).toBeUndefined();
      }
      for (const flow of starter.flows) {
        if (!flow.authenticated) continue;
        const authenticating = ["mTLS", "HTTPS", "WebRTC"].some((token) => flow.protocol.includes(token));
        expect(authenticating, `${starter.id} / ${flow.name} (${flow.protocol})`).toBe(true);
      }
    }
  });

  it("leaves boundary geometry and element positions to canvas synthesis", () => {
    for (const starter of starters()) {
      const architecture = applyArchitectureTemplate(starter);
      expect(architecture.boundaries, starter.id).toBeUndefined();
      for (const element of architecture.elements) {
        expect(element.position, `${starter.id} / ${element.name}`).toBeUndefined();
      }
    }
  });
});

describe("the platform BOM presets", () => {
  const T0 = "2026-09-25T10:00:00.000Z";

  function governedProject(): Project {
    let project = ensureProjectGovernance(newProject({ id: "project-1", name: "Platform analysis" }), T0, "gaudit-genesis");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
    project = addGovernanceMember(project, { name: "Olivia Observer", role: "observer" }, "owner", T0, "observer", "gaudit-observer");
    return ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
  }

  const horizon = PLATFORM_PACKS.find((pack) => pack.id === "horizon-robotics")!;

  it("ships identity only: both packs carry presets, no entry implies a version or coordinates", () => {
    for (const pack of PLATFORM_PACKS) {
      expect(pack.bomPreset.length, pack.id).toBeGreaterThan(0);
      for (const entry of pack.bomPreset) {
        expect(Object.keys(entry).sort(), `${pack.id} / ${entry.name}`).toEqual(["name", "type"]);
      }
    }
  });

  it("seeds through the audited inventory path with unpinned versions and the vendor as supplier", () => {
    const project = governedProject();
    const { project: seeded, added, skipped } = seedPlatformBom(project, horizon, "owner", T0);
    expect(added).toBe(horizon.bomPreset.length);
    expect(skipped).toBe(0);
    const seededComponents = seeded.continuousAssurance!.components;
    expect(seededComponents.map((component) => component.bomRef).sort())
      .toEqual(horizon.bomPreset.map((entry) => platformBomRef(horizon.id, entry.name)).sort());
    for (const component of seededComponents) {
      expect(component.version, component.name).toBe(BOM_PRESET_UNPINNED_VERSION);
      expect(component.supplier, component.name).toBe("Horizon Robotics");
      expect(component.source, component.name).toBe("platformPack");
      expect(component.purl, component.name).toBeUndefined();
      expect(component.cpe, component.name).toBeUndefined();
    }
    const audit = seeded.continuousAssurance!.auditLog;
    expect(audit.filter((entry) => entry.action === "component.added")).toHaveLength(horizon.bomPreset.length);
  });

  it("is idempotent: re-seeding skips every entry and adds nothing", () => {
    const once = seedPlatformBom(governedProject(), horizon, "owner", T0).project;
    const twice = seedPlatformBom(once, horizon, "owner", T0);
    expect(twice.added).toBe(0);
    expect(twice.skipped).toBe(horizon.bomPreset.length);
    expect(twice.project.continuousAssurance!.components).toHaveLength(horizon.bomPreset.length);
  });

  it("refuses to seed without the inventory permission", () => {
    const project = governedProject();
    expect(() => seedPlatformBom(project, horizon, "observer", T0)).toThrow(GovernanceAuthorizationError);
    expect(project.continuousAssurance!.components).toHaveLength(0);
  });
});

describe("starter ↔ asset linking", () => {
  const j6 = PLATFORM_PACKS[0].architectures[0];
  const rdk = PLATFORM_PACKS[1].architectures[0];

  it("names only real pack asset templates", () => {
    // A rename on either side must fail here, not silently unlink in a user's analysis.
    for (const pack of PLATFORM_PACKS) {
      const names = pack.templates.map((template) => template.name);
      for (const starter of pack.architectures) {
        for (const element of starter.elements) {
          if (!element.assetTemplate) continue;
          expect(names, `${starter.id} / ${element.name}`).toContain(element.assetTemplate);
        }
      }
    }
  });

  it("links on apply only through the resolver, and only mapped elements", () => {
    const withResolver = applyArchitectureTemplate(j6, (name) =>
      name === "Horizon Journey ADAS platform" ? "ast-j6" : undefined);
    const compute = withResolver.elements.find((element) => element.name === "ADAS compute platform (Journey-class)")!;
    expect(compute.assetId).toBe("ast-j6");
    expect(withResolver.elements.filter((element) => element.assetId)).toHaveLength(1);
    const withoutResolver = applyArchitectureTemplate(j6);
    expect(withoutResolver.elements.every((element) => element.assetId === undefined)).toBe(true);
  });

  it("links assets added after the starter, at most once per element", () => {
    const architecture = applyArchitectureTemplate(rdk);
    const first = linkAssetIntoArchitecture(architecture, "D-Robotics RDK developer kit", "ast-rdk");
    expect(first.linked).toBe(1);
    expect(first.architecture.elements.find((element) => element.name === "RDK compute board")!.assetId).toBe("ast-rdk");
    const second = linkAssetIntoArchitecture(first.architecture, "D-Robotics RDK developer kit", "ast-rdk-2");
    expect(second.linked).toBe(0); // an element keeps its existing link
    const other = linkAssetIntoArchitecture(architecture, "RDK-based mobile robot", "ast-robot");
    expect(other.linked).toBe(0); // no element of this starter maps that asset
  });

  it("scopes reverse linking to the diagram's own starter when provenance is present", () => {
    const j6Architecture = applyArchitectureTemplate(j6);
    expect(linkAssetIntoArchitecture(j6Architecture, "D-Robotics RDK developer kit", "ast-rdk").linked).toBe(0);
    expect(linkAssetIntoArchitecture(j6Architecture, "Horizon Journey ADAS platform", "ast-j6").linked).toBe(1);
  });
});
