import path from "node:path";
import type { Plugin } from "vite";

/**
 * Resolves the packages (`solid-js`, `@tanstack/solid-router`…) that sources outside `felia/` import, from
 * `felia/node_modules`.
 *
 * `felia.py sandbox` and the integration tests build a copy of `web/` in a temporary folder (`FELIA_WEB_DIR`). Node
 * looks for packages walking up from the importing file, so from that copy it never reaches `felia/node_modules`. This
 * plugin resolves them as if the import were in `felia/` (the same packages, the same versions of `bun.lock`).
 *
 * @param feliaDir the `felia/` folder, the one with `node_modules`.
 * @returns the Vite plugin (it does nothing for files inside `felia/`).
 */
export function resolveFromFelia(feliaDir: string): Plugin {
  const anchor = path.join(feliaDir, "package.json");
  const insideFelia = (file: string) => !path.relative(feliaDir, file).startsWith("..");
  return {
    name: "felia:resolve-from-felia",
    enforce: "pre",
    async resolveId(source, importer, options) {
      const isBareImport = !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("\0");
      if (!importer || !isBareImport || path.isAbsolute(source) || insideFelia(importer)) return null;
      return this.resolve(source, anchor, { ...options, skipSelf: true });
    },
  };
}
