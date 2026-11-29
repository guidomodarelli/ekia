import path from "node:path";
import { build, type Plugin, type Rolldown } from "vite";

/** Opciones de `classicScript`. */
export interface ClassicScriptOptions {
  /** La entrada en TypeScript, relativa a la raíz de Vite (por ejemplo `src/comun.ts`). */
  entry: string;
  /** Dónde queda el script en la salida, relativo a su raíz (por ejemplo `comun.js`). */
  fileName: string;
}

/**
 * Compila `entry` a un script clásico (IIFE, sin `import` ni `export`) y lo deja en la salida como `fileName`, con un
 * nombre fijo.
 *
 * Vite solo empaqueta los `<script type="module">`, que se ejecutan recién al terminar de leer la página. Las páginas
 * de Felia necesitan `comun.js` antes que sus scripts inline clásicos, así que lo siguen cargando con un
 * `<script src="/comun.js">` normal, en el mismo lugar del <head>, y este plugin genera ese archivo desde TypeScript.
 *
 * @param options la entrada y el nombre del archivo de salida.
 * @returns el plugin de Vite, activo solo en `vite build`.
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
