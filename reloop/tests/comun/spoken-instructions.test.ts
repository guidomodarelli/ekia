/** How a long remark is told apart into instructions, which part each one is about and which ones protect something. */
import { describe, expect, it } from "vitest";
import {
  clashingParts,
  instructionsMessage,
  readInstruction,
  splitInstructions,
} from "../../web/src/comun/spoken-instructions.ts";

const script = {
  ganchos: [{ dice: "¿Cuál es la <em>última</em>?" }],
  variantes: [{ dice: "Tenés dos planillas." }],
  partes: [{ texto: "Compará la hora." }, { texto: "Borrá la vieja." }],
  cierre: "¿Cuál borrarías vos?",
  cierres_extra: [],
};
const idea = { title: "Dos planillas", body: "Un reel corto." };
const about = (text: string) => readInstruction("scripts", script, text);

describe("splitInstructions", () => {
  it.each([
    [
      "with commas",
      "Dejá el gancho, hacé más cotidiana la consulta, mostrá un WhatsApp y poné una pregunta en el cierre.",
      ["Dejá el gancho", "hacé más cotidiana la consulta", "mostrá un WhatsApp", "poné una pregunta en el cierre."],
    ],
    [
      "without any punctuation, as the browser writes it",
      "dejá el gancho hacé más cotidiana la consulta mostrá un whatsapp y no toques el final",
      ["dejá el gancho", "hacé más cotidiana la consulta", "mostrá un whatsapp", "no toques el final"],
    ],
    [
      "what has no verb of its own stays with the one before",
      "Dejá el gancho, mostrá un WhatsApp y después cómo se convierte en contenido",
      ["Dejá el gancho", "mostrá un WhatsApp y después cómo se convierte en contenido"],
    ],
    [
      "the order",
      "mostrá la planilla y después poné el resultado",
      ["mostrá la planilla", "después poné el resultado"],
    ],
    [
      "the place said before the verb",
      "Sacá la línea 2 y en el cierre poné una pregunta. En el gancho, usá menos palabras.",
      ["Sacá la línea 2", "en el cierre poné una pregunta.", "En el gancho, usá menos palabras."],
    ],
    [
      "a condition said before the verb",
      "Mostrá la hora, si queda largo, acortá el cierre",
      ["Mostrá la hora", "si queda largo, acortá el cierre"],
    ],
    [
      "what is about something named before it",
      "Acortá el gancho. Hacelo más directo. El final no lo toques.",
      ["Acortá el gancho. Hacelo más directo.", "El final no lo toques."],
    ],
    ["but", "Acortá todo pero no toques el cierre", ["Acortá todo", "no toques el cierre"]],
    [
      "what comes before the first one",
      "Che Faro, sacá la línea 1. Poné un ejemplo.",
      ["Che Faro, sacá la línea 1.", "Poné un ejemplo."],
    ],
    ["lines", "Acortá el gancho\nMostrá la hora", ["Acortá el gancho", "Mostrá la hora"]],
  ])("tells apart %s", (_what, text, instructions) => {
    expect(splitInstructions(text)).toEqual(instructions);
  });

  it.each([
    ["one", "Hacé más corto el gancho"],
    ["nothing", "   "],
    ["a question", "¿Se entiende el principio? No sé si queda claro."],
    ["several verbs about the same", "Acortá, mejorá y simplificá el cierre"],
    ["an alternative", "Sacá la línea 2 o poné otra cosa"],
    ["what somebody has to say", "Hacé que diga mirá la hora y poné cuidado"],
    ["quoted words", "Cerrá con «dejá tu comentario, compartí el video»"],
    ["a verb inside another sentence", "Mostrá lo que pasa cuando cambiá la hora"],
    ["a place that could be of any of the two", "sacá el ejemplo en el cierre poné una pregunta"],
    ["a figure", "Poné que son 15.000 archivos"],
    ["a dictated pause", "Dejá el... gancho"],
  ])("leaves %s as a single text", (_what, text) => {
    expect(splitInstructions(text)).toEqual(text.trim() ? [text.trim()] : []);
  });
});

describe("readInstruction", () => {
  it.each([
    ["Hacé más corto el gancho", "Gancho"],
    ["Acortá la línea 2", "Línea 2"],
    ["Acortá la segunda línea", "Línea 2"],
    ["Acortá el gancho dos", "Gancho 2"],
    ["Poné una pregunta al final", "Cierre"],
    ["Hacé más claro el desarrollo", "Desarrollo"],
    ["Acortá el gancho y el cierre", "Gancho y Cierre"],
    ["Hacé más cotidiana la consulta", ""],
    ["Acortá el guion sin tocar el gancho", ""],
    ["Cambiá el final del gancho", "Gancho"],
  ])("«%s» is about «%s»", (text, name) => {
    expect(about(text)).toMatchObject({ keep: false, name, locks: [] });
  });

  it("says that a line is not there", () => {
    expect(about("Sacá la línea 9")).toMatchObject({ missing: "Línea 9", fields: [] });
  });

  it.each([
    ["No toques el final", [["closing", "¿Cuál borrarías vos?"]]],
    ["dejá el gancho", [["hook-1", "¿Cuál es la última?"]]],
    ["El final no lo toques, por favor.", [["closing", "¿Cuál borrarías vos?"]]],
    ["Que no cambie el cierre", [["closing", "¿Cuál borrarías vos?"]]],
    ["mantené la línea 1 tal cual", [["body-1", "Compará la hora."]]],
    [
      "No toques el gancho ni el cierre",
      [
        ["hook-1", "¿Cuál es la última?"],
        ["closing", "¿Cuál borrarías vos?"],
      ],
    ],
    [
      "No cambies los ganchos",
      [
        ["hook-1", "¿Cuál es la última?"],
        ["hook-2", "Tenés dos planillas."],
      ],
    ],
  ])("«%s» protects its words", (text, locks) => {
    expect(about(text).keep).toBe(true);
    expect(about(text).locks.map(({ field, quote }) => [field, quote])).toEqual(locks);
  });

  it.each([
    "No toques el gancho salvo la última palabra",
    "No cambies el tono del cierre",
    "No toques el final del gancho",
    "No toques los ejemplos",
    "Mantené la línea 9",
  ])("«%s» is kept by Faro, without locking more than what was said", (text) => {
    expect(about(text)).toMatchObject({ keep: true, locks: [] });
  });

  it.each([
    "Dejá el gancho más corto",
    "Dejá de repetir el cierre",
    "Mostrá que no cambia nada",
    "Dejá claro el cierre",
  ])("«%s» asks for a change", (text) => {
    expect(about(text)).toMatchObject({ keep: false, locks: [] });
  });

  it("does not lock what cannot be kept word by word", () => {
    const long = { ...script, cierre: "palabra ".repeat(100).trim() };
    expect(readInstruction("scripts", long, "No toques el cierre")).toMatchObject({ keep: true, locks: [] });
    expect(readInstruction("scripts", { ...script, cierre: "" }, "No toques el cierre").locks).toEqual([]);
  });

  it("knows the parts of an idea, and the words that are selected", () => {
    expect(readInstruction("ideas", idea, "No toques el título").locks).toEqual([
      { field: "title", quote: idea.title },
    ]);
    expect(readInstruction("ideas", idea, "Acortá la línea 1").name).toBe("");
    const selected = { field: "body-1", quote: "la hora" };
    expect(readInstruction("scripts", script, "Esto no lo toques", selected).locks).toEqual([selected]);
    expect(readInstruction("scripts", script, "No toques los ejemplos", selected).locks).toEqual([]);
    expect(readInstruction("scripts", script, "Esto no lo toques").locks).toEqual([]);
  });
});

const clash = (...texts: string[]) => clashingParts(texts.map(about));
it("says which part is asked to change and to stay", () => {
  expect(clash("Acortá el cierre", "No toques el final")).toEqual(["Cierre"]);
  expect(clash("Acortá el gancho", "No toques el final")).toEqual([]);
  expect(clash("Acortá el guion", "No toques el final")).toEqual([]);
});

it("sends one as it is and several as a list", () => {
  expect(instructionsMessage(["  Acortá el gancho "])).toBe("Acortá el gancho");
  expect(instructionsMessage(["Acortá el gancho", "No toques el final"])).toBe(
    "Hacé estas indicaciones:\n1. Acortá el gancho\n2. No toques el final",
  );
});
