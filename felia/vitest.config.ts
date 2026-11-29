/** Tests de Felia con Vitest. Corren en `jsdom`, que trae `window`, `localStorage` y `sessionStorage` reales. */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
