// oxTARA — structured ALM / requirements exports (zero external dependencies).
//
// Provides two industry-standard engineering handoff formats directly from the live model:
//   1. ReqIF 1.2 XML (`generateReqIfExport`) — for Polarion, IBM DOORS, Codebeamer, etc.,
//      exporting cybersecurity goals, security controls, priority threat scenarios, and safety
//      goals as typed SPEC-OBJECTS with SPEC-RELATIONS traceability links.
//   2. Jira-compatible CSV (`generateJiraCsvExport`) — for issue-tracker bulk import of
//      open/unverified controls and priority threat treatments, with formula-injection protection.
import { controlsOf, CONTROL_STATUS_LABELS } from "./controls";
import { attackPathRisk, isRiskAcceptable, RISK_NAMES, STRIDE_LABELS, threatRisk } from "./engine";
import { feasibilityMethodOf } from "./feasibility-method";
import { recordRef } from "./record-refs";
import { riskModelOf } from "./risk-model";
import { TREATMENT_LABELS } from "./treatment";
import { xmlEscape } from "./xml";
import type { FeasibilityMethod, Project, RiskValue } from "./types";

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_TRIGGER.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const JIRA_PRIORITY: Record<RiskValue, string> = {
  5: "Highest",
  4: "High",
  3: "Medium",
  2: "Low",
  1: "Lowest",
};

function sanitizeReqIfId(prefix: string, rawId: string): string {
  const cleaned = rawId.replace(/[^A-Za-z0-9_.-]/g, "_");
  return `_${prefix}_${cleaned}`;
}

/**
 * Generates an OMG ReqIF 1.2 XML document containing:
 * - Cybersecurity goals (`CSG`)
 * - Registered cybersecurity controls (`CTL`)
 * - Threat scenarios (`TS`) with risk ratings & STRIDE class
 * - Functional safety goals (`SG`)
 * - Traceability `SPEC-RELATIONS` linking goals -> threats and threats -> controls.
 */
export function generateReqIfExport(
  project: Project,
  method: FeasibilityMethod,
  createdAt = new Date().toISOString(),
): string {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const model = riskModelOf(project);
  const refOf = (id: string) => recordRef(project, id) ?? id;
  const ts = xmlEscape(createdAt);

  interface ReqObject {
    xmlId: string;
    ref: string;
    kind: string;
    title: string;
    description: string;
    status: string;
    rating: string;
  }
  interface ReqRelation {
    xmlId: string;
    sourceXmlId: string;
    targetXmlId: string;
    label: string;
  }

  const objects: ReqObject[] = [];
  const relations: ReqRelation[] = [];
  const objectByRawId = new Map<string, string>();
  const addObject = (rawId: string, prefix: string, obj: Omit<ReqObject, "xmlId">) => {
    const xmlId = sanitizeReqIfId(prefix, rawId);
    objectByRawId.set(rawId, xmlId);
    objects.push({ xmlId, ...obj });
    return xmlId;
  };

  // 1. Cybersecurity goals
  for (const goal of project.assurance?.goals ?? []) {
    addObject(goal.id, "CSG", {
      ref: goal.id,
      kind: "CybersecurityGoal",
      title: goal.statement || "Untitled cybersecurity goal",
      description: goal.owner ? `Owner: ${goal.owner}` : "",
      status: "defined",
      rating: goal.cal ? `CAL ${goal.cal}` : "Unassigned",
    });
  }

  // 2. Registered controls
  for (const control of project.controls ?? []) {
    addObject(control.id, "CTL", {
      ref: refOf(control.id),
      kind: "CybersecurityControl",
      title: control.title,
      description: [control.description ?? "", control.owner ? `Owner: ${control.owner}` : ""].filter(Boolean).join(" | "),
      status: CONTROL_STATUS_LABELS[control.status],
      rating: control.status,
    });
  }

  // 3. Threat scenarios
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        const risk = threatRisk(asset, threat, effectiveMethod, model);
        const threatXmlId = addObject(threat.id, "TS", {
          ref: refOf(threat.id),
          kind: "ThreatScenario",
          title: threat.title,
          description: `${item.name} / ${asset.name} (${STRIDE_LABELS[threat.stride]}): ${threat.description}`,
          status: threat.status ?? "notStarted",
          rating: risk === null ? "Needs assessment" : `${RISK_NAMES[risk]} (${risk})`,
        });
        for (const { control } of controlsOf(project, threat)) {
          const targetXmlId = objectByRawId.get(control.id);
          if (targetXmlId) {
            relations.push({
              xmlId: sanitizeReqIfId("REL", `${threat.id}_${control.id}`),
              sourceXmlId: threatXmlId,
              targetXmlId,
              label: "mitigated-by",
            });
          }
        }
      }
    }
  }

  // 4. Goal -> Threat relations
  for (const goal of project.assurance?.goals ?? []) {
    const goalXmlId = objectByRawId.get(goal.id);
    if (!goalXmlId) continue;
    for (const threatId of goal.threatScenarioIds ?? []) {
      const targetXmlId = objectByRawId.get(threatId);
      if (targetXmlId) {
        relations.push({
          xmlId: sanitizeReqIfId("REL", `${goal.id}_${threatId}`),
          sourceXmlId: goalXmlId,
          targetXmlId,
          label: "addresses-threat",
        });
      }
    }
  }

  // 5. Safety goals
  for (const item of project.items) {
    for (const sg of item.safetyGoals ?? []) {
      addObject(sg.id, "SG", {
        ref: sg.id,
        kind: "SafetyGoal",
        title: sg.title,
        description: [sg.description, sg.safeState ? `Safe state: ${sg.safeState}` : ""].filter(Boolean).join(" | "),
        status: sg.status ?? "draft",
        rating: sg.asil === "QM" ? "QM" : `ASIL ${sg.asil}`,
      });
    }
  }

  const specObjectsXml = objects
    .map((obj) => `      <SPEC-OBJECT IDENTIFIER="${xmlEscape(obj.xmlId)}" LAST-CHANGE="${ts}">
        <VALUES>
          <ATTRIBUTE-VALUE-STRING THE-VALUE="${xmlEscape(obj.ref)}"><DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>_attr_ref</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION></ATTRIBUTE-VALUE-STRING>
          <ATTRIBUTE-VALUE-STRING THE-VALUE="${xmlEscape(obj.kind)}"><DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>_attr_kind</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION></ATTRIBUTE-VALUE-STRING>
          <ATTRIBUTE-VALUE-STRING THE-VALUE="${xmlEscape(obj.title)}"><DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>_attr_title</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION></ATTRIBUTE-VALUE-STRING>
          <ATTRIBUTE-VALUE-STRING THE-VALUE="${xmlEscape(obj.description)}"><DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>_attr_desc</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION></ATTRIBUTE-VALUE-STRING>
          <ATTRIBUTE-VALUE-STRING THE-VALUE="${xmlEscape(obj.status)}"><DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>_attr_status</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION></ATTRIBUTE-VALUE-STRING>
          <ATTRIBUTE-VALUE-STRING THE-VALUE="${xmlEscape(obj.rating)}"><DEFINITION><ATTRIBUTE-DEFINITION-STRING-REF>_attr_rating</ATTRIBUTE-DEFINITION-STRING-REF></DEFINITION></ATTRIBUTE-VALUE-STRING>
        </VALUES>
        <TYPE><SPEC-OBJECT-TYPE-REF>_type_requirement</SPEC-OBJECT-TYPE-REF></TYPE>
      </SPEC-OBJECT>`)
    .join("\n");

  const specRelationsXml = relations
    .map((rel) => `      <SPEC-RELATION IDENTIFIER="${xmlEscape(rel.xmlId)}" LAST-CHANGE="${ts}" LONG-NAME="${xmlEscape(rel.label)}">
        <SOURCE><SPEC-OBJECT-REF>${xmlEscape(rel.sourceXmlId)}</SPEC-OBJECT-REF></SOURCE>
        <TARGET><SPEC-OBJECT-REF>${xmlEscape(rel.targetXmlId)}</SPEC-OBJECT-REF></TARGET>
        <TYPE><SPEC-RELATION-TYPE-REF>_type_trace</SPEC-RELATION-TYPE-REF></TYPE>
      </SPEC-RELATION>`)
    .join("\n");

  const hierarchyChildrenXml = objects
    .map((obj, idx) => `          <SPEC-HIERARCHY IDENTIFIER="_h_${idx + 1}" LAST-CHANGE="${ts}"><OBJECT><SPEC-OBJECT-REF>${xmlEscape(obj.xmlId)}</SPEC-OBJECT-REF></OBJECT></SPEC-HIERARCHY>`)
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<REQ-IF xmlns="http://www.omg.org/spec/ReqIF/20110401/reqif.xsd">
  <THE-HEADER>
    <REQ-IF-HEADER IDENTIFIER="${xmlEscape(sanitizeReqIfId("HDR", project.id))}">
      <CREATION-TIME>${ts}</CREATION-TIME>
      <REQ-IF-TOOL-ID>oxTARA</REQ-IF-TOOL-ID>
      <REQ-IF-VERSION>1.0</REQ-IF-VERSION>
      <SOURCE-TOOL-ID>oxTARA</SOURCE-TOOL-ID>
      <TITLE>${xmlEscape(`${project.name} — TARA Requirements & Traceability`)}</TITLE>
    </REQ-IF-HEADER>
  </THE-HEADER>
  <CORE-CONTENT>
    <REQ-IF-CONTENT>
      <DATATYPES>
        <DATATYPE-DEFINITION-STRING IDENTIFIER="_dt_string" LAST-CHANGE="${ts}" LONG-NAME="String" MAX-LENGTH="4096"/>
      </DATATYPES>
      <SPEC-TYPES>
        <SPEC-OBJECT-TYPE IDENTIFIER="_type_requirement" LAST-CHANGE="${ts}" LONG-NAME="oxTARA Record">
          <SPEC-ATTRIBUTES>
            <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="_attr_ref" LAST-CHANGE="${ts}" LONG-NAME="Ref"><TYPE><DATATYPE-DEFINITION-STRING-REF>_dt_string</DATATYPE-DEFINITION-STRING-REF></TYPE></ATTRIBUTE-DEFINITION-STRING>
            <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="_attr_kind" LAST-CHANGE="${ts}" LONG-NAME="Kind"><TYPE><DATATYPE-DEFINITION-STRING-REF>_dt_string</DATATYPE-DEFINITION-STRING-REF></TYPE></ATTRIBUTE-DEFINITION-STRING>
            <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="_attr_title" LAST-CHANGE="${ts}" LONG-NAME="Title"><TYPE><DATATYPE-DEFINITION-STRING-REF>_dt_string</DATATYPE-DEFINITION-STRING-REF></TYPE></ATTRIBUTE-DEFINITION-STRING>
            <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="_attr_desc" LAST-CHANGE="${ts}" LONG-NAME="Description"><TYPE><DATATYPE-DEFINITION-STRING-REF>_dt_string</DATATYPE-DEFINITION-STRING-REF></TYPE></ATTRIBUTE-DEFINITION-STRING>
            <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="_attr_status" LAST-CHANGE="${ts}" LONG-NAME="Status"><TYPE><DATATYPE-DEFINITION-STRING-REF>_dt_string</DATATYPE-DEFINITION-STRING-REF></TYPE></ATTRIBUTE-DEFINITION-STRING>
            <ATTRIBUTE-DEFINITION-STRING IDENTIFIER="_attr_rating" LAST-CHANGE="${ts}" LONG-NAME="Rating"><TYPE><DATATYPE-DEFINITION-STRING-REF>_dt_string</DATATYPE-DEFINITION-STRING-REF></TYPE></ATTRIBUTE-DEFINITION-STRING>
          </SPEC-ATTRIBUTES>
        </SPEC-OBJECT-TYPE>
        <SPEC-RELATION-TYPE IDENTIFIER="_type_trace" LAST-CHANGE="${ts}" LONG-NAME="Traceability Link"/>
        <SPECIFICATION-TYPE IDENTIFIER="_type_spec" LAST-CHANGE="${ts}" LONG-NAME="oxTARA Specification"/>
      </SPEC-TYPES>
      <SPEC-OBJECTS>
${specObjectsXml}
      </SPEC-OBJECTS>
      <SPEC-RELATIONS>
${specRelationsXml}
      </SPEC-RELATIONS>
      <SPECIFICATIONS>
        <SPECIFICATION IDENTIFIER="_spec_main" LAST-CHANGE="${ts}" LONG-NAME="${xmlEscape(project.name)}">
          <TYPE><SPECIFICATION-TYPE-REF>_type_spec</SPECIFICATION-TYPE-REF></TYPE>
          <CHILDREN>
${hierarchyChildrenXml}
          </CHILDREN>
        </SPECIFICATION>
      </SPECIFICATIONS>
    </REQ-IF-CONTENT>
  </CORE-CONTENT>
</REQ-IF>`;
}

/**
 * Generates a Jira bulk-importable CSV (UTF-8 with BOM) for actionable engineering work:
 * - Unimplemented/unverified controls
 * - Priority attack paths above the acceptable risk threshold
 */
export function generateJiraCsvExport(project: Project, method: FeasibilityMethod): string {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const model = riskModelOf(project);
  const refOf = (id: string) => recordRef(project, id) ?? id;
  const headers = ["External ID", "Issue Type", "Summary", "Priority", "Labels", "Component", "Assignee", "Description"];
  const rows: string[][] = [];

  for (const control of project.controls ?? []) {
    if (control.status === "verified" || control.status === "rejected") continue;
    rows.push([
      refOf(control.id),
      "Task",
      `[${refOf(control.id)}] Implement & verify control: ${control.title}`,
      control.status === "proposed" ? "High" : "Medium",
      "oxtara cybersecurity-control",
      project.name,
      control.owner?.trim() ?? "",
      `Status: ${CONTROL_STATUS_LABELS[control.status]}. ${control.description?.trim() ?? ""}`.trim(),
    ]);
  }

  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          const risk = attackPathRisk(asset, path, effectiveMethod, model);
          if (risk === null || isRiskAcceptable(risk, model)) continue;
          const treatment = path.treatment ? TREATMENT_LABELS[path.treatment.option] : "Undecided";
          rows.push([
            refOf(path.id),
            "Risk",
            `[${refOf(path.id)}] Treat ${RISK_NAMES[risk]} risk: ${threat.title} — ${path.title}`,
            JIRA_PRIORITY[risk],
            `oxtara tara ${threat.stride}`,
            `${item.name} / ${asset.name}`,
            "",
            `Threat ${refOf(threat.id)} (${STRIDE_LABELS[threat.stride]}). Vector: ${path.vector}. Initial risk: ${RISK_NAMES[risk]} (${risk}). Treatment: ${treatment}. ${path.feasibilityRationale?.trim() ?? ""}`.trim(),
          ]);
        }
      }
    }
  }

  const lines = [
    headers.map(csvCell).join(","),
    ...rows.map((row) => row.map(csvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
