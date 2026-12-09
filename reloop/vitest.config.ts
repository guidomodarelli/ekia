/**
 * Reloop tests with Vitest. They run in `jsdom`, which brings real `window`, `localStorage` and `sessionStorage`.
 *
 * The React app's JSX (`web/src/app`, `web/src/ui`, `tests/**\/*.test.tsx`) compiles with the same plugins as
 * `vite build` (`vite-plugins/react-app.ts`: `@vitejs/plugin-react` with the native React Compiler of Oxc), so the tests
 * run the memoized components the browser runs.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { reactApp } from "./vite-plugins/react-app.ts";

const WEB_SOURCES = path.join(path.dirname(fileURLToPath(import.meta.url)), "web", "src");

export default defineConfig({
  plugins: reactApp(),
  resolve: { alias: [{ find: /^@\//, replacement: `${WEB_SOURCES}/` }] },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // jsdom has no layout: the shims every test needs (see the file)
    setupFiles: ["tests/setup/jsdom-layout.ts"],
    // the server's contract tests (tests/server) start workerd in their beforeAll: with the machine busy (the Python
    // integration tests compile and start Reloops of their own) it takes more than Vitest's default 10 s
    hookTimeout: 60_000,
    // a test of the jsdom suite takes well under a second, but on a CI runner with 4 cores the layout checks (Chromium and
    // a Vite dev server preparing its dependencies) starve the other workers: a test of scale-page.test.tsx took more than
    // Vitest's default 5 s while its 750 ms timers waited for the CPU
    testTimeout: 20_000,
  },
});
