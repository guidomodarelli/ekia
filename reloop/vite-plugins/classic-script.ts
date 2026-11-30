import path from "node:path";
import { build, type Plugin, type Rolldown } from "vite";

/** `classicScript` options. */
export interface ClassicScriptOptions {
  /** The TypeScript entry, relative to Vite's root (for example `src/comun.ts`). */
  entry: string;
  /** Where the script lands in the output, relative to its root (for example `comun.js`). */
  fileName: string;
}

/**
 * Compiles `entryPath` to a classic script (IIFE).
 *
 * @param root Vite's root.
 * @param entryPath the absolute TypeScript entry.
 * @param fileName the output name (only for the messages).
 * @returns the script's code.
 */
async function compileClassicScript(root: string, entryPath: string, fileName: string): Promise<string> {
  const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: "warn",
    build: {
      write: false,
      emptyOutDir: false,
      minify: false,
      lib: { entry: entryPath, formats: ["iife"], name: "reloopClassicScript", fileName: () => fileName },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
  const chunk = outputs.flatMap((output) => output.output).find((file) => file.type === "chunk");
  if (!chunk) throw new Error(`reloop:classic-script no generó código para ${entryPath} (${fileName})`);
  return chunk.code;
}

/**
 * Compiles `entry` to a classic script (IIFE, without `import` or `export`) and serves it as `/<fileName>`, with a fixed
 * name: in `vite build` it goes to the pages' output; in `vite` (dev) it is compiled again on each request, so an edit
 * shows on reload.
 *
 * Vite only bundles `<script type="module">`, which run only once the page has been read. Reloop's pages need
 * `comun.js` before their classic inline scripts, so they keep loading it with a plain `<script src="/comun.js">`, in
 * the same place of the <head>, and this plugin generates that file from TypeScript.
 *
 * @param options the entry and the output file name.
 * @returns the Vite plugin, for the pages (client) only.
 */
export function classicScript({ entry, fileName }: ClassicScriptOptions): Plugin {
  let root = "";
  return {
    name: "reloop:classic-script",
    applyToEnvironment: (environment) => environment.name === "client",
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use(`/${fileName}`, (request, response, next) => {
        if (request.method !== "GET" && request.method !== "HEAD") return next();
        compileClassicScript(root, path.resolve(root, entry), fileName).then(
          (code) => {
            response.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
            response.end(request.method === "HEAD" ? undefined : code);
          },
          (compileError: unknown) => next(compileError),
        );
      });
    },
    async generateBundle() {
      const entryPath = path.resolve(root, entry);
      this.addWatchFile(entryPath);
      this.emitFile({ type: "asset", fileName, source: await compileClassicScript(root, entryPath, fileName) });
    },
  };
}
