// @vitest-environment node
/**
 * The ReUI components (shadcn's `radix-nova` style) mark their states with Tailwind variants like `data-active:`,
 * `data-checked:`, `data-open:` and `group-data-horizontal/tabs:`. Radix does not set `data-active` nor
 * `data-checked`: it sets `data-state="active"`, `data-state="checked"`, `data-orientation="horizontal"`. shadcn maps
 * one to the other with `@custom-variant`s (its `tailwind.css`); without them the current tab has no line, a checked
 * box is not filled and the dialogs do not animate. This compiles Felia's real theme (`web/src/ui/theme.css`) with
 * Tailwind and checks what each variant matches, and that every color class the app writes names a color the theme
 * has.
 */
import { readFileSync, readdirSync } from "node:fs";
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
    ["data-active:text-foreground", '[data-state="active"]'],
    ["data-checked:bg-primary", '[data-state="checked"]'],
    ["data-unchecked:bg-input", '[data-state="unchecked"]'],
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

/** Where the app's own components live (ReUI's code, `ui/reui/`, keeps its own names). */
const SOURCE_DIRS = ["app", "ui"].map((dir) => path.join(FELIA_DIR, "web", "src", dir));

/**
 * A color utility as a component writes it (`bg-stage`, `hover:text-on-stage-mute`, `border-line/60`): the prefix and
 * a name, not a fragment a template completes (`border-t-`) nor a CSS property inside an arbitrary value
 * (`[transition-property:border-color]`).
 */
const COLOR_CLASS =
  /(?<![\w\-[])(?:bg|text|border(?:-[trblxy])?|outline|ring|fill|stroke|from|via|to|decoration|caret|accent|divide|placeholder)-[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\/\d+)?(?![\w\-\]:(])/g;

/** SVG and CSS properties that look like a class (in a drawn shape's attributes, an inline SVG cursor). */
const PROPERTY_NAMES = new Set(["stroke-width", "stroke-linecap", "stroke-linejoin"]);

/**
 * Each color class of the app's `.tsx` files, with the first file that uses it.
 *
 * @returns class → file, relative to `web/src`.
 */
function colorClassesInSources(): Map<string, string> {
  const found = new Map<string, string>();
  for (const dir of SOURCE_DIRS) {
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter(
      (file) => file.endsWith(".tsx") && !file.split(/[\\/]/).includes("reui"),
    );
    for (const file of files) {
      const text = readFileSync(path.join(dir, file), "utf8");
      for (const match of text.matchAll(COLOR_CLASS)) {
        if (!found.has(match[0]) && !PROPERTY_NAMES.has(match[0]))
          found.set(match[0], path.relative(path.join(FELIA_DIR, "web", "src"), path.join(dir, file)));
      }
    }
  }
  return found;
}

describe("the theme's colors", () => {
  it("has every color the app's classes name (a renamed or removed token leaves no class without color)", async () => {
    const compiler = await compile(readFileSync(THEME_FILE, "utf8"), {
      base: path.dirname(THEME_FILE),
      loadStylesheet,
    });
    // build() adds to what it already wrote: a class that adds nothing is one Tailwind does not know
    let written = compiler.build([]);
    const problems: string[] = [];
    for (const [className, file] of colorClassesInSources()) {
      const next = compiler.build([className]);
      if (next === written)
        problems.push(
          `ERROR: ${className} (web/src/${file}) no genera ningún estilo. POR QUÉ: Tailwind ignora en silencio una ` +
            "clase con un color que el tema no tiene (un token renombrado o borrado): el fondo o el texto queda sin " +
            "color. CÓMO: usá un token de web/src/ui/theme.css (--color-*, por ejemplo bg-stage o text-on-stage) o " +
            "sumalo ahí.",
        );
      written = next;
    }
    expect(problems).toEqual([]);
  });
});

/** A color utility's prefix (`bg-`, `border-l-`…), to read the token it names. */
const COLOR_PREFIX =
  /^(?:bg|text|border(?:-[trblxy])?|outline|ring|fill|stroke|from|via|to|decoration|caret|accent|divide|placeholder)-/;

/**
 * Felia's old palette: in `theme.css` only as temporary aliases of ReUI's tokens, while each area of pages moves to
 * ReUI's names.
 */
const OLD_PALETTE = /^(?:ink|paper|line|brand|chip|record|gold|stage|on-stage|status|kind)(?:-|\/|$)/;

describe("the shared components' colors", () => {
  it("use ReUI's tokens only, never Felia's old palette", () => {
    const sharedDir = path.join(FELIA_DIR, "web", "src", "ui");
    const files = readdirSync(sharedDir).filter((file) => file.endsWith(".tsx"));
    const problems: string[] = [];
    for (const file of files) {
      const text = readFileSync(path.join(sharedDir, file), "utf8");
      for (const match of text.matchAll(COLOR_CLASS)) {
        const token = match[0].replace(COLOR_PREFIX, "");
        if (OLD_PALETTE.test(token))
          problems.push(
            `ERROR: ${match[0]} (web/src/ui/${file}) usa la paleta vieja de Felia. POR QUÉ: los componentes ` +
              "compartidos son ReUI tal cual y la paleta vieja es solo un alias temporal en theme.css: un componente " +
              "que la usa vuelve a sobreescribir el look de ReUI y se rompe cuando se borren los alias. CÓMO: usá el " +
              "token de ReUI (text-foreground, text-muted-foreground, border-border, bg-primary, bg-warning…) o, " +
              "mejor, sacá la clase y dejá el estilo de ReUI.",
          );
      }
    }
    expect(problems).toEqual([]);
  });
});
