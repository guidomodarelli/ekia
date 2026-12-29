// @vitest-environment node
/** What counts as the same correction, how far it reaches and what is never suggested. */
import { describe, expect, it } from "vitest";
import { MORE_REQUESTS, SELECTION_REQUESTS } from "../../web/src/app/document-chat/selection-actions.tsx";
import {
  REPEATED_FROM,
  RULE_OF_REQUEST,
  suggestionsFor,
  type CorrectedDocument,
} from "../../web/src/comun/corrections.ts";
import { ownerName, preferencesFor, sameRule, type Preference } from "../../web/src/comun/preferences.ts";

const issue =
  "ERROR: la corrección repetida no se cuenta como se ve. POR QUÉ: sugerir de más es ruido y de menos obliga a repetir. " +
  "CÓMO: revisá comun/corrections.ts.";
const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`;
const script = (text: string) => ({ titulo: "Turnos", ganchos: [{ dice: "Hola." }], partes: [{ texto: text }] });
const edit = (before: string, after: string, day = 1) => ({
  before: script(before),
  after: script(after),
  at: at(day),
});

const document = (id: string, changes: Partial<CorrectedDocument> = {}): CorrectedDocument => ({
  kind: "scripts",
  id,
  owner: null,
  title: `Guion ${id}`,
  edits: [],
  asked: [],
  ...changes,
});
const used = edit("Podés utilizar la agenda.", "Podés usar la agenda.");
const suggested = (open: CorrectedDocument, others: CorrectedDocument[] = [], known: { text: string }[] = []) =>
  suggestionsFor(open, [open, ...others], known, []);

const lines = (word: string) => ({
  partes: ["la agenda", "el turno", "la lista", "el aviso"].map((what) => ({ texto: `Vas a ${word} ${what}.` })),
});
const ask = (...texts: string[]) => texts.map((text, index) => ({ text, at: at(index + 1) }));
const south = (id: string) => document(id, { owner: "ana/sur", edits: [used] });
const north = (id: string) => document(id, { owner: "ana/norte", edits: [used] });
const preference = (id: string, scope: Preference["scope"], target: string, text: string): Preference => ({
  id,
  scope,
  target,
  text,
  key: id,
  at: at(1),
});

describe("words changed again and again", () => {
  it("suggests them from the third time, with where they were", () => {
    const twice = document("a", { edits: [used, edit("Vas a utilizar esto.", "Vas a usar esto.", 2)] });
    expect(suggested(twice), `${issue}`).toEqual([]);
    const third = edit("Conviene <em>utilizar</em> una sola lista.", "Conviene <em>usar</em> una sola lista.", 3);
    const [one, ...rest] = suggested({ ...twice, edits: [...twice.edits, third] });
    expect(rest, `${issue}`).toEqual([]);
    expect(one, `${issue}`).toMatchObject({
      text: "Usá «usar» en lugar de «utilizar».",
      scope: "document",
      target: "scripts/a",
      times: REPEATED_FROM,
      documents: 1,
    });
    expect(one!.examples[0], `${issue}`).toMatchObject({ id: "a", at: at(3), text: "Conviene usar una sola lista." });
  });

  it("a word taken out is a rule too", () => {
    const edits = [1, 2, 3].map((day) => edit("Esto es básicamente una agenda.", "Esto es una agenda.", day));
    expect(suggested(document("a", { edits })), `${issue}`).toMatchObject([{ text: "No uses «básicamente»." }]);
  });

  it("the same change all over one text is one decision", () => {
    const edits = [{ before: lines("utilizar"), after: lines("usar"), at: at(1) }];
    expect(suggested(document("a", { edits })), `${issue}`).toEqual([]);
  });

  it("going back to the first words starts again", () => {
    const back = edit("Podés usar la agenda.", "Podés utilizar la agenda.", 3);
    const edits = [used, { ...used, at: at(2) }, back, { ...used, at: at(4) }];
    expect(suggested(document("a", { edits })), `${issue}`).toEqual([]);
  });

  it.each([
    ["figures", "Tenés 15 turnos.", "Tenés 20 turnos."],
    ["grammar", "Mirá la agenda.", "Mirá una agenda."],
    ["signs", "Mirá, la agenda.", "Mirá la agenda"],
    ["a phrase written again", "Abrí la agenda y mirá.", "Cuando termines el día contá cuántas personas faltaron."],
  ])("%s say nothing about how to write", (_name, before, after) => {
    const edits = [1, 2, 3].map((day) => edit(before, after, day));
    expect(suggested(document("a", { edits })), `${issue}`).toEqual([]);
  });
});

describe("the same request again and again", () => {
  it("reads the same request with other marks, and keeps its words", () => {
    const asked = ask("Más corto", "hacelo más corto, por favor", "MAS CORTO!");
    expect(suggested(document("a", { asked })), `${issue}`).toMatchObject([{ text: "MAS CORTO!", times: 3 }]);
  });

  it("the opposite is not the same", () => {
    expect(suggested(document("a", { asked: ask("con música", "sin música", "más música") })), `${issue}`).toEqual([]);
  });

  it("questions, thanks and requests for options correct nothing", () => {
    for (const text of [
      "¿Se entiende?",
      "qué te parece",
      "Dale, gracias",
      "Otra versión",
      SELECTION_REQUESTS.alternatives.text,
    ])
      expect(suggested(document("a", { asked: ask(text, text, text) })), `${issue} ${text}`).toEqual([]);
  });

  it("a button says it as a rule, and every button is told apart", () => {
    const asked = ask(...Array.from({ length: 3 }, () => SELECTION_REQUESTS.shorten.text));
    expect(suggested(document("a", { asked })), `${issue}`).toMatchObject([{ text: "Escribí frases más cortas." }]);
    const buttons = [...Object.values(SELECTION_REQUESTS), ...MORE_REQUESTS.map(({ request }) => request)].map(
      ({ text }) => text,
    );
    expect(
      Object.keys(RULE_OF_REQUEST).sort(),
      "ERROR: un pedido del menú no dice si corrige algo. POR QUÉ: contaría el texto del botón como una regla. CÓMO: sumalo a RULE_OF_REQUEST en comun/corrections.ts.",
    ).toEqual(buttons.sort());
  });
});

describe("how far a suggestion reaches", () => {
  it("stays in the project where it happened", () => {
    expect(suggested(south("a"), [south("b"), south("c")]), `${issue}`).toMatchObject([
      { scope: "project", target: "ana/sur", times: 3, documents: 3 },
    ]);
    const elsewhere = document("z", { owner: "ana/norte" });
    expect(suggested(elsewhere, [south("a"), south("b"), south("c")]), `${issue}`).toEqual([]);
  });

  it("is about the person when it happened in several projects", () => {
    expect(suggested(south("a"), [south("b"), north("c")]), `${issue}`).toMatchObject([
      { scope: "profile", target: "ana" },
    ]);
  });

  it("a rule that is there or was ignored does not come back", () => {
    const all = [south("a"), south("b"), south("c")];
    const { key } = suggested(all[0]!, all.slice(1))[0]!;
    expect(suggested(all[0]!, all.slice(1), [{ text: "usá usar en lugar de utilizar" }]), `${issue}`).toEqual([]);
    const no = { key, scope: "project", target: "ana/sur" } as const;
    expect(suggestionsFor(all[0]!, all, [], [no]), `${issue}`).toEqual([]);
    expect(suggestionsFor(all[0]!, all, [], [{ ...no, target: "ana/norte" }]), `${issue}`).toHaveLength(1);
  });
});

describe("what applies to a document", () => {
  const all = [
    preference("1", "profile", "ana", "Hablá de vos"),
    preference("2", "project", "ana/sur", "Más corto"),
    preference("3", "document", "scripts/a", "Contalo en primera persona"),
    preference("4", "project", "ana/sur", "Hablá de vos."),
  ];
  const texts = (id: string, owner: string | null) =>
    preferencesFor({ kind: "scripts", id, owner }, all).map((one) => one.id);

  it("goes from the narrowest to the widest, says each rule once and never crosses to another project", () => {
    expect(texts("a", "ana/sur")).toEqual(["3", "2", "1"]);
    expect(texts("b", "ana/norte")).toEqual(["1"]);
    expect(texts("b", "bruno/sur")).toEqual([]);
    expect(texts("a", null)).toEqual(["3"]);
  });

  it("names are written as the kit does", () => {
    expect(["Taller Sur", " Ñandú ", "¡!"].map(ownerName)).toEqual(["taller-sur", "nandu", ""]);
    expect(sameRule({ text: "Sin música" }, { text: "Con música" })).toBe(false);
  });
});
