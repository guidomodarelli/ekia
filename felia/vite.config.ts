/**
 * Felia's Vite build, in multi-page mode.
 *
 * - Sources: `web/` (one `.html` page per screen at its root, TypeScript in `web/src/`).
 * - Unprocessed static files: `web/public/` (the `_worker.js` server, the classic scripts, CSS, fonts and icons). It is
 *   copied as is to the root of the output.
 * - Output: `dist/`, the folder `wrangler pages dev` serves (see `wrangler.toml`).
 *
 * `FELIA_WEB_DIR` and `FELIA_OUT_DIR` change the sources and the output: `felia.py sandbox` and the tests use them to
 * build a copy without touching the real Felia.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { classicScript } from "./vite-plugins/classic-script.ts";

const FELIA_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(process.env.FELIA_WEB_DIR || path.join(FELIA_DIR, "web"));
const OUT_DIR = path.resolve(process.env.FELIA_OUT_DIR || path.join(FELIA_DIR, "dist"));

/** Each `.html` at the root of `web/` is a page: `{ index: ".../index.html", review: ".../review.html", ... }`. */
function pagesIn(webDir: string): Record<string, string> {
  const pages = readdirSync(webDir).filter((name) => name.endsWith(".html"));
  if (pages.length === 0) throw new Error(`vite.config: no hay páginas .html en ${webDir}`);
  return Object.fromEntries(pages.map((name) => [path.basename(name, ".html"), path.join(webDir, name)]));
}

export default defineConfig({
  root: WEB_DIR,
  publicDir: "public",
  logLevel: "warn",
  plugins: [
    classicScript({ entry: "src/comun.ts", fileName: "comun.js" }),
    classicScript({ entry: "src/review-fullscreen.ts", fileName: "review-fullscreen.js" }),
    classicScript({ entry: "src/attentive-dock.ts", fileName: "claude-atento.js" }),
  ],
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    // No hashed `assets/` and no `modulepreload`: the pages keep loading their scripts and styles by name.
    modulePreload: false,
    // Each page's <style> stays as is (not minified): the goal is that nothing visible changes.
    cssMinify: false,
    rolldownOptions: { input: pagesIn(WEB_DIR) },
  },
});
