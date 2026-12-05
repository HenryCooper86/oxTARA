// DOM id helpers for TARAView

export function treeRowDomId(kind: "item" | "asset", id: string): string {
  return `tara-tree-${kind}-${id}`;
}
