import type { AttackPath } from "../../lib/types";
import { Field, RecordRef } from "../ui";

export function ControlPathFields({ paths, selected, onChange, refOf }: {
  paths: AttackPath[]; selected: string[]; onChange: (ids: string[]) => void; refOf: (id: string) => string | undefined;
}) {
  if (!paths.length) return null;
  return <Field label="Addresses attack paths" group hint="Leave all paths unchecked for a threat-level link.">
    <div className="col gap-4">
      {paths.map(path => <label key={path.id} className="row gap-8">
        <input type="checkbox" checked={selected.includes(path.id)} onChange={event =>
          onChange(event.target.checked ? [...selected, path.id] : selected.filter(id => id !== path.id))} />
        <span className="small"><RecordRef value={refOf(path.id)} /> · {path.title}</span>
      </label>)}
    </div>
  </Field>;
}
