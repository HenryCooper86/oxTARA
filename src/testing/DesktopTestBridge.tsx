// Included only by Vite's explicit desktop-tests mode. Exercises the real
// provider and native IPC; it never replaces storage with an in-memory mock.
import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useApp } from "../lib/store-context";
import { importProjectFlow, exportProjectFlow } from "../lib/project-exchange";
import { generateReportDocx } from "../lib/report-docx";
import { desktopExportPaths } from "./desktop-paths";

type DesktopBridge = ReturnType<typeof bridgeFor>;
declare global {
  interface Window { __oxtaraDesktop?: DesktopBridge }
}

function bridgeFor(app: ReturnType<typeof useApp>) {
  return {
    snapshot: () => ({ current: app.current, projects: app.projects, saveState: app.saveState, toasts: app.toasts }),
    create: () => app.createProject({ name: "Desktop persistence check", vehicleType: "Passenger car", description: "Synthetic isolated fixture", template: "gateway-training" }),
    edit: (description: string) => app.mutateProject(p => { p.description = description; }),
    undo: () => app.undo(),
    redo: () => app.redo(),
    save: () => app.saveNow(),
    close: () => app.closeProject(),
    open: (id: string) => app.openProject(id),
    archive: (id: string) => app.deleteProject(id),
    trash: () => app.listTrashedProjects(),
    restore: (id: string) => app.restoreTrashedProject(id),
    purge: (id: string) => app.purgeTrashedProject(id),
    exportFiles: async () => {
      if (!app.current) throw new Error("No open project");
      const info = await invoke<{ dataDir: string }>("desktop_test_info");
      const { json, docx } = await desktopExportPaths(info.dataDir);
      const exported = await exportProjectFlow(app, app.current, {
        save: async (_name, content) => {
          await invoke("write_text_file", { path: json, content });
          return true;
        },
      });
      if (!exported) throw new Error("Project export failed");
      await invoke("write_binary_file", { path: docx, data: Array.from(generateReportDocx(app.current, app.feasibilityMethod)) });
      return { json, docx };
    },
    importExport: async (replace: boolean) => {
      const info = await invoke<{ dataDir: string }>("desktop_test_info");
      const { json } = await desktopExportPaths(info.dataDir);
      const text = await invoke<string>("read_text_file", { path: json });
      return importProjectFlow(app, { pick: async () => ({ name: "export.json", text }), confirm: () => replace });
    },
    // Covers app cancellation semantics; does not claim OS picker automation.
    cancelImport: () => importProjectFlow(app, { pick: async () => null }),
    cancelExport: () => {
      if (!app.current) throw new Error("No open project");
      return exportProjectFlow(app, app.current, { save: async () => false });
    },
  };
}

export default function DesktopTestBridge() {
  const app = useApp();
  useEffect(() => {
    if (import.meta.env.MODE !== "desktop-tests") return;
    window.__oxtaraDesktop = bridgeFor(app);
    return () => { delete window.__oxtaraDesktop; };
  }, [app]);
  return null;
}
