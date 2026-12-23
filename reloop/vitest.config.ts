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
import { TEST_TIME_MS } from "./tests/setup/wait-times.ts";
import { reactApp } from "./vite-plugins/react-app.ts";

const WEB_SOURCES = path.join(path.dirname(fileURLToPath(import.meta.url)), "web", "src");

export default defineConfig({
  plugins: reactApp(),
  resolve: { alias: [{ find: /^@\//, replacement: `${WEB_SOURCES}/` }] },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // jsdom has no layout: the shims every test needs; and how long `findBy*` and `waitFor` wait (see each file)
    setupFiles: ["tests/setup/jsdom-layout.ts", "tests/setup/testing-library-wait.ts"],
    testTimeout: TEST_TIME_MS,
    // the server's contract tests (tests/server) start workerd in their beforeAll: with the machine busy (the Python
    // integration tests compile and start Reloops of their own) it takes more than Vitest's default 10 s
    hookTimeout: 60_000,
  },
});
