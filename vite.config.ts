import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({

  build: {
    rollupOptions: {
      output: {
        // The entry statically pulls in react/react-dom, the @tauri-apps
        // bridge and (via components/icons.tsx's barrel) the phosphor icon
        // set -- after App.tsx's per-view lazy() split, those groups are what
        // keep the entry chunk over Vite's 500 kB warning. Naming them here
        // carves them into their own chunks; everything else is deliberately
        // left to Rollup's automatic chunking, so code only a lazy view uses
        // stays out of the initial load instead of being dragged into an
        // eager vendor chunk.
        manualChunks(id: string) {
          if (id.includes("node_modules/@tauri-apps/")) return "tauri";
          if (id.includes("node_modules/@phosphor-icons/")) return "icons";
          if (id.includes("node_modules/react-dom/") || id.includes("node_modules/react/")) {
            return "react";
          }
          return undefined;
        },
      },
    },
  },
  plugins: [react()],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
