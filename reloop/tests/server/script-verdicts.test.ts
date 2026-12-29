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
const impression = (opening: number) => ({
  understood: `Entendí la apertura ${opening}.`,
  expects: "Saber cuál es la última.",
  leave: "Si no lo muestra.",
});
const observation = {
  at: "B1",
  field: "text" as const,
  quote: "Compará la hora.",
  kind: "editorial" as const,
  reason: "No dice dónde.",
  fix: "Señalá la columna.",
};
async function requestOver(id: string, changes: Partial<VerdictRequest> = {}): Promise<VerdictRequest> {
  const { editado, versions } = await verdictsOf(id);
  return {
    observations: [],
    impressions: Object.fromEntries(versions.map(({ opening }) => [opening, impression(opening)])),
    blind: true,
    missing: [],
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

  it.each([
    ["el formato", "20261229-200120", { forma: "mito" }],
    ["el pedido", "20261229-200121", { pedido: { tipo: "guardar" } }],
    ["una toma", "20261229-200122", { partes: [{ texto: "Compará la hora.", tomas: [{ accion: "Señalá la hora" }] }] }],
  ])("si el kit guarda otra vez con otro valor en %s, nadie leyó esa versión", async (_name, id, change) => {
    await save(id);
    await send(id, await requestOver(id));
    await save(id, change);
    expect(decisions(await verdictsOf(id))).toEqual([null, null]);
  });

  it("al vencer la papelera se borran con el guion", async () => {
    const id = "20261229-200510";
    await save(id);
    await send(id, await requestOver(id));
    await sendSignals(id, []);
    const count = async (kind: string) =>
      (await reloop.bucket.list({ prefix: `preproduction/${kind}/${id}/` })).objects.length;
    const stored = async () => [await count("verdicts"), await count("signals")];
    expect(await stored()).toEqual([1, 2]);
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [id] } });
    const trashKey = `preproduction/trash/${id}.json`;
    const trashed = await (await reloop.bucket.get(trashKey))!.json<object>();
    await reloop.bucket.put(trashKey, JSON.stringify({ ...trashed, borrado: Date.now() / 1000 - 8 * 86400 }));
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: ["20261229-200511"] } });
    expect(await stored()).toEqual([0, 0]);
  });

  it("rechaza la huella de una apertura para otra que nadie leyó, también junto a la leída", async () => {
    const id = "20261229-200250";
    await save(id);
    const both = await requestOver(id);
    const [first, second] = both.versions;
    expect((await send(id, { ...both, versions: [first] }))[0]).toBe(200);
    for (const versions of [[second], [first, second]])
      expect((await send(id, { ...both, best: null, versions }))[0]).toBe(409);
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", null]);
    // an opening added after the reading does not get its verdict either
    const added = "20261229-200260";
    await save(added);
    const read = await requestOver(added, { fingerprint: "huella-3" });
    expect((await send(added, read))[0]).toBe(200);
    await edit(added, { variantes: [...script.variantes, { dice: "Una dice ayer." }] });
    expect((await send(added, await requestOver(added, { fingerprint: "huella-3" })))[0]).toBe(409);
    expect(decisions(await verdictsOf(added))).toEqual(["candidate", "candidate", null]);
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
    ["una nota con un criterio sin juzgar", { missing: ["credibility"] }],
    ["una nota ausente sin decir qué falta", { score: null }],
    ["una aprobación con un criterio sin juzgar", { score: null, missing: ["credibility"] }],
    ["una aprobación con un error comprobado", { observations: [{ ...observation, kind: "error" }] }],
    ["una observación sin su motivo", { observations: [{ ...observation, reason: " " }] }],
    ["una observación de otro tipo", { observations: [{ ...observation, kind: "nota" }] }],
    ["una observación de una apertura que nadie leyó", { observations: [{ ...observation, at: "G", opening: 3 }] }],
    ["una apertura sin su primera impresión", { impressions: { 1: impression(1) } }],
    ["una lectura sin sus observaciones", { observations: undefined }],
  ])("no guarda %s", async (_name, change) => {
    const id = "20261229-200400";
    await save(id);
    expect((await send(id, { ...(await requestOver(id)), ...change }))[0]).toBe(400);
    expect((await verdictsOf(id)).verdicts).toEqual([]);
  });

  it("cada apertura trae lo suyo y lo común, también si después cambia el orden de los extra", async () => {
    const id = "20261229-200600";
    const extra = [...script.variantes, { dice: "Una dice ayer." }];
    await save(id, { variantes: extra });
    const mine = (opening: number) => ({ ...observation, at: "G", opening, quote: `Apertura ${opening}` });
    const sent = { ...observation, source: "Dato que no corresponde" };
    const request = { decision: "rewrite" as const, blind: false, observations: [mine(1), mine(2), mine(3), sent] };
    expect((await send(id, await requestOver(id, request)))[0]).toBe(200);
    const notes = async () =>
      (await verdictsOf(id)).versions.map(({ verdict }) => [
        verdict?.impression?.understood,
        verdict?.blind,
        verdict?.observations,
      ]);
    const [first, second, third] = [1, 2, 3].map((opening) => [
      `Entendí la apertura ${opening}.`,
      false,
      [mine(opening), observation],
    ]);
    expect(await notes()).toEqual([first, second, third]);
    await edit(id, { variantes: extra.map((_, index) => extra[extra.length - 1 - index]!) });
    // each one keeps what was said about it, under its number of now
    const moved = (texts: typeof first, opening: number) => [
      ...texts!.slice(0, 2),
      [{ ...(texts![2] as object[])[0], opening }, observation],
    ];
    expect(await notes()).toEqual([first, moved(third, 2), moved(second, 3)]);
  });

  it("un dictamen sin lo que guarda una lectura cuenta como no leído, y volver a leer queda guardado", async () => {
    const id = "20261229-201900";
    await save(id);
    const request = await requestOver(id);
    const {
      observations: _observations,
      impressions: _impressions,
      blind: _blind,
      missing: _missing,
      ...bare
    } = request;
    const stored = { ...bare, id: "a".repeat(16), at: "2026-12-29T03:00:00.000Z", revision: 1 };
    const key = `preproduction/verdicts/${id}/2026-12-29T03:00:00.000Z-${"a".repeat(16)}.json`;
    await reloop.bucket.put(key, JSON.stringify(stored));

    const before = await verdictsOf(id);
    expect([decisions(before), before.verdicts]).toEqual([[null, null], []]);
    expect((await send(id, { ...request, decision: "rewrite" }))[0]).toBe(200);
    expect(decisions(await verdictsOf(id))).toEqual(["rewrite", "rewrite"]);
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

const sendSignals = async (id: string, signals: unknown, changes: object = {}) => {
  const { editado, versions } = await verdictsOf(id);
  const body = {
    editado_base: editado,
    versions: versions.map(({ opening, id: version }) => ({ opening, id: version, signals })),
    ...changes,
  };
  return await reloop.json<ScriptVerdicts & { error?: string }>("POST", `${pathOf(id)}/signals`, { json: body });
};
const quotes = (verdicts: ScriptVerdicts) => verdicts.versions.map(({ signals }) => signals.map(({ quote }) => quote));

describe("Señales de un guion", () => {
  const signal = {
    at: "B1",
    quote: "Antes de seguir, prestá atención.",
    reason: "Pide atención y no suma un dato.",
    effect: "Ocupa 2,0 s.",
    alternative: "Sacala.",
  };
  it("se guardan por versión, desaparecen al editar y vuelven al deshacer", async () => {
    const id = "20261229-130000";
    await save(id);
    expect((await sendSignals(id, [signal]))[0]).toBe(200);
    expect(quotes(await verdictsOf(id))).toEqual([[signal.quote], [signal.quote]]);
    await edit(id, { gancho: "¿Cuál abrirías vos?" });
    expect(quotes(await verdictsOf(id))).toEqual([[], [signal.quote]]);
    await edit(id, { gancho: script.ganchos[0]!.dice });
    expect(quotes(await verdictsOf(id))).toEqual([[signal.quote], [signal.quote]]);
    // explained since: the list of that version is empty and it stays that way
    expect((await sendSignals(id, []))[0]).toBe(200);
    expect(quotes(await verdictsOf(id))).toEqual([[], []]);
  });

  it("la comparación entre dos aperturas se va si cambia cualquiera de las dos", async () => {
    const id = "20261229-130200";
    await save(id);
    const { versions } = await verdictsOf(id);
    const twin = { ...signal, at: "G", quote: "Una frase parecida.", against: versions[0]!.id };
    const only = (signals: unknown[]) => ({
      versions: versions.map(({ opening, id: version }) => ({
        opening,
        id: version,
        signals: opening === 2 ? signals : [],
      })),
    });
    expect((await sendSignals(id, [], only([signal, twin])))[0]).toBe(200);
    expect(quotes(await verdictsOf(id))).toEqual([[], [signal.quote, twin.quote]]);
    await edit(id, { gancho: "¿Cuál abrirías vos?" });
    expect(quotes(await verdictsOf(id))).toEqual([[], [signal.quote]]);
    await edit(id, { gancho: script.ganchos[0]!.dice });
    expect(quotes(await verdictsOf(id))).toEqual([[], [signal.quote, twin.quote]]);
    // compared with itself or with something that is not there
    for (const against of [versions[1]!.id, "0".repeat(64), 1])
      expect((await sendSignals(id, [], only([{ ...twin, against }])))[0]).toBe(409);
  });

  it("con dos aperturas idénticas, solo la última se compara", async () => {
    const id = "20261229-130300";
    await save(id, { variantes: [...script.variantes, ...script.variantes] });
    const { versions } = await verdictsOf(id);
    expect(versions[2]!.id).toBe(versions[1]!.id);
    const twin = { ...signal, at: "G", quote: "Una frase igual.", against: versions[1]!.id };
    const sent = versions.map(({ opening, id: version }) => ({
      opening,
      id: version,
      signals: opening === 3 ? [twin] : [signal],
    }));
    expect((await sendSignals(id, [], { versions: sent }))[0]).toBe(200);
    expect(quotes(await verdictsOf(id))).toEqual([[signal.quote], [signal.quote], [twin.quote]]);
  });

  it("rechaza otra versión y una señal incompleta sin guardar nada", async () => {
    const id = "20261229-130100";
    await save(id);
    const { editado, versions } = await verdictsOf(id);
    await edit(id, { cierre: "¿Cuál abrirías?" });
    const old = versions.map(({ opening, id: version }) => ({ opening, id: version, signals: [signal] }));
    expect((await sendSignals(id, [signal], { editado_base: editado, versions: old }))[0]).toBe(409);
    expect((await sendSignals(id, [signal], { versions: old }))[0]).toBe(409);
    for (const broken of [{ ...signal, quote: "" }, { ...signal, at: "X" }, { ...signal, effect: 3 }, "texto"])
      expect((await sendSignals(id, [broken]))[0]).toBe(400);
    expect((await sendSignals(id, "texto"))[0]).toBe(400);
    expect((await sendSignals(id, [], { versions: [] }))[0]).toBe(400);
    expect(quotes(await verdictsOf(id))).toEqual([[], []]);
  });
});
