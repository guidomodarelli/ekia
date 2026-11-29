import path from "node:path";
import type { Plugin } from "vite";

/** The packages Felia's stylesheets `@import` (`web/src/ui/theme.css`). */
export const CSS_PACKAGES = ["tailwindcss", "tw-animate-css"] as const;

/**
 * Resolves the packages (`react`, `@tanstack/react-router`…) that sources outside `felia/` import, from
 * `felia/node_modules`.
 *
 * `felia.py sandbox` and the integration tests build a copy of `web/` in a temporary folder (`FELIA_WEB_DIR`). Node
 * looks for packages walking up from the importing file, so from that copy it never reaches `felia/node_modules`. This
 * plugin resolves them as if the import were in `felia/` (the same packages, the same versions of `bun.lock`).
 *
 * The packages a stylesheet imports (`@import "tw-animate-css"` in `web/src/ui/theme.css`) do not go through
 * `resolveId`: Tailwind resolves them with Vite's CSS resolver, which only applies `resolve.alias`. Those go as aliases
 * to their folder in `felia/node_modules` ({@link CSS_PACKAGES}).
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
    config: () => ({
      resolve: {
        alias: CSS_PACKAGES.map((name) => ({
          find: new RegExp(`^${name}$`),
          replacement: path.join(feliaDir, "node_modules", name),
        })),
      },
    }),
    async resolveId(source, importer, options) {
      const isBareImport = !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("\0");
      if (!importer || !isBareImport || path.isAbsolute(source) || insideFelia(importer)) return null;
      return this.resolve(source, anchor, { ...options, skipSelf: true });
    },
  };
}
