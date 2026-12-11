import { describe, expect, it } from "vitest";
import { makeAsset, makeControl, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import {
  addVulnerability,
  assertContinuousAssuranceTransition,
  ensureProjectContinuousAssurance,
  verifyContinuousAssuranceHistory,
  verifySealedAssuranceRecord,
  addBomComponent,
  recordVexStatement,
  updateVulnerability,
} from "./continuous-assurance";
import {
  applyAttackKnowledge,
  createAssuranceMonitor,
  createEcosystemIntegration,
  importAdvisoryDocument,
  importBomDocument,
  latestAttackKnowledgeRevisions,
  previewAssuranceImport,
  publishAttackKnowledge,
  recordIntegrationSync,
  runAssuranceMonitor,
  setAssuranceFindingStatus,
  monitorRunDisplaySummary,
} from "./continuous-operations";
import {
  GovernanceAuthorizationError,
  addGovernanceMember,
  canonicalJson,
  ensureProjectGovernance,
  sha256,
} from "./governance";
import type { ContinuousAssuranceAuditEntry, ContinuousAssuranceState, Project } from "./types";

const T0 = "2026-08-25T10:00:00.000Z";
const T1 = "2026-08-25T10:01:00.000Z";
const T2 = "2026-08-25T10:02:00.000Z";
const T3 = "2026-08-25T10:03:00.000Z";

function governedProject(): Project {
  const threat = makeThreat({ id: "threat-1", title: "Spoof update server" });
  const base = makeProject({
    id: "project-1",
    items: [makeItem({ id: "item-1", assets: [makeAsset({ id: "asset-1", threatScenarios: [threat] })] })],
  });
  let project = ensureProjectGovernance(base, T0, "gaudit-genesis");
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = addGovernanceMember(project, { name: "Olivia Observer", role: "observer" }, "owner", T0, "observer", "gaudit-observer");
  return ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
}

function cycloneDx(version = "3.2.1"): string {
  return JSON.stringify({
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    components: [{
      "bom-ref": "openssl",
      type: "library",
      name: "OpenSSL",
      version,
      supplier: { name: "OpenSSL Project" },
      purl: "pkg:generic/openssl",
      licenses: [{ license: { id: "Apache-2.0" } }],
    }],
  });
}

function withBom(project = governedProject()): Project {
  return importBomDocument(project, {
    format: "cycloneDx",
    sourceName: "Gateway CI",
    document: cycloneDx(),
  }, "owner", T1, "import-bom", "caudit-bom");
}

describe("Phase 6 assurance schema", () => {
  it("upgrades a valid Phase 5 chain with one sealed migration event", () => {
    const project = governedProject();
    const genesisState = {
      schemaVersion: 1,
      components: [],
      vulnerabilities: [],
      vexStatements: [],
      testEvidence: [],
      changeImpacts: [],
      auditLog: [],
    };
    const stateHash = sha256(canonicalJson({
      schemaVersion: 1,
      components: [],
      vulnerabilities: [],
      vexStatements: [],
      testEvidence: [],
      changeImpacts: [],
    }));
    const unsigned: Omit<ContinuousAssuranceAuditEntry, "hash"> = {
      id: "legacy-genesis",
      sequence: 1,
      occurredAt: T0,
      action: "continuousAssurance.initialized",
      entityType: "continuousAssurance",
      entityId: project.id,
      summary: "Continuous-assurance controls initialized",
      stateHash,
      previousHash: "0".repeat(64),
    };
    genesisState.auditLog.push({ ...unsigned, hash: sha256(canonicalJson(unsigned)) } as never);
    const legacy = { ...project, continuousAssurance: genesisState as unknown as ContinuousAssuranceState };

    const upgraded = ensureProjectContinuousAssurance(legacy, T1, "upgrade-event");
    expect(upgraded.continuousAssurance).toMatchObject({ schemaVersion: 2, knowledgeRevisions: [], monitors: [], integrations: [] });
    expect(upgraded.continuousAssurance?.auditLog[upgraded.continuousAssurance.auditLog.length - 1]?.action).toBe("continuousAssurance.upgraded");
    expect(verifyContinuousAssuranceHistory(upgraded.continuousAssurance!)).toEqual({ valid: true });
  });
});

describe("BOM and advisory imports", () => {
  it("previews, imports, and updates CycloneDX components with immutable receipts", () => {
    const preview = previewAssuranceImport(cycloneDx(), "cycloneDx");
    expect(preview).toMatchObject({ records: 1, validRecords: 1 });

    let project = withBom();
    expect(project.continuousAssurance?.components[0]).toMatchObject({ name: "OpenSSL", version: "3.2.1", source: "cycloneDx" });
    expect(verifySealedAssuranceRecord(project.continuousAssurance!.importRecords[0])).toBe(true);
    project = importBomDocument(project, {
      format: "cycloneDx",
      sourceName: "Gateway CI",
      document: cycloneDx("3.2.2"),
    }, "owner", T2, "import-bom-2", "caudit-bom-2");
    expect(project.continuousAssurance?.components).toHaveLength(1);
    expect(project.continuousAssurance?.components[0].version).toBe("3.2.2");
    expect(project.continuousAssurance?.importRecords[1]).toMatchObject({ recordsAdded: 0, recordsUpdated: 1 });
    expect(verifyContinuousAssuranceHistory(project.continuousAssurance!).valid).toBe(true);
  });

  it("imports SPDX package identity and licenses", () => {
    const project = importBomDocument(governedProject(), {
      format: "spdx",
      sourceName: "Supplier SPDX",
      document: JSON.stringify({
        spdxVersion: "SPDX-2.3",
        packages: [{
          SPDXID: "SPDXRef-Package-zlib",
          name: "zlib",
          versionInfo: "1.3.1",
          supplier: "Organization: zlib project",
          licenseConcluded: "Zlib",
          externalRefs: [{ referenceType: "purl", referenceLocator: "pkg:generic/zlib@1.3.1" }],
        }],
      }),
    }, "owner", T1, "import-spdx", "caudit-spdx");
    expect(project.continuousAssurance?.components[0]).toMatchObject({
      bomRef: "SPDXRef-Package-zlib",
      supplier: "zlib project",
      licenses: ["Zlib"],
      source: "spdx",
    });
  });

  it("correlates an OSV CVE to the BOM by purl", () => {
    const project = importAdvisoryDocument(withBom(), {
      format: "osv",
      sourceName: "OSV.dev",
      document: JSON.stringify({
        id: "GHSA-example",
        aliases: ["CVE-2026-12345"],
        summary: "TLS parser memory corruption",
        database_specific: { severity: "HIGH", cvss_score: 8.1 },
        affected: [{ package: { name: "OpenSSL", purl: "pkg:generic/openssl" } }],
        references: [{ type: "ADVISORY", url: "https://example.test/CVE-2026-12345" }],
      }),
    }, "owner", T2, "import-osv", "caudit-osv");
    expect(project.continuousAssurance?.vulnerabilities[0]).toMatchObject({
      cveId: "CVE-2026-12345",
      severity: "high",
      cvssScore: 8.1,
      source: "OSV.dev",
    });
    expect(project.continuousAssurance?.importRecords[project.continuousAssurance.importRecords.length - 1]).toMatchObject({ recordsAdded: 1, warnings: [] });
  });

  it("preserves a known severity when a re-imported feed carries none", () => {
    let project = importAdvisoryDocument(withBom(), {
      format: "osv",
      sourceName: "OSV.dev",
      document: JSON.stringify({
        id: "GHSA-example",
        aliases: ["CVE-2026-12345"],
        summary: "TLS parser memory corruption",
        database_specific: { severity: "HIGH", cvss_score: 8.1 },
        affected: [{ package: { name: "OpenSSL", purl: "pkg:generic/openssl" } }],
      }),
    }, "owner", T2, "import-osv", "caudit-osv");
    // Re-import the same CVE from a feed carrying neither a severity band nor a
    // score (both parsers normalize that to "unknown"): the record is rewritten,
    // so the previously established band must survive the rewrite rather than
    // silently dropping the CVE out of the high/critical exposure views.
    project = importAdvisoryDocument(project, {
      format: "osv",
      sourceName: "OSV.dev (re-import)",
      document: JSON.stringify({
        id: "GHSA-example",
        aliases: ["CVE-2026-12345"],
        summary: "TLS parser memory corruption (revised)",
        affected: [{ package: { name: "OpenSSL", purl: "pkg:generic/openssl" } }],
      }),
    }, "owner", T3, "import-osv-2", "caudit-osv-2");
    expect(project.continuousAssurance?.vulnerabilities[0]).toMatchObject({
      cveId: "CVE-2026-12345",
      summary: "TLS parser memory corruption (revised)",
      severity: "high",
      cvssScore: 8.1,
    });
    // The rewrite must actually have gone through the update branch — otherwise
    // a skipped update would mask the severity regression.
    expect(project.continuousAssurance?.importRecords[project.continuousAssurance.importRecords.length - 1])
      .toMatchObject({ recordsAdded: 0, recordsUpdated: 1 });
  });

  it("correlates generic advisory JSON to the BOM by component name", () => {
    const project = importAdvisoryDocument(withBom(), {
      format: "genericAdvisory",
      sourceName: "Supplier PSIRT",
      document: JSON.stringify({
        vulnerabilities: [{
          cve: "CVE-2026-54321",
          description: "Certificate validation bypass",
          cvssScore: 9.2,
          components: ["OpenSSL"],
          referenceUrls: ["https://example.test/CVE-2026-54321"],
        }],
      }),
    }, "owner", T2, "import-generic", "caudit-generic");
    expect(project.continuousAssurance?.vulnerabilities[0]).toMatchObject({
      cveId: "CVE-2026-54321",
      severity: "critical",
      source: "Supplier PSIRT",
    });
  });

  it("enforces explicit import permission", () => {
    expect(() => importBomDocument(governedProject(), {
      format: "cycloneDx",
      sourceName: "Untrusted import",
      document: cycloneDx(),
    }, "observer", T1)).toThrow(GovernanceAuthorizationError);
  });
});

describe("reusable attack knowledge", () => {
  it("publishes immutable revisions and applies controls to a TARA threat", () => {
    let project = publishAttackKnowledge(governedProject(), {
      kind: "control",
      status: "active",
      title: "Signed update enforcement",
      description: "Reject unsigned and rolled-back update packages.",
      source: "capec",
      externalId: "CAPEC-184",
      tags: ["ota", "integrity"],
      attackSteps: ["Deliver a forged firmware package"],
      mitigations: ["Verify update signatures", "Enforce anti-rollback counters"],
      componentTypes: ["firmware"],
    }, "owner", T1, "knowledge-rev-1", "caudit-knowledge-1", "knowledge-1");
    project = publishAttackKnowledge(project, {
      knowledgeId: "knowledge-1",
      kind: "control",
      status: "active",
      title: "Signed update enforcement",
      description: "Reject unsigned, expired, and rolled-back update packages.",
      source: "capec",
      externalId: "CAPEC-184",
      attackSteps: ["Deliver a forged firmware package"],
      mitigations: ["Verify update signatures", "Enforce anti-rollback counters", "Validate signing certificate lifetime"],
      componentTypes: ["firmware"],
    }, "owner", T2, "knowledge-rev-2", "caudit-knowledge-2");
    expect(latestAttackKnowledgeRevisions(project.continuousAssurance!)[0].revision).toBe(2);

    // Pre-seed a registry control with the same (normalised) title as one of the knowledge
    // revision's mitigations, to prove the application reuses it instead of duplicating it.
    const existingControl = makeControl({ id: "ctl-verify", title: "verify update signatures" });
    project = { ...project, controls: [existingControl] };

    project = applyAttackKnowledge(project, "knowledge-rev-2", "threat-1", "owner", "Applied during update review", T3, "application-1", "caudit-apply");
    const threat = project.items[0].assets[0].threatScenarios[0];
    expect(threat.attackMethod).toBe("Deliver a forged firmware package");
    expect(project.controls!.map((c) => c.title)).toEqual([
      "verify update signatures", "Enforce anti-rollback counters", "Validate signing certificate lifetime",
    ]);
    expect(threat.controlLinks!.map((l) => l.controlId)).toEqual([
      "ctl-verify", project.controls![1].id, project.controls![2].id,
    ]);
    expect(project.continuousAssurance?.knowledgeApplications[0]).toMatchObject({
      threatId: "threat-1",
      revisionId: "knowledge-rev-2",
      appliedAttackSteps: ["Deliver a forged firmware package"],
    });
    expect(verifySealedAssuranceRecord(project.continuousAssurance!.knowledgeApplications[0])).toBe(true);
  });

  it("detects an attempted knowledge-revision rewrite", () => {
    const project = publishAttackKnowledge(governedProject(), {
      kind: "attackStep",
      status: "active",
      title: "Diagnostic replay",
      description: "Replay an authenticated diagnostic command.",
      source: "manual",
      attackSteps: ["Capture and replay a session"],
    }, "owner", T1, "knowledge-rev-1", "caudit-knowledge-1", "knowledge-1");
    const tampered = structuredClone(project);
    tampered.continuousAssurance!.knowledgeRevisions[0].description = "Quietly rewritten";
    expect(() => assertContinuousAssuranceTransition(project, tampered)).toThrow(/history|knowledge|receipt/i);
  });

  it("prevents application after the latest revision deprecates an entry", () => {
    let project = publishAttackKnowledge(governedProject(), {
      kind: "attackStep",
      status: "active",
      title: "Diagnostic replay",
      description: "Replay an authenticated diagnostic command.",
      source: "manual",
      attackSteps: ["Capture and replay a session"],
    }, "owner", T1, "knowledge-rev-1", "caudit-knowledge-1", "knowledge-1");
    project = publishAttackKnowledge(project, {
      knowledgeId: "knowledge-1",
      kind: "attackStep",
      status: "deprecated",
      title: "Diagnostic replay",
      description: "Superseded by the authenticated-session pattern.",
      source: "manual",
      attackSteps: ["Capture and replay a session"],
    }, "owner", T2, "knowledge-rev-2", "caudit-knowledge-2");
    expect(() => applyAttackKnowledge(project, "knowledge-rev-1", "threat-1", "owner")).toThrow(/latest active/i);
  });
});

describe("continuous monitors and ecosystem receipts", () => {
  it("runs vulnerability exposure monitoring and routes findings to resolution", () => {
    let project = withBom();
    const componentId = project.continuousAssurance!.components[0].id;
    project = addVulnerability(project, {
      cveId: "CVE-2026-12345",
      summary: "TLS parser memory corruption",
      severity: "critical",
      componentIds: [componentId],
    }, "owner", T2, "vulnerability-1", "caudit-vulnerability");
    project = createAssuranceMonitor(project, {
      name: "Critical CVE exposure",
      kind: "vulnerabilityExposure",
      cadence: "daily",
    }, "owner", T2, "monitor-1", "caudit-monitor");
    project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-1", "caudit-run", ["finding-1"]);
    expect(project.continuousAssurance?.monitorRuns[0]).toMatchObject({ status: "attention", findingIds: ["finding-1"] });
    expect(project.continuousAssurance?.monitorFindings[0]).toMatchObject({ severity: "critical", status: "open" });
    project = setAssuranceFindingStatus(project, "finding-1", "resolved", "owner", "Patched version scheduled and VEX updated", T3, "caudit-resolve");
    expect(project.continuousAssurance?.monitorFindings[0]).toMatchObject({ status: "resolved", ownerId: "owner" });
    expect(verifyContinuousAssuranceHistory(project.continuousAssurance!).valid).toBe(true);
  });

  it("deduplicates active findings and resolves them when the condition clears", () => {
    let project = withBom();
    const componentId = project.continuousAssurance!.components[0].id;
    project = addVulnerability(project, {
      cveId: "CVE-2026-12345",
      summary: "TLS parser memory corruption",
      severity: "critical",
      componentIds: [componentId],
    }, "owner", T2, "vulnerability-1", "caudit-vulnerability");
    project = createAssuranceMonitor(project, {
      name: "Critical CVE exposure",
      kind: "vulnerabilityExposure",
      cadence: "daily",
    }, "owner", T2, "monitor-1", "caudit-monitor");
    project = runAssuranceMonitor(project, "monitor-1", "owner", T2, "run-1", "caudit-run-1", ["finding-1"]);
    project = runAssuranceMonitor(project, "monitor-1", "owner", T2, "run-2", "caudit-run-2", ["finding-duplicate"]);
    expect(project.continuousAssurance?.monitorFindings).toHaveLength(1);
    expect(project.continuousAssurance?.monitorRuns[1].findingIds).toEqual(["finding-1"]);

    project = recordVexStatement(project, {
      vulnerabilityId: "vulnerability-1",
      componentId,
      status: "fixed",
      impactStatement: "Patched in the current component build.",
    }, "owner", T3, "vex-fixed", "caudit-vex-fixed");
    project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-3", "caudit-run-3");
    expect(project.continuousAssurance?.monitorRuns[2]).toMatchObject({ status: "healthy", findingIds: [] });
    expect(project.continuousAssurance?.monitorFindings[0]).toMatchObject({
      status: "resolved",
      decisionNote: "Automatically resolved when the monitor condition cleared.",
    });
  });

  describe("engineer resolutions across runs", () => {
    const resolvedExposure = () => {
      let project = withBom();
      const componentId = project.continuousAssurance!.components[0].id;
      project = addVulnerability(project, {
        cveId: "CVE-2026-12345",
        summary: "TLS parser memory corruption",
        severity: "high",
        componentIds: [componentId],
      }, "owner", T2, "vulnerability-1", "caudit-vulnerability");
      project = createAssuranceMonitor(project, { name: "CVE exposure", kind: "vulnerabilityExposure", cadence: "daily" }, "owner", T2, "monitor-1", "caudit-monitor");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T2, "run-1", "caudit-run-1", ["finding-1"]);
      project = setAssuranceFindingStatus(project, "finding-1", "resolved", "owner", "Accepted: unreachable parser path", T3, "caudit-resolve");
      return { project, componentId };
    };

    it("does not raise a resolved condition again while it persists unchanged", () => {
      let { project } = resolvedExposure();
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-2", "caudit-run-2", ["finding-repeat"]);
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-3", "caudit-run-3", ["finding-repeat-2"]);
      const state = project.continuousAssurance!;
      expect(state.monitorFindings.map((finding) => [finding.id, finding.status])).toEqual([["finding-1", "resolved"]]);
      expect(state.monitorRuns[2]).toMatchObject({ status: "healthy", findingIds: ["finding-1"] });
      expect(state.monitorRuns[2].summary).toBe("No new findings. 1 condition is still present and stays resolved by an engineer decision.");
      expect(verifyContinuousAssuranceHistory(state).valid).toBe(true);
    });

    it("raises the condition again when it cleared and then returned", () => {
      const fixture = resolvedExposure();
      const { componentId } = fixture;
      let { project } = fixture;
      project = recordVexStatement(project, { vulnerabilityId: "vulnerability-1", componentId, status: "fixed", impactStatement: "Patched." }, "owner", T3, "vex-fixed", "caudit-vex-fixed");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-2", "caudit-run-2");
      project = recordVexStatement(project, { vulnerabilityId: "vulnerability-1", componentId, status: "affected", impactStatement: "Regression in rebuild.", actionStatement: "Rebuild with the patched parser." }, "owner", T3, "vex-affected", "caudit-vex-affected");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-3", "caudit-run-3", ["finding-returned"]);
      const state = project.continuousAssurance!;
      expect(state.monitorFindings.find((finding) => finding.id === "finding-returned")).toMatchObject({ status: "open" });
      expect(state.monitorRuns[2]).toMatchObject({ status: "attention", findingIds: ["finding-returned"] });
    });

    // The resolution covered the components exposed at the time; a change in either
    // direction (another component exposed, or one closed by VEX) asks for a new decision.
    const withSecondComponent = () => {
      const fixture = resolvedExposure();
      const project = addBomComponent(fixture.project, { name: "zlib", version: "1.3", type: "library" }, "owner", T3, "component-zlib", "caudit-zlib");
      return { project, componentId: fixture.componentId };
    };

    it("raises the condition again when another component becomes exposed", () => {
      const scoped = withSecondComponent();
      const { componentId } = scoped;
      let { project } = scoped;
      project = updateVulnerability(project, "vulnerability-1", { componentIds: [componentId, "component-zlib"] }, "owner", T3, "caudit-link-zlib");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-2", "caudit-run-2", ["finding-wider"]);
      const finding = project.continuousAssurance!.monitorFindings.find((candidate) => candidate.id === "finding-wider");
      expect(finding).toMatchObject({ status: "open", conditionKey: `components:${[componentId, "component-zlib"].sort().join(",")}` });
      expect(finding?.detail).toMatch(/Exposed: .*zlib 1\.3/);
      // The new decision then carries like any other while the wider scope persists.
      project = setAssuranceFindingStatus(project, "finding-wider", "resolved", "owner", "Accepted for both", T3, "caudit-resolve-wider");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-3", "caudit-run-3", ["finding-none"]);
      expect(project.continuousAssurance!.monitorFindings.some((candidate) => candidate.id === "finding-none")).toBe(false);
      expect(project.continuousAssurance!.monitorRuns[2]).toMatchObject({ status: "healthy", findingIds: ["finding-wider"] });
    });

    it("raises the condition again when one exposed component is closed by VEX", () => {
      const scoped = withSecondComponent();
      const { componentId } = scoped;
      let { project } = scoped;
      project = updateVulnerability(project, "vulnerability-1", { componentIds: [componentId, "component-zlib"] }, "owner", T3, "caudit-link-zlib");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-2", "caudit-run-2", ["finding-both"]);
      project = setAssuranceFindingStatus(project, "finding-both", "resolved", "owner", "Accepted for both", T3, "caudit-resolve-both");
      project = recordVexStatement(project, { vulnerabilityId: "vulnerability-1", componentId: "component-zlib", status: "fixed", impactStatement: "Patched." }, "owner", T3, "vex-zlib", "caudit-vex-zlib");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-3", "caudit-run-3", ["finding-narrower"]);
      expect(project.continuousAssurance!.monitorFindings.find((candidate) => candidate.id === "finding-narrower")).toMatchObject({
        status: "open", conditionKey: `components:${componentId}`,
      });
    });

    it("raises the condition again when its severity escalates", () => {
      let { project } = resolvedExposure();
      project = updateVulnerability(project, "vulnerability-1", { severity: "critical" }, "owner", T3, "caudit-escalate");
      project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-2", "caudit-run-2", ["finding-critical"]);
      expect(project.continuousAssurance!.monitorFindings.find((finding) => finding.id === "finding-critical")).toMatchObject({ status: "open", severity: "critical" });
    });
  });

  it("records credential-free connector configuration and immutable sync health", () => {
    let project = createEcosystemIntegration(governedProject(), {
      name: "OSV advisory feed",
      kind: "osv",
      direction: "inbound",
      endpoint: "https://api.osv.dev/v1/querybatch",
    }, "owner", T1, "integration-1", "caudit-integration");
    project = recordIntegrationSync(project, "integration-1", {
      status: "success",
      summary: "Advisory cursor advanced",
      recordsRead: 18,
      recordsWritten: 2,
      externalReference: "cursor:2026-08-25",
    }, "owner", T2, "sync-1", "caudit-sync");
    project = createAssuranceMonitor(project, {
      name: "OSV feed health",
      kind: "integrationHealth",
      cadence: "daily",
      integrationId: "integration-1",
    }, "owner", T2, "monitor-1", "caudit-monitor");
    project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-1", "caudit-run");
    expect(project.continuousAssurance?.monitorRuns[0].status).toBe("healthy");
    expect(project.continuousAssurance?.monitorFindings).toEqual([]);
    expect(verifySealedAssuranceRecord(project.continuousAssurance!.integrationSyncs[0])).toBe(true);
  });

  it("runs evidence-freshness and baseline-drift checks", () => {
    let project = withBom();
    project = createAssuranceMonitor(project, {
      name: "Evidence freshness",
      kind: "evidenceFreshness",
      cadence: "weekly",
      thresholdDays: 30,
    }, "owner", T2, "monitor-evidence", "caudit-monitor-evidence");
    project = runAssuranceMonitor(project, "monitor-evidence", "owner", T3, "run-evidence", "caudit-run-evidence", ["finding-evidence"]);
    const componentId = project.continuousAssurance!.components[0].id;
    expect(project.continuousAssurance?.monitorFindings[0]).toMatchObject({
      id: "finding-evidence",
      severity: "high",
      componentId,
    });

    project = createAssuranceMonitor(project, {
      name: "Release baseline drift",
      kind: "baselineDrift",
      cadence: "manual",
    }, "owner", T2, "monitor-baseline", "caudit-monitor-baseline");
    project = runAssuranceMonitor(project, "monitor-baseline", "owner", T3, "run-baseline", "caudit-run-baseline", ["finding-baseline"]);
    expect(project.continuousAssurance?.monitorFindings[1]).toMatchObject({
      id: "finding-baseline",
      fingerprint: "baseline:missing",
      severity: "medium",
    });
  });

  it("rejects credentials embedded in connector endpoints", () => {
    expect(() => createEcosystemIntegration(governedProject(), {
      name: "Unsafe Jira",
      kind: "jira",
      direction: "outbound",
      endpoint: "https://user:secret@example.test/api",
    }, "owner", T1)).toThrow(/credentials/i);
  });
});

describe("OSV CVSS vector severities", () => {
  const importOsv = (entry: Record<string, unknown>) => importAdvisoryDocument(withBom(), {
    format: "osv",
    sourceName: "OSV.dev",
    document: JSON.stringify({
      id: "GHSA-example",
      aliases: ["CVE-2026-12345"],
      summary: "TLS parser memory corruption",
      affected: [{ package: { name: "OpenSSL", purl: "pkg:generic/openssl" } }],
      ...entry,
    }),
  }, "owner", T2, "import-osv", "caudit-osv").continuousAssurance!.vulnerabilities[0];

  it("derives the base score from a CVSS v3.1 vector string and bands it critical", () => {
    // Reference values verified against the FIRST CVSS v3.1 specification equations
    // (ISC_Base 0.914816, Impact 5.873, Exploitability 3.887, Roundup(9.760) = 9.8).
    const vulnerability = importOsv({ severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" }] });
    expect(vulnerability.cvssScore).toBe(9.8);
    expect(vulnerability.severity).toBe("critical");
  });

  it("derives a medium score from a CVSS v3.0 vector", () => {
    // CVSS:3.0/AV:L/AC:H/PR:N/UI:R/S:U/C:H/I:N/A:N → Roundup(3.5952 + 1.0483) = 4.7 → medium.
    const vulnerability = importOsv({ severity: [{ type: "CVSS_V3", score: "CVSS:3.0/AV:L/AC:H/PR:N/UI:R/S:U/C:H/I:N/A:N" }] });
    expect(vulnerability.cvssScore).toBe(4.7);
    expect(vulnerability.severity).toBe("medium");
  });

  it("maps the GitHub/OSV 'moderate' database severity onto the medium band", () => {
    const vulnerability = importOsv({ database_specific: { severity: "moderate" } });
    expect(vulnerability.severity).toBe("medium");
  });

  it("yields no score and no throw for a malformed vector", () => {
    const vulnerability = importOsv({ severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:??/PR:N" }] });
    expect(vulnerability.cvssScore).toBeUndefined();
    expect(vulnerability.severity).toBe("unknown");
  });

  it("raises a monitor finding for a vector-only critical OSV advisory", () => {
    // End-to-end for the original defect: an advisory whose only severity signal is the
    // vector string used to import as "unknown" and be silently skipped by the monitor.
    let project = importAdvisoryDocument(withBom(), {
      format: "osv",
      sourceName: "OSV.dev",
      document: JSON.stringify({
        id: "GHSA-example",
        aliases: ["CVE-2026-12345"],
        summary: "TLS parser memory corruption",
        severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" }],
        affected: [{ package: { name: "OpenSSL", purl: "pkg:generic/openssl" } }],
      }),
    }, "owner", T2, "import-osv", "caudit-osv");
    expect(project.continuousAssurance?.vulnerabilities[0].severity).toBe("critical");
    project = createAssuranceMonitor(project, {
      name: "Critical CVE exposure",
      kind: "vulnerabilityExposure",
      cadence: "daily",
    }, "owner", T2, "monitor-1", "caudit-monitor");
    project = runAssuranceMonitor(project, "monitor-1", "owner", T3, "run-1", "caudit-run", ["finding-1"]);
    expect(project.continuousAssurance?.monitorRuns[0]).toMatchObject({ status: "attention", findingIds: ["finding-1"] });
    expect(project.continuousAssurance?.monitorFindings[0]).toMatchObject({ severity: "critical", status: "open" });
  });
});

describe("monitorRunDisplaySummary", () => {
  const run = { status: "attention", summary: "stale", findingIds: ["a", "b"] };
  it("recounts unresolved findings with correct grammar", () => {
    expect(monitorRunDisplaySummary(run, [{ id: "a", status: "open" }, { id: "b", status: "resolved" }])).toBe("1 assurance finding requires attention.");
    expect(monitorRunDisplaySummary(run, [{ id: "a", status: "open" }, { id: "b", status: "acknowledged" }])).toBe("2 assurance findings require attention.");
    expect(monitorRunDisplaySummary(run, [{ id: "a", status: "resolved" }, { id: "b", status: "resolved" }])).toBe("All findings from the last run are resolved.");
  });
  it("leaves healthy run summaries alone", () => {
    expect(monitorRunDisplaySummary({ status: "healthy", summary: "ok", findingIds: [] }, [])).toBe("ok");
  });
});
