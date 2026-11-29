/** Tests de Felia con Vitest. Corren en `happy-dom`, que trae `window`, `localStorage` y `sessionStorage` reales. */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    include: ["tests/**/*.test.ts"],
  },
});
