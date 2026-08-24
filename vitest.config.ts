import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // Vitest stubs every `*.css` import to an empty module by default
    // (its CSSEnablerPlugin, independent of Vite's own `?raw` handling)
    // unless the id matches here -- without this, `base.css?raw` silently
    // imports "" instead of the file's real text, and base.test.ts's
    // `.sr-only` / `.skip-link:focus` guard passes vacuously on two empty
    // sets instead of actually checking anything. Scoped to `?raw` ids
    // only, so this doesn't turn on real CSS module processing for
    // anything else.
    css: { include: [/\.css\?raw$/] },
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/**/*.test.ts", "src/lib/__fixtures__/**"],
    },
  },
});
