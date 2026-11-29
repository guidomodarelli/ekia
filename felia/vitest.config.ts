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
  },
});
