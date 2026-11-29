// @vitest-environment node
/** Guiones: the scripts Claude writes (`preproduction.py`), what the page edits, the trash and the speaking pace. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let felia: TestServer;
let online: TestServer;
const SCRIPT_ID = "20261129-120000";

const script = {
  titulo: "Un <b>guion</b>",
  ganchos: [{ dice: "Hola <em>vos</em>", sugerido: true }, { dice: "Otro gancho" }],
  partes: [
    { texto: "Primera línea", formato: "cara" },
    { texto: "Segunda", formato: "inventado" },
  ],
  cierre: "¿Y vos?",
  segundos: 30,
};

beforeAll(async () => {
  felia = await startTestServer();
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await felia.stop();
  await online.stop();
});

type Script = {
  id: string;
  titulo: string;
  ganchos: { dice: string; sugerido: boolean }[];
  partes: { formato: string }[];
  estado: string;
  editado: number;
};

describe("scripts", () => {
  it("saves what Claude sends, cleaned, and lists it", async () => {
    const [saved, body] = await felia.json<Script>("PUT", `/api/preproduction/scripts/${SCRIPT_ID}`, { json: script });
    expect(saved).toBe(200);
    expect([body.titulo, body.ganchos[0]!.dice, body.partes[1]!.formato, body.estado]).toEqual([
      "Un <em>guion</em>",
      "Hola <em>vos</em>",
      "cara",
      "por grabar",
    ]);
    const [listed, list] = await felia.json<{ guiones: { id: string; palabras: number }[]; ritmoPorDefecto: number }>(
      "GET",
      "/api/preproduction",
    );
    expect([listed, list.ritmoPorDefecto, list.guiones.map((row) => row.id)]).toEqual([200, 2.7, [SCRIPT_ID]]);
    expect(list.guiones[0]!.palabras).toBe(7);
  });

  it("edits from the page, and answers 409 with the current script when Claude saved in between", async () => {
    const [, current] = await felia.json<Script>("GET", `/api/preproduction/scripts/${SCRIPT_ID}`);
    const [edited, afterEdit] = await felia.json<Script>("POST", `/api/preproduction/scripts/${SCRIPT_ID}`, {
      json: { estado: "grabado", editado_base: current.editado },
    });
    expect([edited, afterEdit.estado]).toEqual([200, "grabado"]);
    const [conflict, body] = await felia.json<{ conflicto: boolean; guion: Script }>(
      "POST",
      `/api/preproduction/scripts/${SCRIPT_ID}`,
      {
        json: { estado: "por grabar", editado_base: current.editado - 100 },
      },
    );
    expect([conflict, body.conflicto, body.guion.estado]).toEqual([409, true, "grabado"]);
  });

  it("refuses a script without hooks and a missing one", async () => {
    expect(await felia.json("PUT", "/api/preproduction/scripts/20261129-130000", { json: { titulo: "x" } })).toEqual([
      400,
      { error: "Al guion le faltan los ganchos o las partes" },
    ]);
    expect(await felia.json("GET", "/api/preproduction/scripts/20261129-130000")).toEqual([
      404,
      { error: "Ese guion no existe (¿lo borraste?)" },
    ]);
    expect(await felia.json("GET", "/api/preproduction/nada")).toEqual([404, { error: "No encontrado" }]);
  });

  it("sends to the trash and brings back", async () => {
    const [deleted, afterDelete] = await felia.json<{ borrados: number; guiones: unknown[] }>(
      "POST",
      "/api/preproduction/delete",
      { json: { ids: [SCRIPT_ID] } },
    );
    expect([deleted, afterDelete.borrados, afterDelete.guiones]).toEqual([200, 1, []]);
    const [restored, afterRestore] = await felia.json<{ restaurados: number }>("POST", "/api/preproduction/restore", {
      json: { ids: [SCRIPT_ID, "x"] },
    });
    expect([restored, afterRestore.restaurados]).toEqual([200, 1]);
  });

  it("needs the computer", async () => {
    expect(await online.json("GET", "/api/preproduction")).toEqual([
      404,
      { error: "Ruta desconocida: GET /api/preproduction" },
    ]);
  });
});

describe("pace", () => {
  it("keeps a human pace and refuses another", async () => {
    const [saved, pace] = await felia.json<{ valor: number }>("PUT", "/api/preproduction/pace", {
      json: { valor: 2.456, fuente: "video" },
    });
    expect([saved, pace.valor]).toEqual([200, 2.46]);
    expect(await felia.json("PUT", "/api/preproduction/pace", { json: { valor: 9 } })).toEqual([
      400,
      { error: "Ese ritmo no parece de una persona hablando (de 1,2 a 5 palabras por segundo)" },
    ]);
    expect(await felia.json("DELETE", "/api/preproduction/pace")).toEqual([200, { ok: true }]);
  });

  it("a body that is not JSON is a 400 with the parser's message", async () => {
    const [status, body] = await felia.json<{ error: string }>("PUT", "/api/preproduction/pace", {
      body: "{",
      headers: { "content-type": "application/json" },
    });
    expect(status).toBe(400);
    expect(body.error.length).toBeGreaterThan(0);
  });
});
