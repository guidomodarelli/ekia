// @vitest-environment node
/**
 * The component library's boundary (AGENTS.md, «Librería de componentes»): ReUI's code (`web/src/ui/reui/`, installed
 * with the shadcn CLI) and the libraries under it (Radix, Sonner), like the Markdown renderer (`react-markdown` and its
 * `remark-`/`rehype-` plugins), are imported only by Reloop's shared components in `web/src/ui/`. The pages use those shared components, so a fix in a shared one reaches every page.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WEB_SOURCES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "src");
const SHARED_COMPONENTS = path.join(WEB_SOURCES, "ui");

/** What only the shared components may import. */
const LIBRARY_IMPORTS: RegExp[] = [
  /\/ui\/reui\//,
  /^@\/ui\/reui\//,
  /^radix-ui$/,
  /^@ui-sdk\//,
  /^@radix-ui\//,
  /^sonner$/,
  // the Markdown renderer: its safe setup (no raw HTML, only http/https/mailto links, no images) lives in ui/markdown.tsx
  /^react-markdown$/,
  /^remark-/,
  /^rehype-/,
];

function sourceFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/**
 * The imports of `web/src` outside `web/src/ui/` that reach the component library directly.
 *
 * @returns one message per offending import.
 */
function importsPastTheBoundary(): string[] {
  return sourceFiles(WEB_SOURCES)
    .filter((file) => !file.startsWith(SHARED_COMPONENTS + path.sep))
    .flatMap((file) => {
      const relative = path.relative(WEB_SOURCES, file).replaceAll("\\", "/");
      const specifiers = [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map(
        (match) => match[1] ?? "",
      );
      return specifiers
        .filter((specifier) => LIBRARY_IMPORTS.some((pattern) => pattern.test(specifier)))
        .map(
          (specifier) =>
            `ERROR: web/src/${relative} importa «${specifier}» directo. POR QUÉ: ReUI (y Radix y Sonner debajo) y el ` +
            "lector de Markdown se usan solo dentro de los componentes compartidos de web/src/ui/, así un arreglo en " +
            "el compartido llega a todas las páginas. CÓMO: usá el componente compartido de web/src/ui/ (Button, " +
            "Dialog, Menu, notify, Markdown…) o, " +
            "si no existe, crealo ahí sobre el de ui/reui/ y usalo desde la página.",
        );
    });
}

describe("the component library's boundary", () => {
  it("only web/src/ui/ imports ReUI, Radix or Sonner", () => {
    expect(importsPastTheBoundary()).toEqual([]);
  });
});
