// @vitest-environment node
/** The verdict of a reading belongs to the exact version it read, over the real server and a real bucket. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScriptVerdict, ScriptVerdicts, VerdictRequest } from "../../web/src/comun/script-verdicts.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

const script = {
  titulo: "Dos planillas",
  ganchos: [{ dice: "¿Cuál es la última?" }],
  variantes: [{ dice: "Hay dos planillas iguales." }],
  partes: [{ texto: "Compará la hora." }],
  cierre: "¿Cómo las distinguís?",
  cierres_extra: ["¿Cuál abrirías?"],
  intencion: "educar",
};
const pathOf = (id: string) => `/api/preproduction/scripts/${id}`;
async function save(id: string, changes: object = {}): Promise<Script> {
  const [status, saved] = await reloop.json<Script>("PUT", pathOf(id), {
    json: { ...script, ...changes },
    headers: { "x-reloop-author": "claude" },
  });
  expect(status).toBe(200);
  return saved;
}
async function edit(id: string, changes: object): Promise<Script> {
  const [status, saved] = await reloop.json<Script>("POST", pathOf(id), { json: changes });
  expect(status).toBe(200);
  return saved;
}
async function verdictsOf(id: string): Promise<ScriptVerdicts> {
  const [status, verdicts] = await reloop.json<ScriptVerdicts>("GET", `${pathOf(id)}/verdicts`);
  expect(status).toBe(200);
  return verdicts;
}
const decisions = (verdicts: ScriptVerdicts) => verdicts.versions.map(({ verdict }) => verdict?.decision ?? null);
async function requestOver(id: string, changes: Partial<VerdictRequest> = {}): Promise<VerdictRequest> {
  const { editado, versions } = await verdictsOf(id);
  return {
    editado_base: editado,
    fingerprint: "huella-1",
    decision: "candidate",
    score: 8.4,
    best: 1,
    versions: versions.map(({ opening, id: version }) => ({ opening, id: version })),
    ...changes,
  };
}
const send = (id: string, request: object) =>
  reloop.json<ScriptVerdict & { error?: string }>("POST", `${pathOf(id)}/verdicts`, { json: request });

describe("Dictámenes de un guion", () => {
  it("al reabrir, cada apertura dice si se leyó tal como está y con qué resultado", async () => {
    const id = "20261229-200000";
    await save(id);
    const before = await verdictsOf(id);
    expect(decisions(before)).toEqual([null, null]);
    expect(new Set(before.versions.map((version) => version.id)).size).toBe(2);
    const [status, saved] = await send(id, await requestOver(id, { pace: 2.5, evidence: "prueba-1" }));
    expect({ status, saved }).toMatchObject({
      status: 200,
      saved: { revision: 1, decision: "candidate", score: 8.4, best: 1, pace: 2.5, evidence: "prueba-1" },
    });
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", "candidate"]);
    // naming the script or moving its state is not another version
    await edit(id, { titulo: "Otro nombre", estado: "en revisión" });
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", "candidate"]);
  });

  it.each([
    ["la apertura", "20261229-200100", { gancho: "¿Cuál abriste ayer?" }, [null, "candidate"]],
    ["la otra apertura", "20261229-200101", { variantes: [{ dice: "Tenés dos planillas." }] }, ["candidate", null]],
    ["el desarrollo", "20261229-200102", { partes: ["Compará el día."] }, [null, null]],
    [
      "el cierre",
      "20261229-200103",
      { cierre: "¿Cuál abrirías?", cierres_extra: ["¿Cómo las distinguís?"] },
      [null, null],
    ],
    ["la intención", "20261229-200104", { intencion: "vender" }, [null, null]],
  ])(
    "si cambia %s, esa versión vuelve a ser un borrador y el dictamen se conserva",
    async (_name, id, change, expected) => {
      const original = await save(id);
      await send(id, await requestOver(id));
      await edit(id, change);
      const after = await verdictsOf(id);
      expect(decisions(after)).toEqual(expected);
      expect(after.verdicts).toHaveLength(1);
      // back to the words that were read, it is that version again
      await edit(id, {
        gancho: original.ganchos[0].dice,
        variantes: script.variantes,
        partes: ["Compará la hora."],
        cierre: script.cierre,
        cierres_extra: script.cierres_extra,
        intencion: script.intencion,
      });
      expect(decisions(await verdictsOf(id))).toEqual(["candidate", "candidate"]);
    },
  );

  it("rechaza la huella de otra apertura, de otra versión y de otro guardado", async () => {
    const id = "20261229-200200";
    await save(id);
    const request = await requestOver(id);
    const [first, second] = request.versions as [VerdictRequest["versions"][0], VerdictRequest["versions"][0]];
    const crossed = { ...request, versions: [{ opening: 1, id: second.id }] };
    expect((await send(id, crossed))[0]).toBe(409);
    expect((await send(id, { ...request, versions: [{ opening: 3, id: first.id }] }))[0]).toBe(409);
    expect((await send(id, request))[0]).toBe(200);
    // the same words in a later save: the reading was over the one before
    await edit(id, { titulo: "Otro nombre" });
    expect((await send(id, { ...request, fingerprint: "otra" }))[0]).toBe(409);
    // the script changed: neither the old request nor its fingerprint over the new words is taken
    await edit(id, { gancho: "¿Cuál abriste ayer?" });
    expect((await send(id, request))[0]).toBe(409);
    const [status, refusal] = await send(id, await requestOver(id));
    expect({ status, refusal }).toMatchObject({
      status: 409,
      refusal: { error: expect.stringMatching(/otra versión/) },
    });
    expect(decisions(await verdictsOf(id))).toEqual([null, "candidate"]);
    expect((await send(id, await requestOver(id, { fingerprint: "huella-2" })))[0]).toBe(200);
    expect((await verdictsOf(id)).verdicts).toHaveLength(2);
  });

  it("manda la última lectura, un rechazo con buena nota no aprueba y repetir el pedido no suma otro", async () => {
    const id = "20261229-200300";
    await save(id);
    const approved = await requestOver(id);
    await send(id, approved);
    const rejected = await requestOver(id, { decision: "blocked", score: 9.6, evidence: "otra-prueba" });
    const [, saved] = await send(id, rejected);
    expect(decisions(await verdictsOf(id))).toEqual(["blocked", "blocked"]);
    // a late retry of the first one does not win over the last
    await send(id, approved);
    expect((await send(id, rejected))[1].id).toBe(saved.id);
    const after = await verdictsOf(id);
    expect(decisions(after)).toEqual(["blocked", "blocked"]);
    expect(after.verdicts).toHaveLength(2);
  });

  it.each([
    ["una decisión que no existe", { decision: "ok" }],
    ["una nota fuera de escala", { score: 11 }],
    ["una nota que falta", { score: undefined }],
    ["una huella vacía", { fingerprint: " " }],
    ["ninguna versión", { versions: [] }],
    ["una mejor apertura que nadie leyó", { best: 4 }],
  ])("no guarda %s", async (_name, change) => {
    const id = "20261229-200400";
    await save(id);
    expect((await send(id, { ...(await requestOver(id)), ...change }))[0]).toBe(400);
    expect((await verdictsOf(id)).verdicts).toEqual([]);
  });

  it("la papelera los conserva y un guion que no está responde 404", async () => {
    const id = "20261229-200500";
    await save(id);
    await send(id, await requestOver(id));
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [id] } });
    expect((await reloop.json("GET", `${pathOf(id)}/verdicts`))[0]).toBe(404);
    await reloop.json("POST", "/api/preproduction/restore", { json: { ids: [id] } });
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", "candidate"]);
  });
});
