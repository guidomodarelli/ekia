// @vitest-environment node
/** Which changes of a proposal go together, and which only happen to be in the same proposal. */
import { describe, expect, it } from "vitest";
import { linkedChanges, splitChanges } from "../../web/src/app/history/linked-changes.ts";
import { compareContents } from "../../web/src/comun/document-diff.ts";
import type { RevisionContent } from "../../web/src/comun/revisions.ts";

const lines = (...texts: string[]) => texts.map((texto) => ({ texto }));
const script: RevisionContent = {
  titulo: "Dos planillas",
  ganchos: [{ dice: "¿Cuál es la última planilla?" }],
  variantes: [],
  partes: lines("Abrí las dos planillas.", "Compará la hora del último cambio.", "Quedate con la más nueva."),
  cierre: "Comentá PLANILLA y te mando la guía.",
  cierres_extra: [],
  descripcion: "",
  pedido: { tipo: "comenta", palabra: "PLANILLA", que: "la guía" },
};
const linksOf = (changes: RevisionContent) =>
  linkedChanges(compareContents("scripts", script, { ...script, ...changes })).map(({ names }) => names);

describe("Los cambios que van juntos", () => {
  it.each([
    [
      "una frase que se fusiona con otra",
      { partes: lines("Abrí las dos planillas y compará la hora del último cambio.", "Quedate con la más nueva.") },
      [["«Abrí las dos planillas.»", "«Abrí las dos planillas y compará la hora del último cambio.»"]],
    ],
    [
      "una frase escrita de nuevo en el mismo lugar",
      { partes: lines("Abrí las dos planillas.", "Fijate quién la tocó ayer.", "Quedate con la más nueva.") },
      [["«Compará la hora del último cambio.»", "«Fijate quién la tocó ayer.»"]],
    ],
    [
      "una idea que pasa del cuerpo al cierre",
      {
        partes: lines("Abrí las dos planillas.", "Quedate con la más nueva."),
        cierre: "¿Comparaste la hora del último cambio? Comentá PLANILLA y te mando la guía.",
      },
      [["«Compará la hora del último cambio.»", "«¿Comparaste la hora del último cambio? Comentá PLANILLA y te…»"]],
    ],
    [
      "la palabra para comentar y el cierre que la dice",
      { cierre: "Comentá HORA y te mando la guía.", pedido: { tipo: "comenta", palabra: "Hora", que: "la guía" } },
      [["«Pedido del final»", "«Comentá HORA y te mando la guía.»"]],
    ],
  ] as const)("señala %s", (_what, changes, expected) => {
    expect(linksOf(changes)).toEqual(expected);
  });

  it.each([
    [
      "dos frases vecinas reescritas",
      { partes: lines("Abrí las dos.", "Compará el último cambio.", "Quedate con la más nueva.") },
    ],
    [
      "una frase nueva y otra corregida",
      { partes: [...lines("Abrí ambas planillas."), ...(script.partes as []).slice(1), ...lines("Borrá la otra.")] },
    ],
    [
      "un cambio de orden",
      { partes: lines("Quedate con la más nueva.", "Abrí las dos planillas.", "Compará la hora del último cambio.") },
    ],
    [
      "un título y una línea",
      {
        titulo: "Tres planillas",
        partes: lines("Abrí las tres planillas.", "Compará la hora del último cambio.", "Quedate con la más nueva."),
      },
    ],
    [
      "la misma palabra para comentar en otra línea",
      {
        pedido: { tipo: "comenta", palabra: "planilla", que: "el archivo" },
        partes: [...(script.partes as { texto: string }[]), { texto: "Escribí planilla abajo." }],
      },
    ],
    [
      "el pedido sin otra palabra",
      {
        pedido: { tipo: "comenta", palabra: "planilla", que: "el archivo" },
        cierre: "Comentá PLANILLA y te mando el archivo.",
      },
    ],
  ])("no junta %s", (_what, changes) => {
    expect(linksOf(changes)).toEqual([]);
  });

  it("solo cuenta los que quedan separados", () => {
    const links = linkedChanges(
      compareContents("scripts", script, {
        ...script,
        partes: lines("Abrí las dos planillas.", "Fijate quién la tocó ayer.", "Quedate con la más nueva."),
      }),
    );
    const [removed, added] = links[0]!.keys;
    expect(splitChanges(links, (key) => key === added)).toEqual(links);
    expect(splitChanges(links, (key) => key === removed)).toEqual(links);
    expect(splitChanges(links, () => true)).toEqual([]);
    expect(splitChanges(links, () => false)).toEqual([]);
  });
});
