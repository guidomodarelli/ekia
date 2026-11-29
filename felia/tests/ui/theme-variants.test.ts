// @vitest-environment node
/**
 * The ReUI components (shadcn's `radix-nova` style) mark their states with Tailwind variants like `data-active:`,
 * `data-checked:`, `data-open:` and `group-data-horizontal/tabs:`. Radix does not set `data-active` nor
 * `data-checked`: it sets `data-state="active"`, `data-state="checked"`, `data-orientation="horizontal"`. shadcn maps
 * one to the other with `@custom-variant`s (its `tailwind.css`); without them the current tab has no line, a checked
 * box is not filled and the dialogs do not animate. This compiles Felia's real theme (`web/src/ui/theme.css`) with
 * Tailwind and checks what each variant matches.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

const FELIA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const THEME_FILE = path.join(FELIA_DIR, "web", "src", "ui", "theme.css");

/**
 * The stylesheet a package hands to CSS (`exports["."].style`, what Tailwind's own resolver reads).
 *
 * @param name the package.
 * @returns its CSS file.
 */
function packageStylesheet(name: string): string {
  const packageDir = path.join(FELIA_DIR, "node_modules", name);
  const manifest = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")) as {
    exports?: { ".": { style?: string } };
  };
  const style = manifest.exports?.["."].style;
  if (!style) throw new Error(`theme-variants: ${name} no exporta una hoja de estilos (exports["."].style)`);
  return path.join(packageDir, style);
}

/** Resolves the theme's `@import`s («tailwindcss», «tw-animate-css») from Felia's own packages. */
async function loadStylesheet(id: string, base: string) {
  const file = id.startsWith(".") ? path.resolve(base, id) : packageStylesheet(id);
  return { path: file, base: path.dirname(file), content: readFileSync(file, "utf8") };
}

/**
 * The CSS Tailwind writes for some classes with Felia's theme.
 *
 * @param classes the classes, as a component would use them.
 * @returns the generated CSS.
 */
async function cssFor(classes: string[]): Promise<string> {
  const compiler = await compile(readFileSync(THEME_FILE, "utf8"), {
    base: path.dirname(THEME_FILE),
    loadStylesheet,
  });
  return compiler.build(classes);
}

describe("the theme's dark variant", () => {
  it("never follows the system's dark mode: Felia has only the light tokens", async () => {
    const css = await cssFor(["dark:bg-input/30"]);
    const problems = css.includes("prefers-color-scheme")
      ? [
          "ERROR: dark: de los componentes de ReUI se aplica con el modo oscuro del sistema. POR QUÉ: Felia no tiene " +
            "modo oscuro (solo tokens claros): en una compu o un iPhone en modo oscuro los campos se ven grises y la " +
            "pestaña actual pierde su marca. CÓMO: en web/src/ui/theme.css, @custom-variant dark (&:where(.dark, " +
            ".dark *)); (como shadcn), y nunca pongas la clase .dark.",
        ]
      : [];
    expect(problems).toEqual([]);
  });
});

describe("the theme's state variants", () => {
  it.each([
    ["data-active:text-ink", '[data-state="active"]'],
    ["data-checked:bg-brand", '[data-state="checked"]'],
    ["data-unchecked:bg-line", '[data-state="unchecked"]'],
    ["data-open:opacity-100", '[data-state="open"]'],
    ["data-closed:opacity-0", '[data-state="closed"]'],
    ["group-data-horizontal/tabs:h-8", '[data-orientation="horizontal"]'],
    ["group-data-vertical/tabs:w-full", '[data-orientation="vertical"]'],
  ])("%s matches Radix's %s", async (className, radixSelector) => {
    const css = await cssFor([className]);
    const problems = css.includes(radixSelector)
      ? []
      : [
          `ERROR: ${className} no se aplica a lo que marca Radix (${radixSelector}). POR QUÉ: los componentes de ` +
            "ReUI marcan sus estados con estas variantes y Radix pone data-state/data-orientation: sin el mapeo, la " +
            "pestaña actual no se marca, un checkbox no se llena y los diálogos no se animan. CÓMO: definí la " +
            "variante con @custom-variant en web/src/ui/theme.css (las de shadcn: data-open, data-closed, " +
            "data-checked, data-unchecked, data-selected, data-disabled, data-active, data-horizontal, data-vertical).",
        ];
    expect(problems).toEqual([]);
  });
});
