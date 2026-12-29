/** The net difference between two versions, and what recovering some pieces leaves in the document. */
import { describe, expect, it } from "vitest";
import { compareContents, wordChanges, type DocumentDiff } from "../../web/src/comun/document-diff.ts";
import { applyPicks, contentFrom, PickError, piecesOf, type Pick } from "../../web/src/comun/document-pieces.ts";

const shot = (plano: string) => [{ plano }];
const script = (changes: object = {}) => ({
  titulo: "Dos planillas",
  ganchos: [{ dice: "¿Cuál es la última?", placa: "¿Cuál?", tomas: shot("medio") }],
  variantes: [{ dice: "Mirá la hora de las dos.", placa: "La hora", angulo: "Prueba" }],
  partes: [
    { texto: "Abrí las dos planillas.", tomas: shot("general") },
    { texto: "Compará la hora de cada una.", tomas: shot("detalle") },
    { texto: "Quedate con la que tiene el último cambio.", dato: true },
  ],
  cierre: "¿Cómo las distinguís vos?",
  cierre_tomas: shot("primer_plano"),
  cierres_extra: ["Guardalo para la próxima."],
  descripcion: "Dos planillas iguales.\n\nMirá la hora antes de cargar.",
  ...changes,
});
const lines = (...texts: string[]) => script({ partes: texts.map((texto) => ({ texto })) });
const passages = (diff: DocumentDiff, list: string) => diff.lists.find((entry) => entry.list === list)!.passages;
/** Kind and positions of what is not the same. */
const outline = (diff: DocumentDiff, list = "lines") =>
  passages(diff, list)
    .filter(({ kind }) => kind !== "same")
    .map(({ kind, from, to }) => [kind, from, to]);

describe("Diferencias entre dos versiones", () => {
  it("compara los extremos y omite lo que se agregó y se sacó en el medio", () => {
    const fourth = lines("Abrí las dos planillas.", "Compará la hora.");
    const fifth = lines("Abrí las dos planillas.", "Llamá al cliente.", "Compará la hora.");
    const sixth = lines("Abrí las dos planillas.", "Compará la hora de cambio.");
    expect(outline(compareContents("scripts", fourth, sixth))).toEqual([["changed", 1, 1]]);
    expect(outline(compareContents("scripts", fourth, fifth))).toEqual([["added", null, 1]]);
    expect(outline(compareContents("scripts", fifth, sixth))).toEqual([
      ["removed", 1, null],
      ["changed", 2, 1],
    ]);
    expect(compareContents("scripts", fourth, structuredClone(fourth)).equal).toBe(true);
  });

  it("distingue una frase movida, una movida y retocada y una reescrita", () => {
    const before = lines(
      "Abrí las dos planillas.",
      "Compará la hora de cada una.",
      "Avisale al cliente.",
      "Guardá todo.",
    );
    const moved = lines(
      "Compará la hora de cada una.",
      "Avisale al cliente.",
      "Guardá todo.",
      "Abrí las dos planillas.",
    );
    expect(outline(compareContents("scripts", before, moved))).toEqual([["moved", 0, 3]]);
    const retouched = lines(
      "Compará la hora de cada una.",
      "Avisale al cliente.",
      "Guardá todo.",
      "Abrí tus dos planillas.",
    );
    const [change] = passages(compareContents("scripts", before, retouched), "lines").filter(
      ({ kind }) => kind === "moved",
    );
    expect(change?.words.filter(({ kind }) => kind !== "same")).toEqual([
      { kind: "removed", text: "las" },
      { kind: "added", text: "tus" },
    ]);
    const rewritten = lines("Prendé la compu.", "Compará la hora de cada una.", "Avisale al cliente.", "Guardá todo.");
    expect(outline(compareContents("scripts", before, rewritten))).toEqual([
      ["removed", 0, null],
      ["added", null, 0],
    ]);
  });

  it("muestra al derecho y al revés el mismo cambio", () => {
    const before = lines("Uno solo.", "Dos cosas distintas.");
    const after = lines("Dos cosas distintas.", "Tres.");
    expect(outline(compareContents("scripts", before, after))).toEqual([
      ["removed", 0, null],
      ["added", null, 1],
    ]);
    expect(outline(compareContents("scripts", after, before))).toEqual([
      ["added", null, 0],
      ["removed", 1, null],
    ]);
  });

  it("empareja cada repetición con una sola frase", () => {
    const twice = lines("Mirá.", "Abrí la planilla.", "Mirá.");
    expect(
      outline(compareContents("scripts", twice, lines("Mirá.", "Abrí la planilla.", "Mirá.", "Mirá."))),
    ).toHaveLength(1);
    expect(outline(compareContents("scripts", twice, lines("Mirá.", "Abrí la planilla.")))).toEqual([
      ["removed", 2, null],
    ]);
  });

  it("trata igual una tilde escrita de dos maneras y no parte un emoji", () => {
    expect(
      outline(compareContents("scripts", lines("Compará la hora"), lines("Compará la hora".normalize("NFD")))),
    ).toEqual([]);
    expect(wordChanges("Listo 👨‍👩‍👧 🇦🇷", "Listo 👨‍👩‍👦 🇦🇺")).toEqual([
      { kind: "same", text: "Listo " },
      { kind: "removed", text: "👨‍👩‍👧" },
      { kind: "added", text: "👨‍👩‍👦" },
      { kind: "same", text: " " },
      { kind: "removed", text: "🇦🇷" },
      { kind: "added", text: "🇦🇺" },
    ]);
  });

  it("compara contra un documento vacío", () => {
    const empty = { title: "", body: "", tags: [], links: [] };
    const full = { title: "Dos planillas", body: "Con hora. Y con nombre.", tags: ["reels"], links: [] };
    const diff = compareContents("ideas", empty, full);
    expect(outline(diff, "body")).toEqual([
      ["added", null, 0],
      ["added", null, 1],
    ]);
    expect(diff.fields.map(({ field }) => field)).toEqual(["title", "tags"]);
    expect(compareContents("ideas", empty, empty).equal).toBe(true);
    expect(wordChanges("", "")).toEqual([]);
  });

  it("avisa que cambió la cámara aunque la frase siga igual", () => {
    const before = script();
    const after = script();
    after.partes[1]!.tomas = shot("pantalla");
    const change = passages(compareContents("scripts", before, after), "lines")[1];
    expect(change).toMatchObject({ kind: "changed", extras: ["tomas"], words: [{ kind: "same" }] });
  });

  it("sigue el gancho elegido cuando cambia de lugar con una alternativa", () => {
    const before = script();
    const after = script({
      ganchos: [{ dice: "Mirá la hora de las dos.", placa: "La hora", angulo: "Prueba" }],
      variantes: [{ ...before.ganchos[0], angulo: "" }],
    });
    const changes = passages(compareContents("scripts", before, after), "openings");
    expect(changes.map(({ from, to }) => [from, to])).toEqual([
      [1, 0],
      [0, 1],
    ]);
    expect(changes.some(({ kind }) => kind === "moved")).toBe(true);
  });
});

describe("Recuperar piezas de otra versión", () => {
  const recover = (picks: Pick[], current: object = script(), source: object = script()) =>
    contentFrom(
      "scripts",
      applyPicks(piecesOf("scripts", { ...current }), piecesOf("scripts", { ...source }), picks),
    ) as ReturnType<typeof script>;

  it("devuelve el mismo contenido si nadie elige nada", () => {
    expect(recover([])).toEqual(script());
    const onlyExtras = script({ cierre: "", cierre_tomas: undefined });
    expect(recover([], onlyExtras)).toMatchObject({ cierre: "", cierres_extra: ["Guardalo para la próxima."] });
  });

  it("trae solo el gancho, con su placa y su cámara, y conserva el cuerpo", () => {
    const current = script({ ganchos: [{ dice: "Otro gancho.", placa: "Otro" }], partes: [{ texto: "Otro cuerpo." }] });
    const result = recover([{ list: "openings", from: 0, place: { over: 0 } }], current);
    expect(result.ganchos).toEqual(script().ganchos);
    expect(result.partes).toEqual([{ texto: "Otro cuerpo." }]);
  });

  it("pone varias frases donde se eligió, sin que una corra a las otras", () => {
    const current = lines("Uno.", "Dos.", "Tres.");
    const source = lines("Antes.", "Medio.", "Final.");
    const result = recover(
      [
        { list: "lines", from: 0, place: { before: 0 } },
        { list: "lines", from: 1, place: { over: 1 } },
        { list: "lines", from: 2, place: { before: 3 } },
        { list: "lines", remove: 0 },
      ],
      current,
      source,
    );
    expect(result.partes.map(({ texto }) => texto)).toEqual(["Antes.", "Medio.", "Tres.", "Final."]);
  });

  it("recupera una oración de una descripción sin pegarla a la siguiente", () => {
    const current = script({ descripcion: "Primera. Segunda." });
    const source = script({ descripcion: "Una suelta." });
    expect(recover([{ list: "description", from: 0, place: { before: 1 } }], current, source).descripcion).toBe(
      "Primera. Una suelta. Segunda.",
    );
  });

  it("no acepta una frase que no está ni dos cambios sobre la misma", () => {
    for (const picks of [
      [{ list: "lines", from: 9, place: { over: 0 } }],
      [{ list: "lines", from: 0, place: { over: 9 } }],
      [{ list: "lines", from: 0, place: { before: 9 } }],
      [{ list: "body", from: 0, place: { over: 0 } }],
      [{ field: "inventado" }],
      [
        { list: "lines", from: 0, place: { over: 0 } },
        { list: "lines", remove: 0 },
      ],
    ] satisfies Pick[][])
      expect(() => recover(picks), JSON.stringify(picks)).toThrow(PickError);
  });
});
