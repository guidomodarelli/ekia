/**
 * Felia tests with Vitest. They run in `jsdom`, which brings real `window`, `localStorage` and `sessionStorage`.
 *
 * The React app's JSX (`web/src/app`, `web/src/ui`, `tests/app/*.test.tsx`) compiles with the same plugins as `vite build`:
 * `@vitejs/plugin-react` and React Compiler, so the tests run the memoized components the browser runs.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const WEB_SOURCES = path.join(path.dirname(fileURLToPath(import.meta.url)), "web", "src");

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  resolve: { alias: [{ find: /^@\//, replacement: `${WEB_SOURCES}/` }] },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // jsdom has no layout: the shims every test needs (see the file)
    setupFiles: ["tests/setup/jsdom-layout.ts"],
  },
});
