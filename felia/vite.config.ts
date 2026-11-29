/**
 * Felia's Vite build, in multi-page mode, and its dev server (`bun run dev`, also behind `felia.py dev`).
 *
 * - Sources: `web/` (one `.html` page per screen at its root, TypeScript in `web/src/`).
 * - The React app (React Compiler, TanStack Router and Query, Tailwind v4 and the ReUI components of `web/src/ui/`):
 *   `web/felia-app.html` with `web/src/app/`. It compiles to
 *   `felia-app.html` and `felia-app/` (fixed names, no hash). The server serves it only on the routes of
 *   `web/public/app-routes.json`.
 * - Unprocessed static files: `web/public/` (the `_worker.js` server, the classic scripts, CSS, fonts and icons). It is
 *   copied as is to the root of the output.
 * - Output: `dist/`, the folder `wrangler pages dev` serves (see `wrangler.toml`), plus `server-build.json` (which
 *   server this build has; see `vite-plugins/server-build.ts`).
 *
 * `FELIA_WEB_DIR` and `FELIA_OUT_DIR` change the sources and the output: `felia.py sandbox` and the tests use them to
 * build a copy without touching the real Felia. The dev server sends everything that is not the app to the running
 * Felia: `FELIA_URL`, or 127.0.0.1 on `FELIA_PORT` (8795 by default), the same rule as `tools/felia.py`. It takes a port
 * of its own (never 8795 or 8796) and starts no wrangler (see `vite-plugins/felia-dev-server.ts`).
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { classicScript } from "./vite-plugins/classic-script.ts";
import { feliaDevServer, runningFeliaUrl } from "./vite-plugins/felia-dev-server.ts";
import { resolveFromFelia } from "./vite-plugins/resolve-from-felia.ts";
import { serverBuild } from "./vite-plugins/server-build.ts";

const FELIA_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(process.env.FELIA_WEB_DIR || path.join(FELIA_DIR, "web"));
const OUT_DIR = path.resolve(process.env.FELIA_OUT_DIR || path.join(FELIA_DIR, "dist"));
/** Where the app's scripts and styles land in `dist/`, with fixed names like the rest of Felia's files. */
const APP_OUTPUT_FOLDER = "felia-app";

/** Each `.html` at the root of `web/` is a page: `{ index: ".../index.html", review: ".../review.html", ... }`. */
function pagesIn(webDir: string): Record<string, string> {
  const pages = readdirSync(webDir).filter((name) => name.endsWith(".html"));
  if (pages.length === 0) throw new Error(`vite.config: no hay páginas .html en ${webDir}`);
  return Object.fromEntries(pages.map((name) => [path.basename(name, ".html"), path.join(webDir, name)]));
}

export default defineConfig(({ command }) => ({
  root: WEB_DIR,
  // `@/` is `web/src/` (the shadcn CLI writes the ReUI components with it; see components.json). From the sources being
  // built, so a sandbox copy uses its own.
  resolve: { alias: [{ find: /^@\//, replacement: `${path.join(WEB_DIR, "src")}/` }] },
  publicDir: "public",
  logLevel: command === "serve" ? "info" : "warn",
  plugins: [
    resolveFromFelia(FELIA_DIR),
    tailwindcss(),
    react(),
    // React Compiler (react.dev, «React Compiler» › Installation, plugin-react 6): memoizes every component and hook at
    // build time, so the pages need no useMemo/useCallback by hand. It must be the first Babel step.
    babel({ presets: [reactCompilerPreset()] }),
    classicScript({ entry: "src/comun.ts", fileName: "comun.js" }),
    classicScript({ entry: "src/attentive-dock.ts", fileName: "claude-atento.js" }),
    feliaDevServer({ webDir: WEB_DIR, upstream: runningFeliaUrl(process.env) }),
    serverBuild(path.join(WEB_DIR, "public")),
  ],
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    // No hashed `assets/` and no `modulepreload`: the pages keep loading their scripts and styles by name.
    modulePreload: false,
    // Each page's <style> stays as is (not minified): the goal is that nothing visible changes.
    cssMinify: false,
    rolldownOptions: {
      input: pagesIn(WEB_DIR),
      output: {
        entryFileNames: `${APP_OUTPUT_FOLDER}/[name].js`,
        chunkFileNames: `${APP_OUTPUT_FOLDER}/[name].js`,
        assetFileNames: `${APP_OUTPUT_FOLDER}/[name][extname]`,
      },
    },
  },
}));
