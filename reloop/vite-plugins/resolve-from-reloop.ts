import path from "node:path";
import type { Plugin } from "vite";

/** The packages Reloop's stylesheets `@import` (`web/src/ui/theme.css`). */
export const CSS_PACKAGES = ["tailwindcss", "tw-animate-css"] as const;

/**
 * Resolves the packages (`react`, `@tanstack/react-router`…) that sources outside `reloop/` import, from
 * `reloop/node_modules`.
 *
 * `reloop.py sandbox` and the integration tests build a copy of `web/` in a temporary folder (`RELOOP_WEB_DIR`). Node
 * looks for packages walking up from the importing file, so from that copy it never reaches `reloop/node_modules`. This
 * plugin resolves them as if the import were in `reloop/` (the same packages, the same versions of `bun.lock`).
 *
 * The packages a stylesheet imports (`@import "tw-animate-css"` in `web/src/ui/theme.css`) do not go through
 * `resolveId`: Tailwind resolves them with Vite's CSS resolver, which only applies `resolve.alias`. Those go as aliases
 * to their folder in `reloop/node_modules` ({@link CSS_PACKAGES}).
 *
 * @param reloopDir the `reloop/` folder, the one with `node_modules`.
 * @returns the Vite plugin (it does nothing for files inside `reloop/`).
 */
export function resolveFromReloop(reloopDir: string): Plugin {
  const anchor = path.join(reloopDir, "package.json");
  const insideReloop = (file: string) => !path.relative(reloopDir, file).startsWith("..");
  return {
    name: "reloop:resolve-from-reloop",
    enforce: "pre",
    config: () => ({
      resolve: {
        alias: CSS_PACKAGES.map((name) => ({
          find: new RegExp(`^${name}$`),
          replacement: path.join(reloopDir, "node_modules", name),
        })),
      },
    }),
    async resolveId(source, importer, options) {
      const isBareImport = !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("\0");
      if (!importer || !isBareImport || path.isAbsolute(source) || insideReloop(importer)) return null;
      return this.resolve(source, anchor, { ...options, skipSelf: true });
    },
  };
}
