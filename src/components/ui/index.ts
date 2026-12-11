// Shared UI primitives — public surface. Every symbol that used to live in the
// single src/components/ui.tsx is re-exported here unchanged, so `import ... from
// "./ui"` / `"../components/ui"` keeps resolving exactly as before.
export { Button, IconBtn } from "./button";
export { Card } from "./card";
export { Pill, StridePill, RiskPill, RecordRef } from "./pill";
export { Field, TextInput, TextArea, Select } from "./inputs";
export { Toggle } from "./toggle";
export { TagInput } from "./tag-input";
export { Modal } from "./modal";
export { Tabs } from "./tabs";
export { EmptyState } from "./empty-state";
export { StatCard } from "./stat-card";
export { ToastHost } from "./toast-host";
export { ConfirmHost } from "./confirm-dialog";
export { RatingDots } from "./rating-dots";

// New primitives (Phase 2, Task 9)
export { Tooltip } from "./tooltip";
export { Term } from "./Term";
export { Menu } from "./menu";
export type { MenuItem } from "./menu";
export { Table } from "./table";
export type { TableColumn } from "./table";
export { SegmentedControl } from "./segmented-control";
export { Banner } from "./banner";
export { Skeleton } from "./skeleton";
