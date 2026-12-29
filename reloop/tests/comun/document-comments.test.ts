import { describe, expect, it } from "vitest";
import {
  commentPlace,
  isChangeIn,
  locatedComments,
  type DocumentComment,
} from "../../web/src/comun/document-comments.ts";

const script = (...lines: string[]) => ({ ganchos: [{ dice: "" }], partes: lines.map((texto) => ({ texto })) });

const place = (before: string, after: string) => ({
  field: "body-1",
  name: "Línea 1",
  before,
  after,
  alone: true,
  version: "1",
});
const comment = (id: string, quote: string, before: string, after: string): DocumentComment => ({
  id,
  author: "person",
  text: id,
  at: "",
  quote,
  place: { field: "body-1", name: "Línea 1", before, after, alone: true, version: "1" },
  revision: 1,
  replies: [],
});

const fieldNow = (lines: string[], quote: string, before: string, after: string) =>
  commentPlace("scripts", script(...lines), { quote, place: place(before, after) }, "2")?.field.id ?? null;

describe("a change that answers a comment", () => {
  const change = { part: "body", from: "la hora", to: "la fecha", left: 0, there: 1 };

  it("identifies the chosen source even when it replaces another identical line", () => {
    const first = { ...change, left: 1, unit: { list: "lines" as const, from: 0 } };
    const text = script("la hora", "la fecha");
    const help = "ERROR: se resolvió otra frase idéntica. CÓMO: revisá la selección en isChangeIn.";
    expect(isChangeIn("scripts", text, first, [{ list: "lines", from: 0, place: { over: 1 } }]), `${help}`).toBe(true);
    expect(isChangeIn("scripts", text, first, [{ list: "lines", from: 1, place: { over: 1 } }]), `${help}`).toBe(false);
    expect(isChangeIn("scripts", text, first), `${help}`).toBe(false);
  });

  it("is in only when the old words left and the new ones arrived", () => {
    const help =
      "ERROR: un comentario quedaría resuelto a medias. CÓMO: revisá isChangeIn en comun/document-comments.ts.";
    expect(isChangeIn("scripts", script("Mirá la fecha."), change), `${help}`).toBe(true);
    expect(isChangeIn("scripts", script("Mirá la fecha.", "Y la hora."), change), `${help}`).toBe(false);
    expect(isChangeIn("scripts", script("Mirá la foto."), change), `${help}`).toBe(false);
  });
});

describe("the place of a comment after its phrase was rewritten", () => {
  const help =
    "ERROR: el comentario se perdió o pasó a otra frase. CÓMO: revisá commentPlace en comun/document-comments.ts.";

  it("follows its words while one of their sides is the same", () => {
    expect(
      fieldNow(["Algo nuevo.", "Compará siempre la hora real."], "la hora", "Comparásiempre", "exacta."),
      `${help}`,
    ).toBe("body-2");
    expect(fieldNow(["Y mirá la hora exacta."], "la hora", "Comparásiempre", "exacta."), `${help}`).toBe("body-1");
  });

  it("stays without a place when what is left beside them could be of any phrase", () => {
    expect(fieldNow(["Es la hora de comer."], "la hora", "Es", "exacta."), `${help}`).toBeNull();
    expect(fieldNow(["Es la hora de comer."], "la hora", "Comparásiempre", "exacta."), `${help}`).toBeNull();
    const twice = ["Compará siempre la hora real.", "Compará siempre la hora local."];
    expect(fieldNow(twice, "la hora", "Comparásiempre", "exacta."), `${help}`).toBeNull();
  });
});

describe("the comments that may ask for different things", () => {
  it("are the ones that share words, not the ones of the same line", () => {
    const located = locatedComments(
      "scripts",
      script("Mirá la hora y el nombre."),
      "1",
      [
        comment("hour", "la hora", "Mirá", "yelnombre."),
        comment("both", "hora y el", "Mirála", "nombre."),
        comment("name", "nombre", "Mirálahorayel", "."),
      ],
      [],
    );
    expect(
      located.map(({ overlaps }) => overlaps),
      "ERROR: se avisa un conflicto que no existe, o se calla uno. CÓMO: revisá locatedComments en comun/document-comments.ts.",
    ).toEqual([["both"], ["hour"], []]);
  });
});
