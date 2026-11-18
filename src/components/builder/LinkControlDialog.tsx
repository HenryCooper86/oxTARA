import { useId, useMemo, useState } from "react";
import { findControl, linkControlToThreat } from "../../lib/controls";
import type { ControlsRow } from "../../lib/controls-register";
import { recordRef } from "../../lib/record-refs";
import { rankSearchHits, threatSearchHit, type SearchHit } from "../../lib/search";
import { useApp } from "../../lib/store";
import type { Project } from "../../lib/types";
import { Button, Field, Modal, Select, TextInput } from "../ui";
import { ControlPathFields } from "./ControlPathFields";

function threatAt(project: Project, target: SearchHit) {
  return project.items.find(item => item.id === target.itemId)?.assets.find(asset => asset.id === target.assetId)
    ?.threatScenarios.find(threat => threat.id === target.id);
}

export function LinkControlDialog({ project, control, onClose, onLinked }: {
  project: Project; control: ControlsRow; onClose: () => void; onLinked: (threatId: string) => void;
}) {
  const app = useApp();
  const scenarioSelectId = useId();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100);
  const [threatId, setThreatId] = useState("");
  const [pathIds, setPathIds] = useState<string[]>([]);
  const eligible = useMemo(() => {
    const linked = new Set(control.threats.map(threat => threat.id));
    const hits: SearchHit[] = [];
    for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
      if (!linked.has(threat.id)) hits.push(threatSearchHit(project, item, asset, threat));
    }
    return hits;
  }, [project, control]);
  const matches = useMemo(() => rankSearchHits(eligible, query), [eligible, query]);
  const shown = matches.slice(0, limit);
  const target = shown.find(hit => hit.id === threatId);
  const threat = target && threatAt(project, target);
  const save = () => {
    if (!target || !threat) return;
    let linked = false;
    app.mutateProject(draft => {
      const live = threatAt(draft, target);
      if (live && findControl(draft, control.id)) linked = linkControlToThreat(live, control.id, pathIds);
    }, "Link control");
    if (linked) {
      app.toast(`Linked ${control.ref || control.title} to ${target.ref || target.label}`, "success");
      onLinked(target.id);
    } else app.toast("The link could not be saved. Review the threat and its selected paths.", "error");
  };
  return <Modal open title={`Link threat to ${control.ref} ${control.title}`} onClose={onClose} footer={<>
    <Button variant="ghost" onClick={onClose}>{eligible.length ? "Cancel" : "Done"}</Button>
    {eligible.length > 0 && <Button disabled={!threat} onClick={save}>Link threat</Button>}
  </>}>
    {eligible.length ? <>
      <Field label="Find a threat"><TextInput autoFocus type="search" value={query} placeholder="Reference, title, boundary, or asset…"
        onChange={event => { setQuery(event.target.value); setLimit(100); setThreatId(""); setPathIds([]); }} /></Field>
      <Field label="Threat scenario"><Select id={scenarioSelectId} value={target?.id ?? ""} onChange={event => { setThreatId(event.target.value); setPathIds([]); }}
        options={[{ value: "", label: matches.length ? "Choose a threat scenario…" : "No matching threats" },
          ...shown.map(hit => ({ value: hit.id, label: `${hit.ref || hit.id} · ${hit.label} — ${hit.context}` }))]} /></Field>
      {matches.length > limit && <div className="row row-wrap gap-8">
        <span className="small muted" role="status">Showing {limit} of {matches.length} threats</span>
        <Button variant="subtle" size="sm" onClick={() => { setLimit(limit + 100); document.getElementById(scenarioSelectId)?.focus(); }}>Show more threats</Button>
      </div>}
      {threat && <ControlPathFields paths={threat.attackPaths} selected={pathIds} onChange={setPathIds} refOf={id => recordRef(project, id)} />}
    </> : <p>{control.threats.length ? "This control is already linked to every threat in this analysis." : "Record a threat scenario in Analysis, then link it here."}</p>}
  </Modal>;
}
