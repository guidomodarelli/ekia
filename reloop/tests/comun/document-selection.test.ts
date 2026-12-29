import { describe, expect, it } from "vitest";
import {
  aroundOf,
  findPlace,
  placesIn,
  readWords,
  readingOf,
  replacedText,
  syntaxOf,
  textFields,
  withFieldText,
  type SelectedPlace,
} from "../../web/src/comun/document-selection.ts";
import type { DocumentKind, RevisionContent } from "../../web/src/comun/revisions.ts";

const NOW = "v1";
const LATER = "v2";

/** The place of some words as the page marks it. `nth` chooses among repeated ones. */
function select(kind: DocumentKind, content: RevisionContent, field: string, quote: string, nth = 0): SelectedPlace {
  const { text } = readingOf(syntaxOf(kind, field), textFields(kind, content).find(({ id }) => id === field)!.text);
  const words = readWords(quote);
  let from = text.indexOf(words);
  for (let skipped = 0; skipped < nth; skipped++) from = text.indexOf(words, from + 1);
  const around = aroundOf(text, from, words.length);
  const equal = textFields(kind, content).flatMap((known) =>
    placesIn(readingOf(syntaxOf(kind, known.id), known.text).text, words, around),
  );
  return { field, ...around, version: NOW, alone: equal.length === 1 };
}
/** The document with the selected words replaced, or null when they cannot be placed. */
function replace(
  kind: DocumentKind,
  content: RevisionContent,
  quote: string,
  place: SelectedPlace,
  words: string,
  stamp = NOW,
): RevisionContent | null {
  const found = findPlace(kind, content, quote, place, stamp);
  return found && withFieldText(kind, content, found.field.id, replacedText(kind, found, words));
}

const script: RevisionContent = {
  titulo: "Dos planillas",
  ganchos: [{ dice: "Mirá <em>la hora</em> &amp; el nombre." }],
  variantes: [{ dice: "¿Cuál es la última?" }],
  partes: [{ texto: "Abrí las dos planillas." }, { texto: "Compará la hora de las dos planillas." }],
  cierre: "¿Cómo las distinguís?",
  cierres_extra: ["¿Y vos?"],
};

describe("the place of the selected words", () => {
  it.each([
    ["hook-1", "la hora & el", "el reloj", "ganchos", [{ dice: "Mirá <em>el reloj</em> nombre." }]],
    [
      "hook-1",
      "Mirá la",
      "Fijate <en> la",
      "ganchos",
      [{ dice: "Fijate &lt;en&gt; la<em> hora</em> &amp; el nombre." }],
    ],
    ["hook-2", "la última", "la buena", "variantes", [{ dice: "¿Cuál es la buena?" }]],
    ["closing", "¿Cómo las distinguís?", "¿Qué hacés?", "cierre", "¿Qué hacés?"],
    ["closing-2", "vos", "ustedes", "cierres_extra", ["¿Y ustedes?"]],
  ])("changes only them in %s", (field, quote, words, changed, expected) => {
    const result = replace("scripts", script, quote, select("scripts", script, field, quote), words)!;
    expect(result[changed]).toEqual(expected);
    expect({ ...result, [changed]: null }).toEqual({ ...script, [changed]: null });
  });

  it("reads an idea without its Markdown and keeps the marks of what stays", () => {
    const idea = { title: "Idea", body: "## Gancho\n\n- El **vago** come [papas](https://x.test) fritas\n1. Otra" };
    const body = (quote: string, words: string) =>
      replace("ideas", idea, quote, select("ideas", idea, "body", quote), words)!.body;
    expect(body("papas fritas", "asado")).toBe("## Gancho\n\n- El **vago** come [asado](https://x.test)\n1. Otra");
    expect(body("vago", "perezoso")).toBe(
      "## Gancho\n\n- El **perezoso** come [papas](https://x.test) fritas\n1. Otra",
    );
    expect(body("Otra", "Una más")).toContain("\n1. Una más");
  });

  it.each([
    ["title", "1. Una idea", "Una", "Otra", "1. Otra idea"],
    ["title", "1. Una idea", "1. Una", "2. Una", "2. Una idea"],
    ["title", "Usá **dos** y &amp; ~tres~", "dos** y", "una y", "Usá **una y &amp; ~tres~"],
    ["body", "Una &amp; otra idea", "Una & otra", "Esa", "Esa idea"],
    ["body", "Una idea &amp; otra", "idea &", "nota y", "Una nota y otra"],
  ])("reads the %s as the page shows it: %s", (field, text, quote, words, expected) => {
    const idea = { title: "Idea", body: "", [field]: text };
    expect(replace("ideas", idea, quote, select("ideas", idea, field, quote), words)![field]).toBe(expected);
  });

  it("follows them when their line moved or something else changed", () => {
    const quote = "Compará la hora";
    const place = select("scripts", script, "body-2", quote);
    const parts = script.partes as object[];
    const moved = { ...script, partes: [{ texto: "Antes que nada." }, ...parts] };
    expect(replace("scripts", moved, quote, place, "Mirá la hora", LATER)!.partes).toEqual([
      { texto: "Antes que nada." },
      parts[0],
      { texto: "Mirá la hora de las dos planillas." },
    ]);
  });

  it("never takes another phrase when they are gone or were edited", () => {
    const quote = "las dos planillas";
    const place = select("scripts", script, "body-1", quote);
    const edited = { ...script, partes: [{ texto: "Abrí los archivos." }, (script.partes as object[])[1]!] };
    expect(findPlace("scripts", edited, quote, place, LATER)).toBeNull();
    expect(findPlace("scripts", edited, quote, place, NOW)).toBeNull();
  });

  it("asks again when the same phrase is twice and the text changed", () => {
    const twice = { ...script, partes: [{ texto: "Pará." }, { texto: "Pará." }] };
    const place = select("scripts", twice, "body-2", "Pará.");
    expect(findPlace("scripts", twice, "Pará.", place, NOW)?.field.id).toBe("body-2");
    expect(findPlace("scripts", twice, "Pará.", place, LATER)).toBeNull();
  });

  it("never takes the phrase that is left when the selected one of two is gone", () => {
    const twice = { ...script, partes: [{ texto: "Pará." }, { texto: "Pará." }] };
    const place = select("scripts", twice, "body-2", "Pará.");
    const left = { ...script, partes: [{ texto: "Pará." }] };
    expect(findPlace("scripts", left, "Pará.", place, LATER)).toBeNull();
    // on the very text it was selected on there is only one
    expect(findPlace("scripts", left, "Pará.", select("scripts", left, "body-1", "Pará."), LATER)?.alone).toBe(true);
  });

  it.each([
    ["Antes ~~viejo final~~ después.", "Antes viejo", "Nuevo~~ final~~ después."],
    ["Antes ~~viejo final~~ después.", "final después", "Antes ~~viejo nuevo~~."],
    ["Antes ~~viejo~~ después.", "Antes viejo", "Nuevo después."],
    ["Antes **viejo** después.", "Antes viejo", "Nuevo después."],
    ["Antes [viejo](https://x.test) después.", "Antes viejo", "Nuevo después."],
    ["Antes ~viejo final~ después.", "Antes viejo", "Nuevo~ final~ después."],
  ])("keeps the marks of what stays and none around nothing: %s", (body, quote, expected) => {
    const idea = { title: "Idea", body };
    const words = expected.includes("nuevo") ? "nuevo" : "Nuevo";
    expect(replace("ideas", idea, quote, select("ideas", idea, "body", quote), words)!.body).toBe(expected);
  });
});
