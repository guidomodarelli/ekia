/**
 * The Studio's pure rules (`web/src/app/routes/studio/studio-model.ts`): the request for Claude from each source, which
 * slides and comments a version shows, what the footer counts, the downloads' names, the address and the request that
 * waits for its piece.
 */
import { describe, expect, it } from "vitest";
import {
  PENDING_REQUEST_LIFETIME_MS,
  buildRequest,
  commentsOfSlide,
  downloadBaseName,
  newPieceForRequest,
  parseStudioHash,
  pendingCommentCount,
  pieceHash,
  redoRequest,
  slidesOf,
  versionNumbers,
  type PendingRequest,
  type StudioPiece,
} from "../../web/src/app/routes/studio/studio-model.ts";

const slide = (archivo: string) => ({ n: 1, archivo, mime: "image/jpeg" as const });

const PIECE: StudioPiece = {
  id: "e0123456789",
  tipo: "carrusel",
  titulo: "Cinco errores",
  estado: "revisar",
  version: 2,
  placas: [slide("a1a1a1a1a1"), slide("b2b2b2b2b2")],
  versiones: [
    { version: 1, placas: [slide("c3c3c3c3c3")] },
    { version: 2, placas: [slide("a1a1a1a1a1"), slide("b2b2b2b2b2")] },
  ],
  comentarios: [
    { id: "old", version: 1, placa: 1, text: "De la versión 1", resuelto: false },
    { id: "fixed", version: 1, placa: 1, text: "Lo arregló", resuelto: true, resuelto_en: 2 },
    { id: "now", version: 2, placa: 1, text: "Pendiente", resuelto: false },
    { id: "other", version: 2, placa: 2, text: "En la otra placa", resuelto: false },
    { id: "done", version: 2, placa: 2, text: "Ya está", resuelto: true, resuelto_en: 2 },
  ],
};

describe("the request for Claude", () => {
  const video = { vid: "a1a1a1a1a1", title: "Mi podcast" };

  it("from one of your videos names it, and adds what you want when you wrote it", () => {
    expect(buildRequest({ mode: "carrusel", source: "video", idea: "", video, captureIds: [], author: "" })).toEqual({
      ok: true,
      text: 'Armame un carrusel en el Estudio de Reloop con mi video "Mi podcast" (Reloop a1a1a1a1a1).',
    });
    expect(
      buildRequest({
        mode: "historias",
        source: "video",
        idea: "  la parte   del final ",
        video,
        captureIds: [],
        author: "",
      }),
    ).toEqual({
      ok: true,
      text: 'Armame una secuencia de historias en el Estudio de Reloop con mi video "Mi podcast" (Reloop a1a1a1a1a1). Lo que quiero: la parte del final',
    });
  });

  it("without a video chosen asks for it", () => {
    expect(
      buildRequest({ mode: "carrusel", source: "video", idea: "", video: null, captureIds: [], author: "" }),
    ).toEqual({
      ok: false,
      problem: "Elegí el video del que sale.",
      focusIdea: false,
    });
  });

  it("from a topic needs three words, and says educational for a carousel", () => {
    expect(
      buildRequest({ mode: "carrusel", source: "tema", idea: "edición", video: null, captureIds: [], author: "" }),
    ).toEqual({ ok: false, problem: "Contá un poco más: con una o dos frases alcanza.", focusIdea: true });
    expect(
      buildRequest({
        mode: "carrusel",
        source: "tema",
        idea: "cómo editar rápido",
        video: null,
        captureIds: [],
        author: "",
      }),
    ).toEqual({
      ok: true,
      text: "Armame un carrusel educativo en el Estudio de Reloop sobre esto: cómo editar rápido",
    });
    expect(
      buildRequest({
        mode: "historias",
        source: "tema",
        idea: "mi semana grabando",
        video: null,
        captureIds: [],
        author: "",
      }),
    ).toEqual({
      ok: true,
      text: "Armame una secuencia de historias en el Estudio de Reloop sobre esto: mi semana grabando",
    });
  });

  it("inspired by another creator needs a capture and names the author and the captures", () => {
    expect(
      buildRequest({ mode: "historias", source: "inspirado", idea: "", video: null, captureIds: [], author: "" }),
    ).toEqual({ ok: false, problem: "Arrastrá al menos una captura de lo que te gustó.", focusIdea: false });
    expect(
      buildRequest({
        mode: "carrusel",
        source: "inspirado",
        idea: "mi rutina",
        video: null,
        captureIds: ["a1a1a1a1a1", "b2b2b2b2b2"],
        author: " @otra ",
      }),
    ).toEqual({
      ok: true,
      text: "Armame un carrusel en el Estudio de Reloop inspirado en otro creador (@otra). Mirá las capturas que subí a Reloop (a1a1a1a1a1, b2b2b2b2b2): tomá la estructura y el ritmo, no sus textos. Mi tema: mi rutina",
    });
  });

  it("to redo a piece names it with its title", () => {
    expect(redoRequest(PIECE)).toBe(
      'Hacé de nuevo la pieza e0123456789 del Estudio ("Cinco errores") con mis comentarios.',
    );
    expect(redoRequest({ ...PIECE, titulo: "" })).toContain('("sin título")');
  });
});

describe("a piece's versions, slides and comments", () => {
  it("shows the last version's slides, or an older one's while it is viewed", () => {
    expect(slidesOf(PIECE, null).map((each) => each.archivo)).toEqual(["a1a1a1a1a1", "b2b2b2b2b2"]);
    expect(slidesOf(PIECE, 1).map((each) => each.archivo)).toEqual(["c3c3c3c3c3"]);
    expect(slidesOf(PIECE, 7).map((each) => each.archivo)).toEqual(["a1a1a1a1a1", "b2b2b2b2b2"]); // no longer kept
  });

  it("lists the versions newest first", () => {
    expect(versionNumbers(PIECE)).toEqual([2, 1]);
  });

  it("a slide's comments are this version's and the ones Claude fixed in it, the pending ones first", () => {
    expect(commentsOfSlide(PIECE, 1).map((comment) => comment.id)).toEqual(["now", "fixed"]);
    expect(commentsOfSlide(PIECE, 2).map((comment) => comment.id)).toEqual(["other", "done"]);
  });

  it("counts the comments still for Claude in the last version", () => {
    expect(pendingCommentCount(PIECE)).toBe(2);
    expect(pendingCommentCount({ ...PIECE, comentarios: [] })).toBe(0);
  });

  it("names the downloads after the title, without accents or symbols", () => {
    expect(downloadBaseName("¡Cinco errores al editar: cómo arreglarlos!")).toBe(
      "cinco-errores-al-editar-como-arreglarlos",
    );
    expect(downloadBaseName("Cinco errores al editar un reel: cómo arreglarlos")).toBe(
      "cinco-errores-al-editar-un-reel-como-arr",
    );
    expect(downloadBaseName("")).toBe("pieza");
    expect(downloadBaseName("👀")).toBe("pieza");
  });
});

describe("the Studio's address", () => {
  it("reads the old page's hash: the home or a piece", () => {
    expect(parseStudioHash("")).toEqual({ view: "home" });
    expect(parseStudioHash("/")).toEqual({ view: "home" });
    expect(parseStudioHash("/pieza/e0123456789")).toEqual({ view: "piece", id: "e0123456789" });
    expect(parseStudioHash("/pieza/no-es-un-id")).toEqual({ view: "home" });
    expect(pieceHash("e0123456789")).toBe("/pieza/e0123456789");
  });
});

describe("the request that waits for its piece", () => {
  const now = Date.UTC(2026, 10, 29, 12);
  const pending = (known: string[] | null, ageMs = 0): PendingRequest => ({
    t: now - ageMs,
    modo: "carrusel",
    p: "Armame…",
    conocidos: known,
  });
  const pieces = [{ id: "e0000000001" }, { id: "e0000000002" }, { id: "e0000000003" }];

  it("opens the last piece that was not there when it was copied", () => {
    expect(newPieceForRequest(pending(["e0000000001"]), pieces, now)).toEqual({
      kind: "arrived",
      piece: { id: "e0000000003" },
    });
  });

  it("learns the pieces there were when the list had not arrived yet", () => {
    expect(newPieceForRequest(pending(null), pieces, now)).toEqual({
      kind: "learned",
      request: pending(["e0000000001", "e0000000002", "e0000000003"]),
    });
  });

  it("keeps waiting while nothing new arrives, and forgets it after three hours", () => {
    expect(newPieceForRequest(pending(pieces.map((each) => each.id)), pieces, now)).toEqual({ kind: "waiting" });
    expect(newPieceForRequest(pending([], PENDING_REQUEST_LIFETIME_MS + 1), pieces, now)).toEqual({ kind: "none" });
    expect(newPieceForRequest(null, pieces, now)).toEqual({ kind: "none" });
  });
});
