// @vitest-environment node
/** Exercises production across tabs against the actual local Worker. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

const briefHistoryError =
  "ERROR: Se perdió una revisión del proyecto o se admitió una escritura desactualizada. POR QUÉ: Dos pestañas no pueden confirmar cambios sobre la misma revisión. CÓMO: Revisá la actualización condicional de production/workspace.ts.";
const preferenceError =
  "ERROR: Se duplicó una regla o se perdió su origen o estado. POR QUÉ: La preferencia elegida se tiene que poder desactivar sin borrar su historia. CÓMO: Revisá las revisiones de preferencias en production/workspace.ts.";
const validationError =
  "ERROR: La API aceptó un proyecto inválido o amplió el alcance de una regla. POR QUÉ: Una entrada incompleta no autoriza cambios en otros proyectos o perfiles. CÓMO: Revisá las validaciones de production/workspace.ts.";
const localError =
  "ERROR: El espacio local quedó expuesto o la página remota perdió su marca. POR QUÉ: La biblioteca compartida no tiene acceso a las herramientas de esta computadora. CÓMO: Revisá LOCAL_MODE en routes/pages.ts y la ruta /api/production.";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});

const projectId = "script:20261220-123456";
const fields = {
  title: "Preparar una charla",
  profile: "ana",
  style: "kinetic",
  goal: "Consultas",
  audience: "Docentes",
  concern: "Llegar a tiempo",
  known: "Usa el celular",
  unfamiliar: "PDF",
  takeaway: "Puede preparar todo antes",
  action: "Pedir el ejemplo",
  avoid: "Asegurar resultados",
  notes: "Mostrar el documento",
  metric: "conversion",
  resources: ["story:123456789abc", "video:abcd012345"],
};
const projectUrl = "/api/production/projects/" + projectId;
const rule = {
  projectId,
  scope: "style",
  profile: "ana",
  style: "kinetic",
  text: "Mantené el título grande",
  source: "Opinión en el segundo 8",
};
const preferenceUrl = "/api/production/preferences/45ab7890ab123456";

describe("production workspace", () => {
  it("starts without inventing projects or preferences", async () => {
    expect(
      await server.json("GET", "/api/production"),
      "ERROR: Se inventó información al abrir el espacio vacío. POR QUÉ: Ninguna preferencia debería activarse por defecto. CÓMO: Revisá la lectura inicial de production/workspace.ts.",
    ).toStrictEqual([200, { projects: [], preferences: [] }]);
  });
  it("records an editorial brief, preserves its history and rejects a conflicting second tab", async () => {
    const saved = await server.json("PUT", projectUrl, { json: { revision: 0, ...fields } });
    expect(saved[0], `${briefHistoryError}`).toBe(200);
    expect(saved[1], `${briefHistoryError}`).toMatchObject({
      ...fields,
      id: projectId,
      revision: 1,
      history: [{ revision: 1 }],
    });
    const writes = await Promise.all(
      ["Otra idea", "Otro cierre"].map((goal) =>
        server.json("PUT", projectUrl, { json: { ...fields, goal, revision: 1 } }),
      ),
    );
    expect(writes.map(([status]) => status).sort(), `${briefHistoryError}`).toStrictEqual([200, 409]);
    const [, read] = await server.json("GET", "/api/production");
    expect(read.projects, `${briefHistoryError}`).toMatchObject([
      { id: projectId, revision: 2, history: [{ revision: 1 }, { revision: 2, fields: ["goal"] }] },
    ]);
  });
  it("keeps a reversible preference with its origin, and replaying a save does not duplicate it", async () => {
    const [status, saved] = await server.json("PUT", preferenceUrl, { json: rule });
    expect(status, `${preferenceError}`).toBe(200);
    expect(saved, `${preferenceError}`).toMatchObject({ ...rule, active: true, revision: 1 });
    expect(await server.json("PUT", preferenceUrl, { json: rule }), `${preferenceError}`).toStrictEqual([200, saved]);
    expect(
      (await server.json("PUT", preferenceUrl, { json: { ...rule, text: "otra" } }))[0],
      `${preferenceError}`,
    ).toBe(409);
    const disabled = await server.json("PATCH", preferenceUrl, { json: { active: false, revision: 1 } });
    expect(disabled[1], `${preferenceError}`).toMatchObject({ active: false, revision: 2 });
    expect(
      (await server.json("PATCH", preferenceUrl, { json: { active: true, revision: 1 } }))[0],
      `${preferenceError}`,
    ).toBe(409);
    const [, read] = await server.json("GET", "/api/production");
    expect(read.preferences, `${preferenceError}`).toStrictEqual([disabled[1]]);
  });
  it.each([
    { ...fields, resources: ["video:../outside"] },
    { ...fields, metric: "unknown" },
    { ...fields, title: "  " },
    { ...fields, resources: ["video:1234567890", "video:1234567890"] },
  ])("rejects invalid project data", async (draft) => {
    expect((await server.json("PUT", projectUrl, { json: { ...draft, revision: 2 } }))[0], `${validationError}`).toBe(
      400,
    );
  });
  it.each([
    { ...rule, style: "" },
    { ...rule, profile: "" },
    { ...rule, scope: "all" },
    { ...rule, text: "" },
  ])("won't broaden a missing preference scope", async (draft) => {
    expect((await server.json("PUT", preferenceUrl, { json: draft }))[0], `${validationError}`).toBe(400);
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
