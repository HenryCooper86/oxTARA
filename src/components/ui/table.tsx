// Table — a generic data table: columns describe how to render each cell,
// rows are plain data. Not yet wired into the hand-rolled threat/finding
// tables in views/TARAView.tsx and views/Library.tsx — that migration is a
// follow-up task; this is the primitive it will migrate onto.
//
// Selecting a row is a real `<button>` inside the first cell, not a focusable
// `<tr>`. A row previously carried `tabIndex={0}` and a keydown handler, which
// is operable but not announced: `<tr>` reports an implicit `row` role, which
// is not activatable, so assistive tech says "row" with nothing to indicate it
// can be pressed or what pressing it would do. The same construction also made
// activation positional — the keydown guard correctly required the row itself
// to be the event target, so Enter did nothing whenever focus sat on any cell
// content. (The identical problem, and the same fix, as the clickable Card;
// see card.tsx.) `<tr>` cannot take the stretched-overlay treatment Card uses,
// because absolutely positioning over a table row breaks the table's own
// layout, so the action lives in a cell instead.
//
// The row keeps its `onClick` as a mouse convenience — click anywhere in the
// row — while keyboard and screen-reader users get the named button. When
// `onSelectRow` is set, the FIRST column must not render interactive content
// of its own: its cell becomes the button, and a button inside a button is
// invalid and unreachable.
//
// Usage:
//   interface ThreatRow { id: string; name: string; stride: StrideCat; risk: RiskValue }
//   <Table<ThreatRow>
//     columns={[
//       { key: "name", header: "Threat", width: "45%" },
//       { key: "stride", header: "STRIDE", align: "center", render: (r) => <StridePill stride={r.stride} /> },
//       { key: "risk", header: "Risk", align: "right", render: (r) => <RiskPill value={r.risk} /> },
//     ]}
//     rows={threats}
//     selectedId={selected?.id}
//     onSelectRow={(row) => setSelected(row)}
//     rowActionLabel={(row) => `Open ${row.name}`}
//     emptyLabel="No threats identified yet."
//   />
import React from "react";

export interface TableColumn<T> {
  key: string;
  header: React.ReactNode;
  width?: string | number;
  align?: "left" | "center" | "right";
  render?: (row: T) => React.ReactNode;
}

interface TableBase<T> {
  columns: TableColumn<T>[];
  rows: T[];
  selectedId?: string | number;
  emptyLabel?: React.ReactNode;
  className?: string;
}

interface SelectableTable<T> extends TableBase<T> {
  onSelectRow: (row: T) => void;
  /** What selecting this row does, e.g. `Open ${row.name}`. Required with
   *  `onSelectRow`: the first cell may render a pill or a number, which would
   *  otherwise leave the row's button with a useless name or none at all. */
  rowActionLabel: (row: T) => string;
}

interface StaticTable<T> extends TableBase<T> {
  onSelectRow?: undefined;
  rowActionLabel?: never;
}

export function Table<T extends { id: string | number }>({
  columns, rows, selectedId, onSelectRow, rowActionLabel, emptyLabel, className = "",
}: SelectableTable<T> | StaticTable<T>) {
  return (
    <div className={`table-wrap ${className}`}>
      <table className="table">
        <thead>
          <tr>
            {columns.map((c) => (
              // column width is a per-call layout knob (data-driven), so it stays inline
              <th key={c.key} style={c.width !== undefined ? { width: c.width } : undefined} className={c.align ? `table-align-${c.align}` : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selected = selectedId === row.id;
            return (
              <tr
                key={row.id}
                className={`${onSelectRow ? "table-row-clickable" : ""} ${selected ? "table-row-selected" : ""}`}
                onClick={onSelectRow ? () => onSelectRow(row) : undefined}
              >
                {columns.map((c, index) => {
                  const content = c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? "");
                  return (
                    <td key={c.key} className={c.align ? `table-align-${c.align}` : undefined}>
                      {onSelectRow && index === 0 ? (
                        <button
                          type="button"
                          className="table-row-action"
                          // The row's own onClick would otherwise fire again on
                          // the way up and select twice -- harmless for a plain
                          // setter, wrong for a caller that toggles.
                          onClick={(event) => { event.stopPropagation(); onSelectRow(row); }}
                          aria-label={rowActionLabel?.(row)}
                          // Marks which row is current without claiming the
                          // table is a grid: aria-selected needs a grid/listbox
                          // role to mean anything, aria-current is valid here.
                          aria-current={selected ? "true" : undefined}
                        >
                          {content}
                        </button>
                      ) : content}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {rows.length === 0 && emptyLabel && (
            <tr className="table-empty-row">
              <td colSpan={columns.length}>{emptyLabel}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
