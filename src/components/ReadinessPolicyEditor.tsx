// oxTARA — the Risk matrix tab's readiness-policy card (what counts as "treated").
import React, { useState } from "react";
import { IconCheck, IconWarning } from "./icons";
import { Button, Card, Field, Select } from "./ui";
import { useApp } from "../lib/store-context";
import { READINESS_POLICY_LABELS, readinessPolicyOf, readinessPolicySummary, TREATMENT_POLICIES } from "../lib/readiness-policy";
import type { Project, TreatmentPolicy } from "../lib/types";
import { saveReadinessPolicy } from "./readiness-policy-editor-helpers";

export function ReadinessPolicyEditor({ project, initialDraft }: { project: Project; initialDraft?: TreatmentPolicy }) {
  const app = useApp();
  const current = readinessPolicyOf(project);
  // Pending selection only; while null the select just follows the live policy, so an
  // external change (undo, import) shows through with no effect needed to chase it.
  const [pending, setPending] = useState<TreatmentPolicy | null>(initialDraft ?? null);
  const draft = pending ?? current.treatment;
  const changed = draft !== current.treatment;
  return (
    <Card className="report-matrix-card readiness-policy-card">
      <div className="risk-model-toolbar">
        <Field label="Treatment counts as done when">
          <Select aria-label="Treatment counts as done when" value={draft} onChange={(e) => setPending(e.target.value as TreatmentPolicy)}
            options={TREATMENT_POLICIES.map((policy) => ({ value: policy, label: READINESS_POLICY_LABELS[policy] }))} />
        </Field>
        <Button variant="primary" size="sm" icon={<IconCheck size={13} />} disabled={!changed} onClick={() => { saveReadinessPolicy(app, { treatment: draft }); setPending(null); }}>Save</Button>
      </div>
      {changed && <p className="risk-model-warning"><IconWarning size={14} /> Switching the readiness policy demotes an approved report and can reopen treatment gaps.</p>}
      <p className="risk-model-caption">Readiness policy: {readinessPolicySummary(current)}</p>
    </Card>
  );
}
