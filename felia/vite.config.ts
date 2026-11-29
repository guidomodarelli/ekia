/**
 * Compilación de Felia con Vite, en modo multi-página.
 *
 * - Fuentes: `web/` (una página `.html` por pantalla en su raíz, TypeScript en `web/src/`).
 * - Estático sin procesar: `web/public/` (el servidor `_worker.js`, los scripts clásicos, CSS, fuentes e íconos). Se
 *   copia tal cual a la raíz de la salida.
 * - Salida: `dist/`, la carpeta que sirve `wrangler pages dev` (ver `wrangler.toml`).
 *
 * `FELIA_WEB_DIR` y `FELIA_OUT_DIR` cambian las fuentes y la salida: los usan `felia.py sandbox` y los tests para
 * compilar una copia sin tocar la Felia real.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { classicScript } from "./vite-plugins/classic-script.ts";

const FELIA_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(process.env.FELIA_WEB_DIR || path.join(FELIA_DIR, "web"));
const OUT_DIR = path.resolve(process.env.FELIA_OUT_DIR || path.join(FELIA_DIR, "dist"));

/** Cada `.html` de la raíz de `web/` es una página: `{ index: ".../index.html", review: ".../review.html", ... }`. */
function pagesIn(webDir: string): Record<string, string> {
  const pages = readdirSync(webDir).filter((name) => name.endsWith(".html"));
  if (pages.length === 0) throw new Error(`vite.config: no hay páginas .html en ${webDir}`);
  return Object.fromEntries(pages.map((name) => [path.basename(name, ".html"), path.join(webDir, name)]));
}

export default defineConfig({
  root: WEB_DIR,
  publicDir: "public",
  logLevel: "warn",
  plugins: [classicScript({ entry: "src/comun.ts", fileName: "comun.js" })],
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    // Nada de `assets/` con hash ni `modulepreload`: las páginas siguen cargando sus scripts y estilos por su nombre.
    modulePreload: false,
    // Los <style> de cada página quedan tal cual (sin minificar): el objetivo es que nada visible cambie.
    cssMinify: false,
    rolldownOptions: { input: pagesIn(WEB_DIR) },
  },
});
