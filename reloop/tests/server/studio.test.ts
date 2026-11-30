// @vitest-environment node
/** The Estudio: stories and carousels (`studio.py` builds them; the page marks, comments, changes versions and approves). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let online: TestServer;

beforeAll(async () => {
  reloop = await startTestServer({ LOCAL_MODE: "1", OWNER_NAME: "Guido" });
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await online.stop();
});

type Piece = {
  id: string;
  tipo: string;
  dia: string;
  hora: string;
  version: number;
  estado: string;
  placas: { n: number }[];
  comentarios: { id: string; color: string }[];
};

const piece = {
  tipo: "carrusel",
  fecha: "2026-11-30",
  titulo: "Mi carrusel",
  placas: [{ rol: "portada" }, { rol: "cierre", archivo: "abcdefabcd" }],
};

describe("pieces", () => {
  it("creates one, lists it and reads it", async () => {
    const [created, body] = await reloop.json<{ pieza: Piece }>("POST", "/api/studio/pieces", {
      json: { pieza: piece },
    });
    expect(created).toBe(200);
    expect([
      body.pieza.tipo,
      body.pieza.dia,
      body.pieza.hora,
      body.pieza.version,
      body.pieza.placas.map((slide) => slide.n),
    ]).toEqual(["carrusel", "lun", "19:00", 1, [1, 2]]);
    const [listed, list] = await reloop.json<{ piezas: { id: string; portada: string; n: number }[] }>(
      "GET",
      "/api/studio/pieces?type=carrusel",
    );
    expect([listed, list.piezas.find((row) => row.id === body.pieza.id)]).toMatchObject([
      200,
      { portada: "abcdefabcd", n: 2 },
    ]);
    const [read, again] = await reloop.json<{ pieza: Piece }>("GET", `/api/studio/piece/${body.pieza.id}`);
    expect([read, again.pieza.id]).toEqual([200, body.pieza.id]);
  });

  it("changes the status, comments, makes a new version and goes back to the first", async () => {
    const [, { pieza }] = await reloop.json<{ pieza: Piece }>("POST", "/api/studio/pieces", { json: { pieza: piece } });
    const [patched, afterPatch] = await reloop.json<{ pieza: Piece }>("PATCH", `/api/studio/piece/${pieza.id}`, {
      json: { estado: "aprobado" },
    });
    expect([patched, afterPatch.pieza.estado]).toEqual([200, "aprobado"]);
    const [commented, afterComment] = await reloop.json<{ pieza: Piece; cid: string }>(
      "POST",
      `/api/studio/piece/${pieza.id}/comment`,
      {
        json: { placa: 1, text: "Más grande" },
      },
    );
    expect([commented, afterComment.pieza.comentarios[0]!.color, typeof afterComment.cid]).toEqual([
      200,
      "#22C55E",
      "string",
    ]);
    const [versioned, afterVersion] = await reloop.json<{ pieza: Piece }>(
      "POST",
      `/api/studio/piece/${pieza.id}/version`,
      {
        json: { placas: [{ rol: "nueva" }], cambio: "Más corta", resolver: [afterComment.cid] },
      },
    );
    expect([versioned, afterVersion.pieza.version, afterVersion.pieza.estado]).toEqual([200, 2, "revisar"]);
    const [reverted, afterRevert] = await reloop.json<{ pieza: Piece }>(
      "POST",
      `/api/studio/piece/${pieza.id}/revert`,
      {
        json: { version: 1 },
      },
    );
    expect([reverted, afterRevert.pieza.version, afterRevert.pieza.placas.length]).toEqual([200, 3, 2]);
    const [deleted, afterDelete] = await reloop.json<{ pieza: Piece }>(
      "DELETE",
      `/api/studio/piece/${pieza.id}/comment?cid=${afterComment.cid}`,
    );
    expect([deleted, afterDelete.pieza.comentarios]).toEqual([200, []]);
  });

  it("refuses a bad piece, a malformed body, a missing piece and a version that is not saved", async () => {
    expect(await reloop.json("POST", "/api/studio/pieces", { json: { pieza: { ...piece, tipo: "reel" } } })).toEqual([
      400,
      { error: "El tipo tiene que ser «historias» o «carrusel»" },
    ]);
    expect(
      await reloop.json("POST", "/api/studio/pieces", { body: "[]", headers: { "content-type": "application/json" } }),
    ).toEqual([400, { error: "El pedido vino vacío o mal armado" }]);
    expect(await reloop.json("GET", "/api/studio/piece/e0123456789")).toEqual([404, { error: "Esa pieza no existe" }]);
    const [, { pieza }] = await reloop.json<{ pieza: Piece }>("POST", "/api/studio/pieces", { json: { pieza: piece } });
    expect(await reloop.json("POST", `/api/studio/piece/${pieza.id}/revert`, { json: { version: 7 } })).toEqual([
      404,
      { error: "Esa versión ya no está guardada (guardamos las últimas 10)" },
    ]);
    expect(await reloop.json("GET", "/api/studio/pieces?from=ayer")).toEqual([
      400,
      { error: "Las fechas van como AAAA-MM-DD" },
    ]);
    expect(await reloop.json("GET", "/api/studio/otra")).toEqual([404, { error: "no existe" }]);
  });

  it("needs the owner", async () => {
    expect(await online.json("GET", "/api/studio/pieces")).toEqual([
      404,
      { error: "Ruta desconocida: GET /api/studio/pieces" },
    ]);
  });
});
