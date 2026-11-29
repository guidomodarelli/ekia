/**
 * Check of Felia's typography rule: Shrikhand (the display font) only goes on titles and headings (h1–h6 and their
 * class-based equivalents: page, section, card and dialog titles, and the logo). Everything else, including words
 * highlighted inside a text, numbers, buttons and labels, uses Bricolage Grotesque.
 *
 * - A CSS rule that applies Shrikhand (directly or through `var(--est-serif)`) must not target a text-level element
 *   by its tag (`.parte .d em`, `.cf .est b`, `.slate p`…): those are words inside running text, not headings.
 * - The generic utility classes `font-serif` (tw.css) and `serif` (lite.html) only go on `<h1>`–`<h6>`.
 *
 * Reads the `.html` files of `felia/web`, the `.css` and `.tsx` files of `felia/web/src` (the Solid app) and the `.css`
 * and `.js` files of `felia/web/public` (the scripts carry CSS in
 * template strings). Runs in Node: it reads files from disk and needs no window.
 *
 * @vitest-environment node
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FELIA_ROOT = fileURLToPath(new URL("..", import.meta.url));
const WEB_ROOT = join(FELIA_ROOT, "web");

/** Declarations that put the display font on an element. */
const DISPLAY_FONT_PATTERN = /Shrikhand|var\(--est-serif\)/;
/** Tags of running text: a display-font rule whose subject is one of these is a highlight or a control, never a title. */
const TEXT_LEVEL_TAGS = new Set([
  "em",
  "i",
  "b",
  "strong",
  "span",
  "p",
  "small",
  "a",
  "button",
  "label",
  "li",
  "td",
  "th",
  "mark",
  "code",
  "q",
  "cite",
  "sup",
  "sub",
  "input",
  "textarea",
  "select",
  "option",
]);
/** Utility classes that only set the display font. */
const DISPLAY_FONT_CLASSES = ["font-serif", "serif"];
const HOW_TO_FIX_RULE =
  "POR QUÉ: Shrikhand es la letra de títulos y encabezados; una palabra suelta en Shrikhand en medio de Bricolage " +
  "Grotesque se ve como un error (Guido, 28/11/2026). CÓMO: dejá la familia del texto y marcá el destacado con peso " +
  "(600–700) y el color de acento (#6c58e6, o su color semántico si ya tiene uno); si de verdad es un título, usá un " +
  "h1–h6 o una clase de título (como `.ek-or-title`) en vez de seleccionar la etiqueta de texto.";
const HOW_TO_FIX_CLASS =
  "POR QUÉ: Shrikhand va solo en títulos y encabezados. CÓMO: usá un <h1>–<h6> si es un título, o sacá la clase y " +
  "dejá el texto en Bricolage Grotesque.";

/** The source files to scan, as paths from `felia/` with `/`. */
function sourceFiles(): string[] {
  const pages = readdirSync(WEB_ROOT)
    .filter((name) => name.endsWith(".html"))
    .map((name) => join(WEB_ROOT, name));
  const publicDir = join(WEB_ROOT, "public");
  const assets = readdirSync(publicDir)
    .filter((name) => /\.(css|js)$/.test(name))
    .map((name) => join(publicDir, name));
  // the Solid app: its components (`class="..."` in JSX) and their CSS modules
  const appFiles = readdirSync(join(WEB_ROOT, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(css|tsx)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
  return [...pages, ...assets, ...appFiles].map((file) => relative(FELIA_ROOT, file).replaceAll("\\", "/"));
}

const lineOf = (text: string, index: number): number => text.slice(0, index).split("\n").length;

/** The tag of the last compound of a selector (`.parte .d em` → `em`, `.cf h3` → `h3`, `.big` → ``). */
function subjectTag(selector: string): string {
  const lastCompound =
    selector
      .trim()
      .split(/[\s>+~]+/)
      .pop() ?? "";
  return (/^[a-z][a-z0-9]*/i.exec(lastCompound)?.[0] ?? "").toLowerCase();
}

/**
 * Messages for the display-font rules of one file that target running text.
 *
 * @param file path from `felia/`, for the message.
 * @param text the file's content.
 */
export function findDisplayFontOnText(file: string, text: string): string[] {
  const messages: string[] = [];
  for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [whole, rawSelectors = "", declarations = ""] = rule;
    if (!DISPLAY_FONT_PATTERN.test(declarations)) continue;
    // what comes before the selector in the same match (`<style>`, a comment, the end of a declaration) is not part of it
    const selectors = rawSelectors.replace(/^[\s\S]*(<style[^>]*>|\*\/|;)/, "");
    for (const selector of selectors.split(",")) {
      if (!TEXT_LEVEL_TAGS.has(subjectTag(selector))) continue;
      const line = lineOf(text, rule.index + whole.lastIndexOf(selector.trim()));
      messages.push(
        `ERROR: felia/${file}:${line} pone Shrikhand sobre texto corrido en «${selector.trim()}». ${HOW_TO_FIX_RULE}`,
      );
    }
  }
  return messages;
}

/**
 * Messages for the elements of one file that carry `font-serif` or `serif` without being a heading.
 *
 * @param file path from `felia/`, for the message.
 * @param text the file's content.
 */
export function findDisplayClassOffHeadings(file: string, text: string): string[] {
  const messages: string[] = [];
  for (const element of text.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bclass="([^"]*)"/gi)) {
    const [, tag = "", classAttribute = ""] = element;
    const classes = classAttribute.split(/\s+/);
    if (!DISPLAY_FONT_CLASSES.some((name) => classes.includes(name)) || /^h[1-6]$/i.test(tag)) continue;
    messages.push(
      `ERROR: felia/${file}:${lineOf(text, element.index)} usa Shrikhand (clase font-serif o serif) en un <${tag}>. ${HOW_TO_FIX_CLASS}`,
    );
  }
  return messages;
}

describe("Shrikhand only on titles and headings", () => {
  it("flags a highlighted word in Shrikhand with file, line and the ERROR/POR QUÉ/CÓMO format", () => {
    const messages = findDisplayFontOnText(
      "web/x.html",
      "<style>\n  .parte .d em{font-family:Shrikhand,Georgia,serif}\n</style>",
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/^ERROR: felia\/web\/x\.html:2 .*«\.parte \.d em».*POR QUÉ: .*CÓMO: /);
  });

  it("lets headings and title classes keep Shrikhand", () => {
    expect(findDisplayFontOnText("web/x.html", ".cf h3,.ek-or .ek-or-title{font-family:var(--est-serif)}")).toEqual([]);
    expect(findDisplayFontOnText("web/x.html", ".cf .est b{font-weight:700}")).toEqual([]);
    expect(findDisplayClassOffHeadings("web/x.html", '<h2 class="font-serif text-3xl">')).toEqual([]);
    expect(findDisplayClassOffHeadings("web/x.html", '<div class="big font-serif">')).toHaveLength(1);
  });

  it("no page, style or script puts Shrikhand on running text", () => {
    const files = sourceFiles();
    expect(files).toEqual(
      expect.arrayContaining([
        "web/src/app/routes/preproduction/preproduction.module.css",
        "web/src/app/routes/scale/scale.module.css",
        "web/src/app/routes/studio/studio.module.css",
        "web/public/tw.css",
        "web/src/app/routes/video/header/editable-title.tsx",
        "web/src/app/routes/video/comments/comment-list.tsx",
      ]),
    );
    const messages = files.flatMap((file) => {
      const text = readFileSync(join(FELIA_ROOT, file), "utf8");
      return [...findDisplayFontOnText(file, text), ...findDisplayClassOffHeadings(file, text)];
    });
    expect(messages).toEqual([]);
  });
});
