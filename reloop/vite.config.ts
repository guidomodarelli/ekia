/**
 * Reloop's Vite build and its dev server (`bun run dev`, also behind `reloop.py dev`), with `@cloudflare/vite-plugin`:
 * the pages and the server (a Cloudflare Worker with static assets, `wrangler.toml`) in one build and one dev process.
 *
 * - Sources: `web/` (`reloop-app.html` and `404.html` at its root, TypeScript in `web/src/`, static files in `web/public/`).
 * - The React app (React Compiler of Oxc, TanStack Router and Query, Tailwind v4 and the shared components of
 *   `web/src/ui/` over ReUI; see `vite-plugins/react-app.ts`): `web/reloop-app.html` with `web/src/app/`. It compiles to
 *   `reloop-app.html` and `reloop-app/` (fixed names, no hash). The server serves it only on the routes of
 *   `web/public/app-routes.json`.
 * - The server: `web/src/server/` (Hono). It compiles to `dist/reloop/index.js`, with its config for wrangler
 *   (`dist/reloop/wrangler.json`) and `server-build.json` (which server this build is; see `vite-plugins/server-build.ts`).
 * - Output: `dist/client/` (what the server serves as static files) and `dist/reloop/`. `reloop.py start` serves it with
 *   `wrangler dev -c dist/reloop/wrangler.json`, on Reloop's own data.
 *
 * `RELOOP_WEB_DIR` and `RELOOP_OUT_DIR` change the sources and the output: `reloop.py sandbox` and the tests use them to
 * build a copy without touching the real Reloop (its `wrangler.toml` goes next to its `web/`). The dev server runs the
 * server in the same process, with its own data (`RELOOP_DEV_DATA_DIR`, else `reloop/dev-data`: never `reloop/data`), on a
 * port of its own (never 8795 or 8796), and starts no wrangler.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import { classicScript } from "./vite-plugins/classic-script.ts";
import { devStateDir } from "./vite-plugins/dev-state.ts";
import { reloopDevServer } from "./vite-plugins/reloop-dev-server.ts";
import { liveDistGuard } from "./vite-plugins/live-dist-guard.ts";
import { reactApp } from "./vite-plugins/react-app.ts";
import { resolveFromReloop } from "./vite-plugins/resolve-from-reloop.ts";
import { serverBuild } from "./vite-plugins/server-build.ts";

const RELOOP_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(process.env.RELOOP_WEB_DIR || path.join(RELOOP_DIR, "web"));
const OUT_DIR = path.resolve(process.env.RELOOP_OUT_DIR || path.join(RELOOP_DIR, "dist"));
/** The server's config, next to its sources: the real one in `reloop/`, a copy's in the copy. */
const WRANGLER_CONFIG = path.join(path.dirname(WEB_DIR), "wrangler.toml");
/** The Worker's name in `wrangler.toml`: also its Vite environment and its folder in the output (`dist/reloop/`). */
const SERVER_ENVIRONMENT = "reloop";
/** Where the app's scripts and styles land in `dist/client/`, with fixed names like the rest of Reloop's files. */
const APP_OUTPUT_FOLDER = "reloop-app";
/**
 * The chunk of the app's entry (`web/src/app/main.tsx`, which reloop-app.html and 404.html both load): it goes out as
 * `reloop-app/reloop-app.js` and its styles as `reloop-app/reloop-app.css`, the names the server and the tools expect.
 */
const APP_ENTRY_CHUNK = "main";

/** An output file's name under `reloop-app/`, with the app's entry renamed to `reloop-app`. */
const appFileName = (name: string | undefined, extension: string): string =>
  `${APP_OUTPUT_FOLDER}/${!name || name === APP_ENTRY_CHUNK ? APP_OUTPUT_FOLDER : name}${extension}`;

/**
 * Each `.html` at the root of `web/` is a page: `{ "page-reloop-app": ".../reloop-app.html", "page-404": ".../404.html" }`
 * (the `page-` prefix keeps the name `reloop-app` free for the app's bundle, see {@link APP_ENTRY_CHUNK}).
 */
function pagesIn(webDir: string): Record<string, string> {
  const pages = readdirSync(webDir).filter((name) => name.endsWith(".html"));
  if (pages.length === 0) throw new Error(`vite.config: no hay páginas .html en ${webDir}`);
  return Object.fromEntries(pages.map((name) => [`page-${path.basename(name, ".html")}`, path.join(webDir, name)]));
}

export default defineConfig(({ command }) => {
  const devDataDir = command === "serve" ? devStateDir(RELOOP_DIR, process.env) : "";
  return {
    root: WEB_DIR,
    // `@/` is `web/src/` (the shadcn CLI writes the ReUI components with it; see components.json), from the sources
    // being built, so a sandbox copy uses its own.
    resolve: { alias: [{ find: /^@\//, replacement: `${path.join(WEB_DIR, "src")}/` }] },
    publicDir: "public",
    // Vite's dependency cache in reloop/node_modules, also for a copy of web/ (sandbox, tests): with no package.json above
    // the copy, Vite would write it inside the copy's web/ (web/.vite), still filling it after the dev server closes.
    cacheDir: path.join(RELOOP_DIR, "node_modules", ".vite"),
    logLevel: command === "serve" ? "info" : "warn",
    plugins: [
      liveDistGuard(RELOOP_DIR, OUT_DIR, process.env),
      resolveFromReloop(RELOOP_DIR),
      classicScript({ entry: "src/comun.ts", fileName: "comun.js" }),
      reloopDevServer(devDataDir),
      serverBuild(SERVER_ENVIRONMENT),
      cloudflare({
        configPath: WRANGLER_CONFIG,
        // the dev server's own store: never Reloop's (reloop/data)
        persistState: command === "serve" ? { path: devDataDir } : false,
        inspectorPort: false,
        remoteBindings: false,
      }),
      ...reactApp(),
    ],
    build: { outDir: OUT_DIR, emptyOutDir: true },
    environments: {
      // the compiled server always as dist/reloop/index.js (from a copy outside reloop/, without its package.json
      // "type": "module", rolldown would name it index.mjs): reloop.py build copies it last by that name
      [SERVER_ENVIRONMENT]: { build: { rolldownOptions: { output: { entryFileNames: "index.js" } } } },
      client: {
        build: {
          // No hashed `assets/` and no `modulepreload`: the pages keep loading their scripts and styles by name.
          modulePreload: false,
          // Each page's <style> stays as is (not minified): the goal is that nothing visible changes.
          cssMinify: false,
          rolldownOptions: {
            input: pagesIn(WEB_DIR),
            output: {
              entryFileNames: `${APP_OUTPUT_FOLDER}/[name].js`,
              chunkFileNames: (chunk) => appFileName(chunk.name, ".js"),
              assetFileNames: (asset) => {
                const fileName = asset.names[0] ?? "";
                const extension = path.extname(fileName);
                return appFileName(path.basename(fileName, extension), extension);
              },
            },
          },
        },
      },
    },
  };
});
