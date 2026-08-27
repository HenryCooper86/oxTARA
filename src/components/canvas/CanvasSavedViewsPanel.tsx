import { useEffect, useRef, useState } from "react";
import type { CanvasSavedView, TaraCanvasLens } from "../../lib/types";
import { IconCopy, IconEdit, IconPlus, IconTrash } from "../icons";
import { Button } from "../ui/button";
import { Modal } from "../ui/modal";

export interface CanvasSavedViewsPanelProps {
  views: readonly CanvasSavedView[];
  availableLenses: ReadonlySet<TaraCanvasLens>;
  currentViewId?: string;
  onCreate: (name: string) => void;
  onApply: (id: string) => void;
  onUpdate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}

type NameAction =
  | { mode: "create" }
  | { mode: "rename"; view: CanvasSavedView };

export function normalizeSavedViewName(name: string): string {
  return name.trim();
}

export function commitSavedViewName(name: string, onConfirm: (normalizedName: string) => void): boolean {
  const normalizedName = normalizeSavedViewName(name);
  if (!normalizedName) return false;
  onConfirm(normalizedName);
  return true;
}

export function copyName(name: string, existing: readonly string[]): string {
  const used = new Set(existing.map((entry) => entry.toLocaleLowerCase()));
  let candidate = `${name} copy`;
  for (let index = 2; used.has(candidate.toLocaleLowerCase()); index += 1) {
    candidate = `${name} copy ${index}`;
  }
  return candidate;
}

export function duplicateSavedViewName(view: CanvasSavedView, existing: readonly CanvasSavedView[]): string {
  return copyName(view.name, existing.map(({ name }) => name));
}

export interface CanvasSavedViewNameDialogProps {
  mode: "create" | "rename";
  initialName: string;
  onClose: () => void;
  onConfirm: (name: string) => void;
}

export function CanvasSavedViewNameDialog({
  mode,
  initialName,
  onClose,
  onConfirm,
}: CanvasSavedViewNameDialogProps) {
  const [draft, setDraft] = useState(initialName);
  const title = mode === "create" ? "Create saved view" : "Rename saved view";
  const confirm = () => {
    if (commitSavedViewName(draft, onConfirm)) onClose();
  };

  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      width={420}
      footer={(
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={!normalizeSavedViewName(draft)} onClick={confirm}>{title}</Button>
        </>
      )}
    >
      <label className="tara-canvas-saved-view-name">
        <span>View name</span>
        <input
          className="input"
          value={draft}
          autoFocus
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            confirm();
          }}
        />
      </label>
      <p className="tara-canvas-saved-view-help">Names are saved only after you confirm this dialog.</p>
    </Modal>
  );
}

export interface CanvasSavedViewRemoveDialogProps {
  view: CanvasSavedView;
  onCancel: () => void;
  onConfirm: () => void;
}

export function CanvasSavedViewRemoveDialog({ view, onCancel, onConfirm }: CanvasSavedViewRemoveDialogProps) {
  const confirmedRef = useRef(false);
  return (
    <Modal
      open
      title="Remove saved view?"
      onClose={onCancel}
      restoreFocusOnClose={() => !confirmedRef.current}
      width={420}
      footer={(
        <>
          <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              confirmedRef.current = true;
              onConfirm();
            }}
          >
            Remove saved view
          </Button>
        </>
      )}
    >
      <p>Remove <strong>{view.name}</strong>? This removes only its saved presentation.</p>
      <p className="tara-canvas-saved-view-help">Your current canvas selection and analytical data will not change.</p>
    </Modal>
  );
}

export function CanvasSavedViewsPanel({
  views,
  availableLenses,
  currentViewId,
  onCreate,
  onApply,
  onUpdate,
  onRename,
  onDuplicate,
  onRemove,
}: CanvasSavedViewsPanelProps) {
  const [nameAction, setNameAction] = useState<NameAction | null>(null);
  const [removeView, setRemoveView] = useState<CanvasSavedView | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const postRemoveFocusRef = useRef<{ viewId: string } | { newView: true } | null>(null);
  const visibleViews = views.filter(({ lens }) => availableLenses.has(lens));

  useEffect(() => {
    const pending = postRemoveFocusRef.current;
    if (removeView || !pending) return;
    postRemoveFocusRef.current = null;
    const target = "viewId" in pending
      ? rowRefs.current.get(pending.viewId)
      : toolbarRef.current?.querySelector<HTMLButtonElement>("button");
    target?.focus();
  }, [availableLenses, removeView, views]);

  return (
    <div className="tara-canvas-saved-views">
      <div className="tara-canvas-saved-view-toolbar" ref={toolbarRef}>
        <Button
          variant="subtle"
          size="sm"
          icon={<IconPlus size={14} />}
          onClick={() => setNameAction({ mode: "create" })}
        >
          New saved view
        </Button>
      </div>

      {visibleViews.length === 0 ? (
        <div className="tara-canvas-saved-view-empty">
          <strong>No saved views yet</strong>
          <span>Save the current canvas presentation to return to it later.</span>
        </div>
      ) : (
        <div className="tara-canvas-saved-view-list" aria-label="Saved canvas views">
          {visibleViews.map((view) => {
            const current = view.id === currentViewId;
            return (
              <article
                key={view.id}
                className={`tara-canvas-saved-view-row ${current ? "is-current" : ""}`}
                aria-current={current || undefined}
                aria-label={`Saved view ${view.name}`}
                tabIndex={-1}
                ref={(node) => {
                  if (node) rowRefs.current.set(view.id, node);
                  else rowRefs.current.delete(view.id);
                }}
              >
                <div className="tara-canvas-saved-view-title">
                  <strong>{view.name}</strong>
                  {current ? <span>Current</span> : null}
                </div>
                <div className="tara-canvas-saved-view-primary-actions">
                  <Button ariaLabel={`Apply saved view ${view.name}`} variant="subtle" size="sm" onClick={() => onApply(view.id)}>Apply view</Button>
                  <Button ariaLabel={`Update saved view ${view.name}`} variant="ghost" size="sm" onClick={() => onUpdate(view.id)}>Update saved view</Button>
                </div>
                <div className="tara-canvas-saved-view-row-actions">
                  <button type="button" aria-label={`Rename saved view ${view.name}`} onClick={() => setNameAction({ mode: "rename", view })}>
                    <IconEdit size={13} aria-hidden="true" /> Rename saved view
                  </button>
                  <button type="button" aria-label={`Duplicate saved view ${view.name}`} onClick={() => onDuplicate(view.id, duplicateSavedViewName(view, views))}>
                    <IconCopy size={13} aria-hidden="true" /> Duplicate saved view
                  </button>
                  <button type="button" className="is-danger" aria-label={`Remove saved view ${view.name}`} onClick={() => setRemoveView(view)}>
                    <IconTrash size={13} aria-hidden="true" /> Remove saved view
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {nameAction ? (
        <CanvasSavedViewNameDialog
          key={nameAction.mode === "create" ? "create" : `rename:${nameAction.view.id}`}
          mode={nameAction.mode}
          initialName={nameAction.mode === "create" ? "" : nameAction.view.name}
          onClose={() => setNameAction(null)}
          onConfirm={(name) => {
            if (nameAction.mode === "create") onCreate(name);
            else onRename(nameAction.view.id, name);
          }}
        />
      ) : null}

      {removeView ? (
        <CanvasSavedViewRemoveDialog
          view={removeView}
          onCancel={() => setRemoveView(null)}
          onConfirm={() => {
            const removedIndex = visibleViews.findIndex(({ id }) => id === removeView.id);
            const survivingView = visibleViews[removedIndex + 1] ?? visibleViews[removedIndex - 1];
            postRemoveFocusRef.current = survivingView ? { viewId: survivingView.id } : { newView: true };
            const removedId = removeView.id;
            setRemoveView(null);
            onRemove(removedId);
          }}
        />
      ) : null}
    </div>
  );
}
