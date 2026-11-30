// @vitest-environment node
/**
 * The ReUI components (shadcn's `radix-nova` style) mark their states with Tailwind variants like `data-active:`,
 * `data-checked:`, `data-open:` and `group-data-horizontal/tabs:`. Radix does not set `data-active` nor
 * `data-checked`: it sets `data-state="active"`, `data-state="checked"`, `data-orientation="horizontal"`. shadcn maps
 * one to the other with `@custom-variant`s (its `tailwind.css`); without them the current tab has no line, a checked
 * box is not filled and the dialogs do not animate. This compiles Reloop's real theme (`web/src/ui/theme.css`) with
 * Tailwind and checks what each variant matches, and that every color class the app writes names a color the theme
 * has.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

const RELOOP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const THEME_FILE = path.join(RELOOP_DIR, "web", "src", "ui", "theme.css");

/**
 * The stylesheet a package hands to CSS (`exports["."].style`, what Tailwind's own resolver reads).
 *
 * @param name the package.
 * @returns its CSS file.
 */
function packageStylesheet(name: string): string {
  const packageDir = path.join(RELOOP_DIR, "node_modules", name);
  const manifest = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")) as {
    exports?: { ".": { style?: string } };
  };
  const style = manifest.exports?.["."].style;
  if (!style) throw new Error(`theme-variants: ${name} no exporta una hoja de estilos (exports["."].style)`);
  return path.join(packageDir, style);
}

/** Resolves the theme's `@import`s («tailwindcss», «tw-animate-css») from Reloop's own packages. */
async function loadStylesheet(id: string, base: string) {
  const file = id.startsWith(".") ? path.resolve(base, id) : packageStylesheet(id);
  return { path: file, base: path.dirname(file), content: readFileSync(file, "utf8") };
}

/**
 * The CSS Tailwind writes for some classes with Reloop's theme.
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
  it("never follows the system's dark mode: Reloop has only the light tokens", async () => {
    const css = await cssFor(["dark:bg-input/30"]);
    const problems = css.includes("prefers-color-scheme")
      ? [
          "ERROR: dark: de los componentes de ReUI se aplica con el modo oscuro del sistema. POR QUÉ: Reloop no tiene " +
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
const SOURCE_DIRS = ["app", "ui"].map((dir) => path.join(RELOOP_DIR, "web", "src", dir));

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
          found.set(match[0], path.relative(path.join(RELOOP_DIR, "web", "src"), path.join(dir, file)));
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

/** The colors the theme itself defines (`--color-<name>` in theme.css): ReUI's tokens, nothing of Tailwind's palette. */
function themeColors(): Set<string> {
  const theme = readFileSync(THEME_FILE, "utf8");
  return new Set([...theme.matchAll(/--color-([a-z0-9-]+):/g)].map((match) => match[1]!));
}

/** The app's own code (`app/`, `ui/` but not ReUI's `ui/reui/`), `.ts` and `.tsx`: where its classes are written. */
function appSourceFiles(): { file: string; text: string }[] {
  const files: { file: string; text: string }[] = [];
  for (const dir of SOURCE_DIRS)
    for (const file of readdirSync(dir, { recursive: true }) as string[])
      if (/\.tsx?$/.test(file) && !file.split(/[\\/]/).includes("reui"))
        files.push({
          file: path.relative(path.join(RELOOP_DIR, "web", "src"), path.join(dir, file)),
          text: readFileSync(path.join(dir, file), "utf8"),
        });
  return files;
}

/**
 * The rule Tailwind wrote for one class (`.bg-primary\/10 { … }`), out of the whole stylesheet `build()` returns (which
 * also carries the theme's variables).
 *
 * @param css what `compiler.build([className])` returned.
 * @param className the class.
 * @returns the rule's text, or "" if the class writes none.
 */
function utilityRule(css: string, className: string): string {
  const selector = "." + className.replace(/[/:.[\]#%()]/g, (character) => `\\${character}`) + " {";
  const start = css.indexOf(selector);
  if (start === -1) return "";
  let depth = 0;
  for (let index = css.indexOf("{", start); index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    else if (css[index] === "}" && --depth === 0) return css.slice(start, index + 1);
  }
  return css.slice(start);
}

/** A color written by hand inside a class (`bg-[#fff]`, `border-[#e4e3ee]`). */
const HAND_COLOR_CLASS =
  /(?<![\w-])(?:bg|text|border(?:-[trblxy])?|ring|fill|stroke|from|via|to|outline|decoration|shadow)-\[#[0-9a-fA-F]{3,8}\]/g;

describe("the app's colors", () => {
  it("come only from ReUI's tokens in the theme (no bg-white, no Tailwind palette, no color by hand)", async () => {
    const compiler = await compile(readFileSync(THEME_FILE, "utf8"), {
      base: path.dirname(THEME_FILE),
      loadStylesheet,
    });
    const own = themeColors();
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const { file, text } of appSourceFiles()) {
      for (const match of text.matchAll(COLOR_CLASS)) {
        if (seen.has(match[0]) || PROPERTY_NAMES.has(match[0])) continue;
        seen.add(match[0]);
        const foreign = [...utilityRule(compiler.build([match[0]]), match[0]).matchAll(/var\(--color-([a-z0-9-]+)/g)]
          .map((found) => found[1]!)
          .filter((name) => !own.has(name));
        if (foreign.length)
          problems.push(
            `ERROR: ${match[0]} (web/src/${file}) usa un color que no es un token de ReUI (--color-${foreign[0]}). ` +
              "POR QUÉ: Reloop sigue el tema de ReUI tal cual (Guido, 29/11/2026): un color de la paleta de Tailwind " +
              "o bg-white/text-white no sigue el tema ni el modo oscuro del escenario. CÓMO: usá el token de ReUI " +
              "de web/src/ui/theme.css (bg-background, text-foreground, text-muted-foreground, border-border, " +
              "bg-primary, bg-muted, warning, success, destructive, info…).",
          );
      }
      for (const match of text.matchAll(HAND_COLOR_CLASS))
        problems.push(
          `ERROR: ${match[0]} (web/src/${file}) escribe un color a mano. POR QUÉ: Reloop usa solo los tokens de ReUI. ` +
            "CÓMO: reemplazalo por el token de web/src/ui/theme.css que corresponda.",
        );
    }
    expect(problems).toEqual([]);
  });
});
