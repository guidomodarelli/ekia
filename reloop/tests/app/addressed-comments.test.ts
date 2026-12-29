/** Which comments each change of a proposal says it answers. */
import { describe, expect, it } from "vitest";
import type { AddressedComments, DocumentComment } from "../../web/src/comun/document-comments.ts";
import { addressedComments, commentsAbout } from "../../web/src/app/history/addressed-comments.ts";

const HELP =
  "ERROR: un cambio dice que resuelve un comentario que no es suyo. CÓMO: revisá app/history/addressed-comments.ts.";
const comment = (id: string, text: string): DocumentComment => ({
  id,
  text,
  author: "person",
  at: "2026-12-29T12:00:00.000Z",
  quote: "Borrá la vieja.",
  place: { field: "body-1", name: "Línea 1", before: "", after: "", alone: true, version: "1" },
  revision: 1,
  replies: [],
});
const comments = [comment("one", "Decí cuál"), comment("two", "Más corto"), comment("three", "Sin eso")];
const address = (ids: string[], part: string, from: string, to: string): AddressedComments => ({
  comments: ids,
  change: { part, from, to, left: 0, there: 1 },
});

describe("Los comentarios que atiende cada cambio", () => {
  const addressed = addressedComments(
    "scripts",
    [
      address(["one", "two"], "body", "Borrá la vieja.", "Borrá la de <em>menos</em> filas."),
      address(["three"], "closing", "¿Y vos?", ""),
    ],
    comments,
  );

  it("distingue dos propuestas idénticas por su posición en el guion", () => {
    const changes = ["one", "two"].map((id, from) => {
      const item = address([id], "body", "Abrí la planilla.", "Abrí el archivo.");
      return { ...item, change: { ...item.change, unit: { list: "lines" as const, from } } };
    });
    const answers = addressedComments("scripts", changes, comments);
    const about = (index: number) => commentsAbout(answers, "lines", "", "Abrí el archivo.", index);
    expect(about(0), `${HELP}`).toEqual(["Decí cuál"]);
    expect(about(1), `${HELP}`).toEqual(["Más corto"]);
    expect(about(2), `${HELP}`).toEqual([]);
  });

  it("van con el cambio que trae sus palabras nuevas, sin mirar las marcas", () => {
    const about = commentsAbout(addressed, "lines", "Borrá la vieja.", "Borrá la de menos filas.");
    expect(about, `${HELP}`).toEqual(["Decí cuál", "Más corto"]);
  });

  it("no van con otro cambio de la misma parte ni con las mismas palabras de otra", () => {
    expect(commentsAbout(addressed, "lines", "Abrí las dos.", "Abrí una."), `${HELP}`).toEqual([]);
    expect(commentsAbout(addressed, "openings", "Borrá la vieja.", "Borrá la de menos filas."), `${HELP}`).toEqual([]);
  });

  it("al sacar palabras, van con el texto que las tenía", () => {
    expect(commentsAbout(addressed, "closings", "¿Y vos?", ""), `${HELP}`).toEqual(["Sin eso"]);
    expect(commentsAbout(addressed, "closings", "¿Cuál borrás?", ""), `${HELP}`).toEqual([]);
  });
});
