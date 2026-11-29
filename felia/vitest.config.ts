/** Felia tests with Vitest. They run in `jsdom`, which brings real `window`, `localStorage` and `sessionStorage`. */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
