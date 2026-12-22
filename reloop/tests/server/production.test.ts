// @vitest-environment node
/** Exercises production across tabs against the actual local Worker. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

const memoryError =
  "ERROR: Se duplicó, se perdió o no se pudo borrar algo que Claude recuerda. POR QUÉ: La lista tiene que mostrar lo que se aplica y nada más. CÓMO: Revisá savePreference y forgetPreference en production/workspace.ts.";
const localError =
  "ERROR: El espacio local quedó expuesto o la página remota perdió su marca. POR QUÉ: La biblioteca compartida no tiene acceso a las herramientas de esta computadora. CÓMO: Revisá LOCAL_MODE en routes/pages.ts y la ruta /api/production.";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});

const rule = { text: "Mantené el título grande", source: "Opinión en el segundo 8" };
const preferenceUrl = "/api/production/preferences/45ab7890ab123456";

describe("production workspace", () => {
  it("starts without inventing projects or preferences", async () => {
    expect(
      await server.json("GET", "/api/production"),
      "ERROR: Se inventó información al abrir el espacio vacío. POR QUÉ: Ninguna preferencia debería activarse por defecto. CÓMO: Revisá la lectura inicial de production/workspace.ts.",
    ).toStrictEqual([200, { projects: [], preferences: [] }]);
  });
  it("remembers something once, forgets it and lets the person undo it", async () => {
    const [status, saved] = await server.json("PUT", preferenceUrl, { json: rule });
    expect(status, `${memoryError}`).toBe(200);
    expect(saved, `${memoryError}`).toMatchObject(rule);
    expect(await server.json("PUT", preferenceUrl, { json: rule }), `${memoryError}`).toStrictEqual([200, saved]);
    const [, repeated] = await server.json("PUT", "/api/production/preferences/99ab7890ab123456", {
      json: { ...rule, text: " mantené el título GRANDE " },
    });
    expect(repeated, `${memoryError}`).toStrictEqual(saved);
    expect((await server.json("GET", "/api/production"))[1].preferences, `${memoryError}`).toStrictEqual([saved]);
    for (const attempt of ["first", "repeated"])
      expect((await server.json("DELETE", preferenceUrl))[0], `${memoryError} (${attempt})`).toBe(200);
    expect((await server.json("GET", "/api/production"))[1].preferences, `${memoryError}`).toStrictEqual([]);
    await server.json("PUT", preferenceUrl, { json: rule });
    expect((await server.json("GET", "/api/production"))[1].preferences, `${memoryError}`).toHaveLength(1);
  });
  it.each([
    { ...rule, text: " " },
    { ...rule, source: "" },
    { ...rule, text: "a".repeat(1501) },
  ])("rejects something to remember without its words or its origin", async (draft) => {
    expect((await server.json("PUT", preferenceUrl, { json: draft }))[0], `${memoryError}`).toBe(400);
  });
  it("keeps the workspace local", async () => {
    const remote = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "test-secret" });
    try {
      expect(await (await remote.request("GET", "/")).text(), `${localError}`).toContain(
        "<title>Biblioteca | Reloop</title>",
      );
      expect((await remote.json("GET", "/api/production"))[0], `${localError}`).toBe(404);
    } finally {
      await remote.stop();
    }
  });
});

it("marks cloud pages explicitly so the browser can skip local production calls", async () => {
  const remote = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "test-secret" });
  try {
    const html = await (await remote.request("GET", "/")).text();
    expect(html, `${localError}`).toContain("<head><script>window.RELOOP_LOCAL=0</script>");
  } finally {
    await remote.stop();
  }
});
