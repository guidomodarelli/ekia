/**
 * Chequeo de la regla «Chromium y WebKit» de `AGENTS.md` sobre el alto del viewport en las fuentes de Felia.
 *
 * - `svh` para el alto de páginas, secciones y contenedores con scroll atados a la pantalla.
 * - `dvh` solo en las capas que ocupan la pantalla entera en el celu (`FULL_SCREEN_LAYERS`).
 * - Nada de `vh` suelto: solo vale como respaldo justo antes de la misma propiedad con `svh` o `dvh`
 *   (`height:100vh;height:100dvh`).
 *
 * Lee los `.html` de `felia/web`, y los `.css` y `.js` de `felia/web/public` y `.ts` de `felia/web/src`.
 * Corre en Node y no en jsdom: lee archivos del disco y no necesita una ventana.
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

/** Una capa a pantalla completa en el celu: la única que puede usar `dvh`, con el porqué. */
interface FullScreenLayer {
  /** Ruta desde `felia/`, con `/`. */
  file: string;
  /** El selector tal cual está escrito antes de la `{`. */
  selector: string;
  reason: string;
}

/** Las capas que siguen el alto real de la pantalla mientras Safari muestra u oculta sus barras. */
const FULL_SCREEN_LAYERS: readonly FullScreenLayer[] = [
  {
    file: "web/lite.html",
    selector: ".fold",
    reason: "revisar un video en el iPhone: video y controles en exactamente una pantalla, sin scroll",
  },
  {
    file: "web/review.html",
    selector: "#pl:fullscreen,#pl.ventana-completa",
    reason: "el reproductor en pantalla completa (la nativa o la de respaldo con el botón)",
  },
  {
    file: "web/review.html",
    selector: "#pl.ventana-completa",
    reason: "pantalla completa de respaldo: el reproductor fijo sobre toda la ventana",
  },
  {
    file: "web/review.html",
    selector: "#pl:-webkit-full-screen",
    reason: "la pantalla completa nativa con el prefijo de WebKit",
  },
];

/** Un uso de unidad de alto que rompe la regla. */
interface Violation {
  line: number;
  message: string;
}

/** Cambia los comentarios `/* … *\/` por espacios del mismo largo, para no correr índices ni líneas. */
function blankComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

/** El número de línea (desde 1) del carácter en `index`. */
function lineAt(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

/** Los límites de la declaración CSS que contiene `index`: desde después de `;`, `{` o `"` hasta antes de `;`, `}` o `"`. */
function declarationAround(text: string, index: number): { start: number; end: number } {
  const start = Math.max(text.lastIndexOf(";", index), text.lastIndexOf("{", index), text.lastIndexOf('"', index)) + 1;
  const ends = [";", "}", '"', "\n"].map((delimiter) => text.indexOf(delimiter, index)).filter((found) => found >= 0);
  return { start, end: ends.length > 0 ? Math.min(...ends) : text.length };
}

/** El nombre de la propiedad de una declaración (`height` en ` height:100vh`), o `""` si no parece una. */
function propertyOf(declaration: string): string {
  const match = /^\s*([a-z-]+)\s*:/i.exec(declaration);
  return match?.[1]?.toLowerCase() ?? "";
}

/** ¿El `vh` de `index` es respaldo, o sea, la declaración siguiente repite la propiedad con `svh` o `dvh`? */
function isFallback(text: string, index: number): boolean {
  const { start, end } = declarationAround(text, index);
  if (text[end] !== ";") return false;
  const property = propertyOf(text.slice(start, end));
  if (property === "") return false;
  const next = declarationAround(text, end + 1);
  const nextDeclaration = text.slice(end + 1, next.end);
  return propertyOf(nextDeclaration) === property && /\d(?:svh|dvh)\b/.test(nextDeclaration);
}

/** El selector de la regla CSS que contiene `index`, o `undefined` si está fuera de una regla (un `style=""`, una clase). */
function selectorAround(text: string, index: number): string | undefined {
  const open = text.lastIndexOf("{", index);
  if (open < 0 || text.lastIndexOf("}", index) > open) return undefined;
  const before = text.slice(0, open);
  const selectorStart =
    Math.max(before.lastIndexOf("}"), before.lastIndexOf("{"), before.lastIndexOf(">"), before.lastIndexOf("`")) + 1;
  return before.slice(selectorStart).trim();
}

/**
 * Busca en el texto de un archivo los `vh` sueltos y los `dvh` fuera de `FULL_SCREEN_LAYERS`.
 *
 * @param file Ruta desde `felia/`, con `/`, para el mensaje y para cruzar con las capas permitidas.
 * @param source El contenido del archivo.
 */
export function findViewportViolations(file: string, source: string): Violation[] {
  const text = blankComments(source);
  const violations: Violation[] = [];
  for (const match of text.matchAll(/(\d*\.?\d+)(dvh|vh)\b/g)) {
    const index = match.index;
    const unit = match[2];
    const line = lineAt(text, index);
    const { start, end } = declarationAround(text, index);
    const declaration = text.slice(start, end).trim();
    const where = `felia/${file}:${line}`;
    if (unit === "vh" && !isFallback(text, index)) {
      violations.push({
        line,
        message:
          `ERROR: ${where} usa "${match[0]}" suelto en «${declaration}». ` +
          "POR QUÉ: en Safari del iPhone vh mide la pantalla como si las barras del navegador estuvieran escondidas, así que con las barras a la vista el final de la página o del contenedor queda tapado o cortado. " +
          "CÓMO: usá svh (páginas, secciones y contenedores con scroll) o, si es una capa a pantalla completa en el celu, dvh; " +
          "si dejás vh, que sea solo respaldo seguido de la misma propiedad con la unidad nueva (height:100vh;height:100svh).",
      });
    }
    if (unit === "dvh") {
      const selector = selectorAround(text, index);
      const allowed = FULL_SCREEN_LAYERS.some((layer) => layer.file === file && layer.selector === selector);
      if (!allowed) {
        violations.push({
          line,
          message:
            `ERROR: ${where} usa "${match[0]}" en «${selector ?? declaration}», que no es una capa a pantalla completa permitida. ` +
            "POR QUÉ: dvh cambia de alto cada vez que Safari muestra u oculta sus barras al hacer scroll, y la página o el contenedor saltan. " +
            `CÓMO: usá svh; si de verdad es una capa que ocupa toda la pantalla del celu, sumala a FULL_SCREEN_LAYERS en ${THIS_TEST} con su porqué.`,
        });
      }
    }
  }
  return violations;
}

/** Los archivos de `directory` con alguna de estas extensiones, con su ruta desde `felia/`. */
function listed(directory: string, extensions: readonly string[], recursive: boolean): string[] {
  return readdirSync(directory, { recursive, withFileTypes: true })
    .filter((entry) => entry.isFile() && extensions.some((extension) => entry.name.endsWith(extension)))
    .map((entry) => relative(FELIA_ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

/** Los archivos fuente de Felia que pueden traer estilos, con su ruta desde `felia/`. */
function sourceFiles(): string[] {
  return [
    ...listed(WEB_ROOT, [".html"], false),
    ...listed(join(WEB_ROOT, "public"), [".css", ".js"], true),
    ...listed(join(WEB_ROOT, "src"), [".ts"], true),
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
    expect(findViewportViolations("web/lite.html", "  .fold{height:100vh;height:100dvh}")).toEqual([]);
    const outside = findViewportViolations("web/lite.html", "  #vHome{min-height:100dvh}");
    expect(outside).toHaveLength(1);
    expect(outside[0]?.message).toContain("«#vHome»");
  });

  it("ignora las unidades dentro de comentarios", () => {
    expect(findViewportViolations("web/x.html", "/* antes era 100vh */ .b{height:100svh}")).toEqual([]);
  });
});

describe("unidades de alto en las fuentes de Felia", () => {
  const files = sourceFiles();

  it("encuentra las páginas y los estilos compartidos", () => {
    expect(files).toEqual(
      expect.arrayContaining(["web/lite.html", "web/review.html", "web/public/tw.css", "web/public/est.css"]),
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
