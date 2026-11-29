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
 * Compiles `entry` to a classic script (IIFE, without `import` or `export`) and puts it in the output as `fileName`, with a
 * fixed name.
 *
 * Vite only bundles `<script type="module">`, which run only once the page has been read. Felia's pages need
 * `comun.js` before their classic inline scripts, so they keep loading it with a plain `<script src="/comun.js">`, in
 * the same place of the <head>, and this plugin generates that file from TypeScript.
 *
 * @param options the entry and the output file name.
 * @returns the Vite plugin, active only in `vite build`.
 */
export function classicScript({ entry, fileName }: ClassicScriptOptions): Plugin {
  let root = "";
  return {
    name: "felia:classic-script",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    async generateBundle() {
      const entryPath = path.resolve(root, entry);
      this.addWatchFile(entryPath);
      const result = await build({
        configFile: false,
        root,
        publicDir: false,
        logLevel: "warn",
        build: {
          write: false,
          emptyOutDir: false,
          minify: false,
          lib: { entry: entryPath, formats: ["iife"], name: "feliaClassicScript", fileName: () => fileName },
        },
      });
      const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
      const chunk = outputs.flatMap((output) => output.output).find((file) => file.type === "chunk");
      if (!chunk) this.error(`felia:classic-script no generó código para ${entry} (${fileName})`);
      this.emitFile({ type: "asset", fileName, source: chunk.code });
    },
  };
}
