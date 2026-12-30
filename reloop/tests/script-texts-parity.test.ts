// @vitest-environment node
/**
 * How long the texts of a script may be is checked twice: by the server (`server/storage/preproduction.ts`) and by
 * `tools/preproduction.py`, which stops the save before asking Reloop. Here both read the same scripts: the same limits
 * and, for each text that is too long, the same message.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { countSpokenWords } from "../web/src/comun/spoken-text.ts";
import { ApiFailure } from "../web/src/server/http.ts";
import {
  MAX_DELIVERY_NOTE_LENGTH,
  MAX_HOOK_ANGLE_LENGTH,
  MAX_IDEA_LENGTH,
  MAX_KEYWORD_LENGTH,
  MAX_POST_DESCRIPTION_LENGTH,
  MAX_SCRIPT_TITLE_LENGTH,
  MAX_STYLE_NAME_LENGTH,
  MAX_WHAT_IS_SENT_LENGTH,
  newScript,
  scriptSummary,
} from "../web/src/server/storage/preproduction.ts";
import { measureScript } from "../web/src/app/routes/preproduction/script-text.ts";
import { SHOT_TEXT_LIMITS } from "../web/src/server/storage/shots.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

const script = (fields: object = {}) => ({
  titulo: "Un guion",
  ganchos: [{ dice: "Mirá esto antes de pagar." }],
  partes: [{ texto: "Una línea.", formato: "cara" }],
  cierre: "¿Te pasó?",
  ...fields,
});
const shots = (tomas: object[]) => script({ partes: [{ texto: "Uno." }, { texto: "Dos.", tomas }] });

const shortText = (hook: string, line: string, fields: object = {}) =>
  script({ forma: "texto_corto", ganchos: [{ dice: hook }], partes: [{ texto: line }], cierre: "", ...fields });
const words = (count: number) => "palabra ".repeat(count).trim();
/** Short text reels that do not fit on screen. The reading time is 2.5 words a second and one more second a phrase. */
const SHORT_TEXT_OVER: Record<string, object> = {
  "tres frases": shortText("Una.", "Dos.", { cierre: "¿Tres?" }),
  "más de 15 segundos de lectura": shortText(words(17), words(16)),
  "un gancho extra que no entra": shortText("Uno.", words(5), { variantes: [{ dice: words(40) }] }),
};
const TOO_LONG: Record<string, object> = {
  título: script({ titulo: `<em>${"t".repeat(MAX_SCRIPT_TITLE_LENGTH)}</em> &` }),
  idea: script({ idea: "😀".repeat(MAX_IDEA_LENGTH / 2 + 1) }),
  "palabra clave": script({ pedido: { tipo: "comenta", palabra: "P".repeat(MAX_KEYWORD_LENGTH + 1) } }),
  "lo que reciben": script({
    pedido: { tipo: "comenta", palabra: "GUIA", que: "q".repeat(MAX_WHAT_IS_SENT_LENGTH + 1) },
  }),
  "nombre del estilo": script({ estilo: { nombre: "e".repeat(MAX_STYLE_NAME_LENGTH + 1) } }),
  ángulo: script({ variantes: [{ dice: "Otra apertura.", angulo: "a".repeat(MAX_HOOK_ANGLE_LENGTH + 1) }] }),
  "lugar de una toma": shots([{ lugar: "sillón" }, { lugar: "l".repeat(SHOT_TEXT_LIMITS.lugar + 1) }]),
  "nota de cómo decir el gancho": script({
    ganchos: [{ dice: "Mirá esto.", como_decirlo: "n".repeat(MAX_DELIVERY_NOTE_LENGTH + 1) }],
  }),
  "nota de cómo decir otra apertura": script({
    variantes: [{ dice: "Otra apertura.", como_decirlo: "n".repeat(MAX_DELIVERY_NOTE_LENGTH + 1) }],
  }),
  "nota de cómo decir una línea": script({
    partes: [{ texto: "Uno." }, { texto: "Dos.", como_decirlo: "n".repeat(MAX_DELIVERY_NOTE_LENGTH + 1) }],
  }),
  "nota de cómo decir el cierre": script({ cierre_como_decirlo: "n".repeat(MAX_DELIVERY_NOTE_LENGTH + 1) }),
  "descripción de la publicación": script({ descripcion: "d".repeat(MAX_POST_DESCRIPTION_LENGTH + 1) }),
  "acción de una toma": shots([{ accion: "a".repeat(SHOT_TEXT_LIMITS.accion + 1) }]),
};
const FITS: Record<string, object> = {
  "de un reel corto, justo en el límite": shortText(words(16), words(16)),
  "de un reel corto de una sola frase": shortText("Una sola.", "", { partes: [] }),
  "justo en los límites": script({
    titulo: ` <em>${"&".repeat(MAX_SCRIPT_TITLE_LENGTH)}</em> `,
    idea: "i".repeat(MAX_IDEA_LENGTH),
    pedido: {
      tipo: "comenta",
      palabra: "P".repeat(MAX_KEYWORD_LENGTH),
      que: "q".repeat(MAX_WHAT_IS_SENT_LENGTH),
    },
    estilo: { nombre: "e".repeat(MAX_STYLE_NAME_LENGTH) },
    variantes: [{ dice: "Otra apertura.", angulo: "&amp;".repeat(MAX_HOOK_ANGLE_LENGTH) }],
  }),
  "tomas justo en los límites": shots([
    { lugar: "l".repeat(SHOT_TEXT_LIMITS.lugar), accion: "a".repeat(SHOT_TEXT_LIMITS.accion), dice: "d".repeat(900) },
  ]),
};

function serverSays(body: object): string | null {
  try {
    newScript(body, "20261221-100000", null);
    return null;
  } catch (caught) {
    if (caught instanceof ApiFailure) return String(caught.body.error);
    throw caught;
  }
}

function pythonSays(bodies: Record<string, object>): { errors: Record<string, string[]>; limits: number[] } {
  const program =
    "import json, sys; sys.path.insert(0, 'tools'); import preproduction as p; bodies = json.load(sys.stdin); " +
    "print(json.dumps({'errors': {name: p.local_script_checks(body)[0] for name, body in bodies.items()}, " +
    "'limits': [p.MAX_TITLE_LENGTH, p.MAX_IDEA_LENGTH, p.MAX_KEYWORD_LENGTH, p.MAX_WHAT_IS_SENT_LENGTH, p.MAX_ANGLE_LENGTH, " +
    "p.MAX_STYLE_NAME_LENGTH, p.SHOT_TEXT_LIMITS['lugar'], p.SHOT_TEXT_LIMITS['accion'], p.MAX_DELIVERY_NOTE_LENGTH, p.MAX_POST_DESCRIPTION_LENGTH]}))";
  return JSON.parse(
    execFileSync(KIT_PYTHON, ["-I", "-c", program], { cwd: KIT_DIR, encoding: "utf8", input: JSON.stringify(bodies) }),
  );
}

describe("how long the texts of a script may be, for tools/preproduction.py and for the server", () => {
  const python = pythonSays({ ...TOO_LONG, ...FITS, ...SHORT_TEXT_OVER });

  it("share the limits", () => {
    expect(python.limits).toEqual([
      MAX_SCRIPT_TITLE_LENGTH,
      MAX_IDEA_LENGTH,
      MAX_KEYWORD_LENGTH,
      MAX_WHAT_IS_SENT_LENGTH,
      MAX_HOOK_ANGLE_LENGTH,
      MAX_STYLE_NAME_LENGTH,
      SHOT_TEXT_LIMITS.lugar,
      SHOT_TEXT_LIMITS.accion,
      MAX_DELIVERY_NOTE_LENGTH,
      MAX_POST_DESCRIPTION_LENGTH,
    ]);
  });

  it.each(Object.keys(SHORT_TEXT_OVER))("both refuse a short text reel with %s, with the same words", (name) => {
    const server = serverSays(SHORT_TEXT_OVER[name]!);
    expect(server, `ERROR: el servidor aceptó un reel corto con ${name}. CÓMO: shortTextProblem.`).not.toBeNull();
    expect(
      python.errors[name],
      "ERROR: preproduction.py no dice lo mismo que el servidor. CÓMO: igualá short_text_errors con storage/short-text.ts.",
    ).toEqual([server]);
  });

  it.each(Object.keys(FITS))("both take a script with its texts %s", (name) => {
    expect([python.errors[name], serverSays(FITS[name]!)]).toEqual([[], null]);
  });

  it.each(Object.keys(TOO_LONG))("both refuse one with its %s too long, with the same words", (name) => {
    const server = serverSays(TOO_LONG[name]!);
    expect(
      server,
      `ERROR: el servidor no rechazó «${name}» larguísimo. POR QUÉ: cortarlo en silencio pierde texto. CÓMO: withinLimit en web/src/server/storage/preproduction.ts.`,
    ).toMatch(/caracteres y se admiten hasta/);
    expect(
      python.errors[name],
      `ERROR: preproduction.py no dice lo mismo que el servidor con «${name}» larguísimo. CÓMO: igualá script_text_errors y shot_errors (tools/preproduction.py) con storage/preproduction.ts.`,
    ).toEqual([server]);
  });
});

describe("Tiempo de locución", () => {
  it("el editor y la lista excluyen las marcas de dirección de todas las frases habladas", () => {
    const lines = ["[mirá a cámara] Abrí la foto.", "[nota: señalá el menú] Buscá la hora.", "[pausa] Guardalo."];
    const draft = newScript(
      script({
        ganchos: [{ dice: lines[0]! }],
        partes: [{ texto: lines[1]! }],
        cierre: lines[2]!,
      }),
      "20261230-201000",
      null,
    );
    expect(measureScript(lines, 2, 0)).toMatchObject({ words: 7, starts: [0, 1.5, 3], seconds: 3.5 });
    expect(scriptSummary(draft).palabras).toBe(7);
  });
});

it("Python y TypeScript cuentan lo mismo al hablar, con y sin citas y marcas", () => {
  const phrases = [
    "[mirá a cámara] Abrí la foto.",
    "Mirá [cámara: <em>acercate</em>] eso.",
    "Copiá el texto «[mirá a cámara]» en la columna [N].",
    "[pausa]",
    "Mirá a cámara.",
    "Poné <año> acá.",
    'La pantalla de 6" [mirá a cámara] supera a la de 5".',
    'La de 5½" [mirá a cámara] supera a la de 6½".',
    'La de <em>5½</em>" [mirá a cámara] supera a la de <em>6½</em>".',
    'Leé "mide <em>5½</em>" [pausa] y seguí.',
    'Leé 5&lt;/em&gt;"[mirá a cámara]" y seguí.',
    'Copiá "[mirá a cámara]" en la columna [N].',
    "Entre 1 &amp; 2.",
    "Si a < 3 y b > 2 funciona.",
    "Si a &lt; 3 y b &gt; 2 funciona.",
    "[nota: respiración] 💡",
    "[nota: ] Hola.",
    "[mirá &lt;em&gt;a&lt;/em&gt; cámara] Abrí la foto.",
  ];
  const program =
    "import json, sys; sys.path.insert(0, 'tools'); " +
    "from editorial.opening_times import spoken_word_count; " +
    "sys.stdout.write(json.dumps([spoken_word_count(p) for p in json.load(sys.stdin)], separators=(',', ':')))";
  const python = execFileSync(KIT_PYTHON, ["-I", "-c", program], {
    cwd: KIT_DIR,
    encoding: "utf8",
    input: JSON.stringify(phrases),
  });
  const typescript = phrases.map(countSpokenWords);
  expect(typescript).toEqual([3, 2, 10, 0, 3, 3, 9, 8, 8, 5, 6, 8, 3, 7, 7, 0, 1, 6]);
  expect(JSON.stringify(typescript)).toBe(python);
  const onScreen = newScript(shortText("Probá [pausa] hoy.", ""), "20261230-201001", null);
  expect(scriptSummary(onScreen).palabras).toBe(3);
});
