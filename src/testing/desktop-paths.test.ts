import { afterEach, expect, test, vi } from "vitest";
import { join } from "@tauri-apps/api/path";
import { desktopExportPaths } from "./desktop-paths";

vi.mock("@tauri-apps/api/path", () => ({ join: vi.fn() }));
afterEach(() => vi.resetAllMocks());

test("export and import paths preserve native Windows verbatim-path separators", async () => {
  const root = "\\\\?\\C:\\Temp\\oxtara-desktop-tests-example";
  vi.mocked(join).mockImplementation(async (...parts) => parts.join("\\"));
  expect(await desktopExportPaths(root)).toEqual({
    json: `${root}\\export.json`,
    docx: `${root}\\report.docx`,
  });
});

test("POSIX export paths still use native joining", async () => {
  vi.mocked(join).mockImplementation(async (...parts) => parts.join("/"));
  expect(await desktopExportPaths("/tmp/oxtara-desktop-tests-example")).toEqual({
    json: "/tmp/oxtara-desktop-tests-example/export.json",
    docx: "/tmp/oxtara-desktop-tests-example/report.docx",
  });
});
