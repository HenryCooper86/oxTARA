import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store-context";
import type { TrashListing, TrashedProject } from "../lib/project-trash";
import { Button, Modal } from "./ui";
import { confirmAction } from "../lib/confirm";

export function ProjectTrash({ onClose }: { onClose: () => void }) {
  const { listTrashedProjects, restoreTrashedProject, purgeTrashedProject } = useApp();
  const [listing, setListing] = useState<TrashListing>({ entries: [], warnings: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const contentRef = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const sequence = ++request.current;
    setLoading(true); setError("");
    try {
      const next = await listTrashedProjects();
      if (sequence === request.current) setListing(next);
    } catch { if (sequence === request.current) setError("Trash could not be read. Your stored projects have not been changed. Try again."); }
    finally { if (sequence === request.current) setLoading(false); }
  }, [listTrashedProjects]);
  const invalidate = useCallback(() => { request.current++; }, []);
  useEffect(() => { void reload(); return invalidate; }, [reload, invalidate]);

  const act = async (entry: TrashedProject, permanent: boolean) => {
    if (busy) return;
    if (permanent && !await confirmAction({
      title: "Delete permanently?",
      message: `Permanently delete "${entry.name}" from Trash? This removes its recovery copy and cannot be undone.`,
      confirmLabel: "Delete permanently",
    })) return;
    setBusy(entry.entryId); setNotice("");
    try {
      const ok = await (permanent ? purgeTrashedProject(entry.entryId) : restoreTrashedProject(entry.entryId));
      setNotice(ok ? permanent ? `Permanently deleted ${entry.name}.` : `Restored ${entry.name}. Find it in Your analyses on Home.` : "The operation did not finish. Review the error and the refreshed list before trying again.");
      await reload();
    } finally {
      setBusy(null);
      contentRef.current?.focus();
    }
  };

  return <Modal open title="Trash" width={720} onClose={() => { if (!busy) onClose(); }} footer={<Button onClick={onClose} disabled={!!busy}>Close Trash</Button>}>
    <div ref={contentRef} tabIndex={-1} className="project-trash" role="region" aria-label="Deleted projects" aria-busy={loading || !!busy}>
      <p>Projects stay here until you delete them permanently. Restore keeps their original identity, ratings, evidence and history. An existing project with the same identity will not be overwritten.</p>
      <Button variant="subtle" size="sm" onClick={() => void reload()} disabled={loading || !!busy}>Refresh Trash</Button>
      <p role="status" aria-live="polite">{loading ? "Loading deleted projects…" : notice}</p>
      {error && <p role="alert">{error}</p>}
      {listing.warnings.length > 0 && <div role="alert"><p>Some recovery copies could not be read. Their stored data has been preserved.</p><ul>{listing.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></div>}
      {!loading && !error && listing.entries.length === 0 && <p>{listing.warnings.length ? "No readable projects in Trash." : "Trash is empty."}</p>}
      <ul className="trash-list">
        {[...listing.entries].sort((a, b) => b.deletedAt - a.deletedAt).map(entry => <li key={entry.entryId}>
          <div><h3>{entry.name || "Untitled analysis"}</h3><p className="small muted">Moved to Trash {new Date(entry.deletedAt).toLocaleString()}</p></div>
          <div className="row gap-8">
            <Button variant="subtle" size="sm" disabled={!!busy || loading} ariaLabel={`Restore ${entry.name}`} onClick={() => void act(entry, false)}>Restore</Button>
            <Button variant="ghost" size="sm" disabled={!!busy || loading} ariaLabel={`Delete permanently: ${entry.name}`} onClick={() => void act(entry, true)}>Delete permanently</Button>
          </div>
        </li>)}
      </ul>
    </div>
  </Modal>;
}
