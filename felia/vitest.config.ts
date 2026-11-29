/**
 * Felia tests with Vitest. They run in `jsdom`, which brings real `window`, `localStorage` and `sessionStorage`.
 *
 * `@solidjs/vite-plugin` compiles the Solid app's JSX (`web/src/app`, `tests/app/*.test.tsx`) the same way `vite build`
 * does, for the browser.
 */
import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [solid()],
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // jsdom has no layout: the shims every test needs (see the file)
    setupFiles: ["tests/setup/jsdom-layout.ts"],
    // the server's contract tests (tests/server) start workerd in their beforeAll: with the machine busy (the Python
    // integration tests compile and start Felias of their own) it takes more than Vitest's default 10 s
    hookTimeout: 60_000,
  },
});
