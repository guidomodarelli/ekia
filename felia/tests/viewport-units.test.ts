/**
 * Check of the «Chromium y WebKit» rule of `AGENTS.md` about the viewport height in Felia's sources.
 *
 * - `svh` for the height of pages, sections and scroll containers tied to the screen.
 * - `dvh` only in the layers that take the whole phone screen (`FULL_SCREEN_LAYERS`).
 * - No bare `vh`: it is only allowed as a fallback right before the same property with `svh` or `dvh`
 *   (`height:100vh;height:100dvh`).
 *
 * Reads the `.html` files of `felia/web`, the `.css` and `.js` files of `felia/web/public` and the `.ts`, `.tsx` and
 * `.css` files of `felia/web/src` (the app's components and what is left of their `.module.css`). In components and pages
 * it also reads Tailwind's height classes without a number (`h-dvh`, `min-h-screen`), which carry the unit inside.
 * Runs in Node and not in jsdom: it reads files from disk and needs no window.
 *
 * @vitest-environment node
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FELIA_ROOT = fileURLToPath(new URL("..", import.meta.url));
const WEB_ROOT = join(FELIA_ROOT, "web");
const THIS_TEST = "felia/tests/viewport-units.test.ts";

/** A full-screen layer on the phone: the only kind that may use `dvh`, with the reason. */
interface FullScreenLayer {
  /** Path from `felia/`, with `/`. */
  file: string;
  /** The selector exactly as written before the `{` or, in a component (`.ts`, `.tsx`), the Tailwind class (`h-dvh`). */
  selector: string;
  reason: string;
}

/** The layers that follow the real screen height while Safari shows or hides its bars. */
const FULL_SCREEN_LAYERS: readonly FullScreenLayer[] = [
  {
    file: "web/src/app/routes/lite/reel-page.tsx",
    selector: "h-dvh",
    reason: "revisar un video en el iPhone: video y controles en exactamente una pantalla, sin scroll",
  },
  {
    file: "web/src/app/routes/video/player/player.module.css",
    selector: ".player:fullscreen",
    reason: "el reproductor de la página del video en la pantalla completa del navegador",
  },
  {
    file: "web/src/app/routes/video/player/player.module.css",
    selector: ".player:-webkit-full-screen",
    reason: "la pantalla completa del navegador con el prefijo de WebKit",
  },
  {
    file: "web/src/app/routes/video/player/player.module.css",
    selector: ".player:global(.ventana-completa)",
    reason: "«Llenar la ventana»: el reproductor fijo sobre toda la ventana",
  },
];

/** A height unit use that breaks the rule. */
interface Violation {
  line: number;
  message: string;
}

/** Replaces the `/* … *\/` comments with spaces of the same length, so indexes and lines do not shift. */
function blankComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

/** The line number (from 1) of the character at `index`. */
function lineAt(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

/** The bounds of the CSS declaration that contains `index`: from after `;`, `{` or `"` to before `;`, `}` or `"`. */
function declarationAround(text: string, index: number): { start: number; end: number } {
  const start = Math.max(text.lastIndexOf(";", index), text.lastIndexOf("{", index), text.lastIndexOf('"', index)) + 1;
  const ends = [";", "}", '"', "\n"].map((delimiter) => text.indexOf(delimiter, index)).filter((found) => found >= 0);
  return { start, end: ends.length > 0 ? Math.min(...ends) : text.length };
}

/** The property name of a declaration (`height` in ` height:100vh`), or `""` if it does not look like one. */
function propertyOf(declaration: string): string {
  const match = /^\s*([a-z-]+)\s*:/i.exec(declaration);
  return match?.[1]?.toLowerCase() ?? "";
}

/** Is the `vh` at `index` a fallback, that is, does the next declaration repeat the property with `svh` or `dvh`? */
function isFallback(text: string, index: number): boolean {
  const { start, end } = declarationAround(text, index);
  if (text[end] !== ";") return false;
  const property = propertyOf(text.slice(start, end));
  if (property === "") return false;
  // the next declaration may start on the next line (the formatted .module.css of the Solid app)
  const nextStart = end + 1 + (/^\s*/.exec(text.slice(end + 1))?.[0].length ?? 0);
  const next = declarationAround(text, nextStart);
  const nextDeclaration = text.slice(end + 1, next.end);
  return propertyOf(nextDeclaration) === property && /\d(?:svh|dvh)\b/.test(nextDeclaration);
}

/** The selector of the CSS rule that contains `index`, or `undefined` if it is outside a rule (a `style=""`, a class). */
function selectorAround(text: string, index: number): string | undefined {
  const open = text.lastIndexOf("{", index);
  if (open < 0 || text.lastIndexOf("}", index) > open) return undefined;
  const before = text.slice(0, open);
  const selectorStart =
    Math.max(before.lastIndexOf("}"), before.lastIndexOf("{"), before.lastIndexOf(">"), before.lastIndexOf("`")) + 1;
  return before.slice(selectorStart).trim();
}

/** A component (`.ts`, `.tsx`): its styles are Tailwind classes, so a layer is named by its class, not a selector. */
const isComponent = (file: string): boolean => /\.tsx?$/.test(file);

/** The class (a token between spaces, quotes or backticks) that contains `index`, like `h-dvh` or `min-h-[100dvh]`. */
function classTokenAround(text: string, index: number): string {
  const delimiters = /[\s"'`]/;
  let start = index;
  while (start > 0 && !delimiters.test(text[start - 1] ?? "")) start--;
  let end = index;
  while (end < text.length && !delimiters.test(text[end] ?? "")) end++;
  return text.slice(start, end);
}

/** Tailwind's height classes without a number: `h-dvh`, `min-h-dvh`, `max-h-dvh` and `h-screen` (= `100vh`). */
const TAILWIND_VIEWPORT_CLASS = /(?<![\w-])(?:min-|max-)?h-(dvh|screen)(?![\w-])/g;

/**
 * Finds in a file's text the bare `vh` and the `dvh` outside `FULL_SCREEN_LAYERS`.
 *
 * @param file Path from `felia/`, with `/`, for the message and to match against the allowed layers.
 * @param source The file contents.
 */
export function findViewportViolations(file: string, source: string): Violation[] {
  const text = blankComments(source);
  const violations: Violation[] = [];
  const bareVh = (line: number, used: string, where: string): Violation => ({
    line,
    message:
      `ERROR: felia/${file}:${line} usa "${used}" suelto en «${where}». ` +
      "POR QUÉ: en Safari del iPhone vh mide la pantalla como si las barras del navegador estuvieran escondidas, así que con las barras a la vista el final de la página o del contenedor queda tapado o cortado. " +
      "CÓMO: usá svh (páginas, secciones y contenedores con scroll; en Tailwind, min-h-svh y no min-h-screen) o, si es una capa a pantalla completa en el celu, dvh; " +
      "si dejás vh, que sea solo respaldo seguido de la misma propiedad con la unidad nueva (height:100vh;height:100svh).",
  });
  const dvhOutsideLayer = (line: number, used: string, where: string): Violation => ({
    line,
    message:
      `ERROR: felia/${file}:${line} usa "${used}" en «${where}», que no es una capa a pantalla completa permitida. ` +
      "POR QUÉ: dvh cambia de alto cada vez que Safari muestra u oculta sus barras al hacer scroll, y la página o el contenedor saltan. " +
      `CÓMO: usá svh; si de verdad es una capa que ocupa toda la pantalla del celu, sumala a FULL_SCREEN_LAYERS en ${THIS_TEST} con su porqué.`,
  });
  const isAllowedLayer = (selector: string | undefined): boolean =>
    FULL_SCREEN_LAYERS.some((layer) => layer.file === file && layer.selector === selector);

  for (const match of text.matchAll(/(\d*\.?\d+)(dvh|vh)\b/g)) {
    const index = match.index;
    const unit = match[2];
    const line = lineAt(text, index);
    const { start, end } = declarationAround(text, index);
    const declaration = text.slice(start, end).trim();
    if (unit === "vh" && !isFallback(text, index)) violations.push(bareVh(line, match[0], declaration));
    if (unit === "dvh") {
      const selector = isComponent(file) ? classTokenAround(text, index) : selectorAround(text, index);
      if (!isAllowedLayer(selector)) violations.push(dvhOutsideLayer(line, match[0], selector ?? declaration));
    }
  }
  // the classes are used in components and pages; a .css (the compiled tw.css) defines them, with its own units
  const usesClasses = isComponent(file) || file.endsWith(".html");
  for (const match of usesClasses ? text.matchAll(TAILWIND_VIEWPORT_CLASS) : []) {
    const line = lineAt(text, match.index);
    if (match[1] === "screen") violations.push(bareVh(line, match[0], match[0]));
    else if (!(isComponent(file) && isAllowedLayer(match[0])))
      violations.push(dvhOutsideLayer(line, match[0], match[0]));
  }
  return violations;
}

/** The files of `directory` with one of these extensions, with their path from `felia/`. */
function listed(directory: string, extensions: readonly string[], recursive: boolean): string[] {
  return readdirSync(directory, { recursive, withFileTypes: true })
    .filter((entry) => entry.isFile() && extensions.some((extension) => entry.name.endsWith(extension)))
    .map((entry) => relative(FELIA_ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

/** Felia's source files that can carry styles, with their path from `felia/`. */
function sourceFiles(): string[] {
  return [
    ...listed(WEB_ROOT, [".html"], false),
    ...listed(join(WEB_ROOT, "public"), [".css", ".js"], true),
    ...listed(join(WEB_ROOT, "src"), [".ts", ".tsx", ".css"], true),
  ].sort();
}

describe("findViewportViolations", () => {
  it("marca un vh suelto con archivo, línea y el formato ERROR/POR QUÉ/CÓMO", () => {
    const violations = findViewportViolations(
      "web/x.html",
      "<style>\n  .a{color:red}\n  .b{min-height:100vh}\n</style>",
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.line).toBe(3);
    expect(violations[0]?.message).toMatch(/^ERROR: felia\/web\/x\.html:3 .*POR QUÉ: .*CÓMO: /);
  });

  it("acepta vh como respaldo de la misma propiedad con svh o dvh", () => {
    expect(findViewportViolations("web/x.html", ".b{height:100vh;height:100svh}")).toEqual([]);
    expect(findViewportViolations("web/x.html", ".b{height:100vh;min-height:100svh}")).toHaveLength(1);
  });

  it("marca vh en una clase de Tailwind o en un style inline", () => {
    expect(findViewportViolations("web/x.html", '<aside class="max-h-[calc(100vh-110px)]">')).toHaveLength(1);
    expect(findViewportViolations("web/x.html", '<ul style="max-height:60vh">')).toHaveLength(1);
  });

  it("acepta svh y dvh solo en las capas permitidas", () => {
    expect(findViewportViolations("web/x.html", ".b{min-height:calc(100svh - 57px)}")).toEqual([]);
    const player = "web/src/app/routes/video/player/player.module.css";
    expect(findViewportViolations(player, ".player:fullscreen {\n  height: 100vh;\n  height: 100dvh;\n}")).toEqual([]);
    const outside = findViewportViolations(player, ".home {\n  min-height: 100dvh;\n}");
    expect(outside).toHaveLength(1);
    expect(outside[0]?.message).toContain("«.home»");
  });

  it("marca las clases de Tailwind sin número (h-dvh, h-screen) en un componente", () => {
    const component = "web/src/app/routes/x/x-page.tsx";
    const dvh = findViewportViolations(component, '<div className="flex h-dvh flex-col">');
    expect(dvh).toHaveLength(1);
    expect(dvh[0]?.message).toContain("«h-dvh»");
    expect(findViewportViolations(component, '<main className="min-h-screen">')).toHaveLength(1);
    expect(findViewportViolations(component, '<main className="min-h-svh">')).toEqual([]);
  });

  it("acepta dvh en un componente solo con la clase de su capa permitida", () => {
    const reel = "web/src/app/routes/lite/reel-page.tsx";
    expect(findViewportViolations(reel, '<div className="flex h-dvh flex-col">')).toEqual([]);
    const other = findViewportViolations(reel, '<div className="min-h-[100dvh]">');
    expect(other).toHaveLength(1);
    expect(other[0]?.message).toContain("«min-h-[100dvh]»");
  });

  it("ignora las unidades dentro de comentarios", () => {
    expect(findViewportViolations("web/x.html", "/* antes era 100vh */ .b{height:100svh}")).toEqual([]);
  });
});

describe("unidades de alto en las fuentes de Felia", () => {
  const files = sourceFiles();

  it("encuentra las páginas y los estilos compartidos", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "web/src/app/routes/video/player/player.module.css",
        "web/src/app/routes/video/video-page.module.css",
        "web/public/tw.css",
        "web/src/app/routes/studio/studio.module.css",
        "web/src/app/routes/lite/reel-page.tsx",
      ]),
    );
  });

  it("no tienen vh sueltos ni dvh fuera de las capas a pantalla completa", () => {
    const messages = files.flatMap((file) =>
      findViewportViolations(file, readFileSync(join(FELIA_ROOT, file), "utf8")).map((violation) => violation.message),
    );
    expect(messages).toEqual([]);
  });

  it("cada capa permitida sigue existiendo y usa dvh", () => {
    const stale = FULL_SCREEN_LAYERS.filter((layer) => {
      const text = blankComments(readFileSync(join(FELIA_ROOT, layer.file), "utf8"));
      if (isComponent(layer.file))
        return ![...text.matchAll(/[^\s"'`]*dvh[^\s"'`]*/g)].some((match) => match[0] === layer.selector);
      return ![...text.matchAll(/\d(?:dvh)\b/g)].some((match) => selectorAround(text, match.index) === layer.selector);
    }).map(
      (layer) =>
        `ERROR: «${layer.selector}» de felia/${layer.file} está en FULL_SCREEN_LAYERS pero ya no usa dvh. ` +
        "POR QUÉ: una excepción vieja deja pasar un dvh nuevo sin revisar. " +
        `CÓMO: sacala de FULL_SCREEN_LAYERS en ${THIS_TEST}.`,
    );
    expect(stale).toEqual([]);
  });
});
