// Table — a generic data table: columns describe how to render each cell,
// rows are plain data. Not yet wired into the hand-rolled threat/finding
// tables in views/TARAView.tsx and views/Library.tsx — that migration is a
// follow-up task; this is the primitive it will migrate onto.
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

export function Table<T extends { id: string | number }>({
  columns, rows, selectedId, onSelectRow, emptyLabel, className = "",
}: {
  columns: TableColumn<T>[];
  rows: T[];
  selectedId?: string | number;
  onSelectRow?: (row: T) => void;
  emptyLabel?: React.ReactNode;
  className?: string;
}) {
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
          {rows.map((row) => (
            <tr
              key={row.id}
              className={`${onSelectRow ? "table-row-clickable" : ""} ${selectedId === row.id ? "table-row-selected" : ""}`}
              onClick={onSelectRow ? () => onSelectRow(row) : undefined}
              tabIndex={onSelectRow ? 0 : undefined}
              onKeyDown={onSelectRow ? (e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelectRow(row); } } : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} className={c.align ? `table-align-${c.align}` : undefined}>
                  {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? "")}
                </td>
              ))}
            </tr>
          ))}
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
