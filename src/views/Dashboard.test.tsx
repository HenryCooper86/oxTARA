// Static render of the dashboard with a mocked store — enough to pin the two file-exchange
// affordances (header Import, per-card Export) and their accessible names.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Dashboard } from "./Dashboard";

vi.mock("../lib/store", () => ({
  useApp: () => ({
    projects: [{ id: "prj-1", name: "Gateway TARA", updatedAt: "2026-09-07T00:00:00Z", itemCount: 1, description: "", vehicleType: "Passenger car" }],
    current: null,
    feasibilityMethod: "max",
    createProject: async () => null,
    openProject: async () => {},
    deleteProject: async () => true,
    mutateProject: () => {},
    setView: () => {},
    toast: () => {},
    loadProject: async () => null,
    importProject: async () => null,
  }),
}));

describe("Dashboard file exchange controls", () => {
  it("renders the Import button and a labelled Export action on each project card", () => {
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("Import project…");
    expect(html).toContain('aria-label="Export Gateway TARA"');
    expect(html).toContain('aria-label="Delete Gateway TARA"');
  });
});
