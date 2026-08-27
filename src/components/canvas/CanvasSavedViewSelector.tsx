import type { CanvasSavedView, TaraCanvasLens } from "../../lib/types";

export interface CanvasSavedViewSelectorProps {
  views: readonly CanvasSavedView[];
  availableLenses: ReadonlySet<TaraCanvasLens>;
  onApply: (id: string) => void;
}

export function CanvasSavedViewSelector({ views, availableLenses, onApply }: CanvasSavedViewSelectorProps) {
  const visibleViews = views.filter(({ lens }) => availableLenses.has(lens));
  return (
    <label className="tara-canvas-saved-view-selector">
      <span className="sr-only">Apply saved canvas view</span>
      <select
        value=""
        disabled={visibleViews.length === 0}
        onChange={(event) => {
          const id = event.currentTarget.value;
          if (id) onApply(id);
          event.currentTarget.value = "";
        }}
      >
        <option value="">Saved views</option>
        {visibleViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
      </select>
    </label>
  );
}
