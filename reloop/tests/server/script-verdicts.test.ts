// @vitest-environment node
/** The verdict of a reading belongs to the exact version it read, over the real server and a real bucket. */
import assert from "node:assert/strict";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProtectedPreview } from "../../web/src/comun/revisions.ts";
import {
  checksAfter,
  type KeptVerdict,
  type ScriptVerdicts,
  type VerdictRequest,
} from "../../web/src/comun/script-verdicts.ts";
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
let made = 0;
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
const BAD_CITATION =
  "ERROR: el servidor aceptó una cita ajena al pasaje. POR QUÉ: el dictamen debe quedar en su versión y capa. CÓMO: revisá hasPassage y checkedVerdict en reloop/web/src/server/storage.";
const WRONG_DESCRIPTION =
  "ERROR: se validó una descripción fuera del texto corto leído. POR QUÉ: una descripción ajena no es evidencia de esa versión. CÓMO: revisá hasPassage en reloop/web/src/server/storage/script-interest.ts.";
const MISSED_CITATION =
  "ERROR: falta una cita válida del dictamen. POR QUÉ: la lectura debe conservar el pasaje exacto para poder volver a él. CÓMO: revisá checkedVerdict y readText en reloop/web/src/server/storage/script-verdicts.ts.";
const observation = {
  at: "B1",
  field: "text" as const,
  quote: "Compará la hora.",
  kind: "editorial" as const,
  reason: "No dice dónde.",
  fix: "Señalá la columna.",
};
const interval = (opening: number) => ({ source: "estimated" as const, start: opening, end: opening + 0.8 });
async function requestOver(id: string, changes: Partial<VerdictRequest> = {}): Promise<VerdictRequest> {
  const { versions } = await verdictsOf(id);
  return {
    observations: [],
    impressions: Object.fromEntries(versions.map(({ opening }) => [opening, impression(opening)])),
    blind: true,
    missing: [],
    fingerprint: "huella-1",
    decision: "candidate",
    score: 8.4,
    best: 1,
    versions: versions.map(({ opening, id: version }) => ({ opening, id: version })),
    ...changes,
  };
}
const send = (id: string, request: object) =>
  reloop.json<KeptVerdict & { error?: string }>("POST", `${pathOf(id)}/verdicts`, { json: request });

it("rechaza tiempos que no corresponden a la frase y no aprueba un hallazgo bloqueante", async () => {
  const id = "20261230-212400";
  await save(id);
  const request = await requestOver(id);
  const diagnosis =
    "ERROR: el dictamen admite un intervalo ajeno al guion o aprueba con un bloqueo. POR QUÉ: el aviso corresponde a una revisión concreta. CÓMO: revisá checkedObservation y checkedVerdict.";
  const wrong = [
    { ...observation, intervals: { "3": interval(3) } },
    { ...observation, intervals: { "1": { ...interval(1), start: -1 } } },
    { ...observation, intervals: { "1": { ...interval(1), source: "measured" } } },
    { ...observation, at: "G", opening: 1, quote: "Cuál", intervals: { "2": interval(2) } },
    { ...observation, severity: "blocking" },
  ];
  for (const one of wrong) {
    const [status] = await send(id, { ...request, observations: [one] });
    assert.equal(status, 400, diagnosis);
  }
  const blocked = { ...request, decision: "rewrite", observations: [{ ...observation, severity: "blocking" }] };
  assert.equal((await send(id, blocked))[0], 200, diagnosis);
  assert.deepEqual(decisions(await verdictsOf(id)), ["rewrite", "rewrite"], diagnosis);
});

it("guarda una gravedad para cada hallazgo, incluido el error comprobado", async () => {
  const id = "20261230-212401";
  await save(id);
  const request = await requestOver(id, {
    decision: "blocked",
    observations: [observation, { ...observation, kind: "error", severity: "advice" }],
  });
  const [status, saved] = await send(id, request);
  const diagnosis =
    "ERROR: se guarda una observación sin gravedad o se presenta un error como consejo. POR QUÉ: la gravedad debe coincidir con el bloqueo del dictamen. CÓMO: revisá checkedObservation en script-verdicts.ts.";
  assert.equal(status, 200, diagnosis);
  assert.deepEqual(
    saved.observations.map(({ severity }) => severity),
    ["advice", "blocking"],
    diagnosis,
  );
  const current = await verdictsOf(id);
  const findings = current.versions.map(({ verdict }) => verdict?.observations.map(({ severity }) => severity));
  assert.deepEqual(
    findings,
    [
      ["advice", "blocking"],
      ["advice", "blocking"],
    ],
    diagnosis,
  );
});

it("conserva la promesa y el cambio prioritario con el dictamen que las recibió", async () => {
  const id = "20261229-202950";
  await save(id);
  const guidance = {
    promises: { "1": "Ubicar la hora.", "2": "Distinguir dos copias." },
    priority: "Señalá dónde figura la hora.",
  };
  const original = await requestOver(id, { guidance });
  expect((await send(id, { ...original, guidance: { ...guidance, promises: { "1": "Una sola." } } }))[0]).toBe(400);
  expect((await send(id, original))[0]).toBe(200);
  const before = await verdictsOf(id);
  expect(before.versions[0]?.verdict).toMatchObject({
    direction: { promise: "Ubicar la hora.", priority: guidance.priority },
    impression: { expects: "Saber cuál es la última." },
  });
  expect(before.versions[1]?.verdict?.direction?.promise).toBe("Distinguir dos copias.");
  await edit(id, { partes: ["Miralas de nuevo."] });
  const later = await requestOver(id, { decision: "rewrite", fingerprint: "huella-2", score: 6 });
  expect((await send(id, later))[0]).toBe(200);
  const after = await verdictsOf(id);
  expect(after.versions[0]?.verdict?.direction).toBeUndefined();
  expect(after.verdicts).toContainEqual(before.verdicts[0]);
});

describe("Dictámenes de un guion", () => {
  it("al reabrir, cada apertura dice si se leyó tal como está y con qué resultado", async () => {
    const id = "20261229-200000";
    await save(id);
    const before = await verdictsOf(id);
    expect(decisions(before)).toEqual([null, null]);
    expect(new Set(before.versions.map((version) => version.id)).size).toBe(2);
    const [status, saved] = await send(id, await requestOver(id, { pace: 2.7, evidence: "prueba-1" }));
    expect({ status, saved }).toMatchObject({
      status: 200,
      saved: { revision: 1, decision: "candidate", score: 8.4, best: 1, pace: 2.7, evidence: "prueba-1" },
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

  it("rechaza la huella de otra apertura y de otra versión", async () => {
    const id = "20261229-200200";
    await save(id);
    const request = await requestOver(id);
    const [first, second] = request.versions as [VerdictRequest["versions"][0], VerdictRequest["versions"][0]];
    const crossed = { ...request, versions: [{ opening: 1, id: second.id }] };
    expect((await send(id, crossed))[0]).toBe(409);
    expect((await send(id, { ...request, versions: [{ opening: 3, id: first.id }] }))[0]).toBe(409);
    expect((await send(id, request))[0]).toBe(200);
    // the script changed: its fingerprint over the new words is not taken
    await edit(id, { gancho: "¿Cuál abriste ayer?" });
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
    ["una observación fuera del desarrollo", { observations: [{ ...observation, at: "B9" }] }],
    ["una cita de otra versión en la misma línea", { observations: [{ ...observation, quote: "Compará el día." }] }],
    ["la cita del cuerpo atribuida a una apertura", { observations: [{ ...observation, at: "G", opening: 1 }] }],
    ["la cita de voz atribuida a una toma", { observations: [{ ...observation, field: "shot" }] }],
    ["una observación de otro tipo", { observations: [{ ...observation, kind: "nota" }] }],
    ["una observación de una apertura que nadie leyó", { observations: [{ ...observation, at: "G", opening: 3 }] }],
    ["una apertura sin su primera impresión", { impressions: { 1: impression(1) } }],
    ["una lectura sin sus observaciones", { observations: undefined }],
  ])("no guarda %s", async (_name, change) => {
    const id = "20261229-200400";
    await save(id);
    const invalid = `ERROR: se guardó ${_name}. POR QUÉ: una lectura inválida altera la aprobación. CÓMO: revisá checkedVerdict en reloop/web/src/server/storage/script-verdicts.ts.`;
    assert.equal((await send(id, { ...(await requestOver(id)), ...change }))[0], 400, invalid);
    assert.deepEqual((await verdictsOf(id)).verdicts, [], invalid);
  });

  it.each([
    ["ahora", "hora"],
    ["5,6", "5"],
  ])("no confunde %s con la cita %s", async (present, absent) => {
    const id = present === "ahora" ? "20261230-201054" : "20261230-201055";
    await save(id, { partes: [{ texto: `El valor es ${present}.` }] });
    const verdict = await requestOver(id);
    const reading = (quote: string) => ({
      ...verdict,
      observations: [{ ...observation, quote }],
      interest: [{ at: "B1", field: "text", quote, reason: "Fija el valor.", source: "progress", change: "clue" }],
    });
    const rejected = reading(absent);
    assert.equal((await send(id, { ...verdict, observations: rejected.observations }))[0], 400, BAD_CITATION);
    assert.equal((await send(id, { ...verdict, interest: rejected.interest }))[0], 400, BAD_CITATION);
    assert.deepEqual((await verdictsOf(id)).verdicts, [], BAD_CITATION);
    assert.equal((await send(id, reading(present)))[0], 200, MISSED_CITATION);
  });

  it("reconoce la cita de una toma y la de una placa con formato en el lugar leído", async () => {
    const id = "20261229-200450";
    await save(id, {
      partes: [{ texto: "Compará la hora.", pantalla: "La <em>hora</em>", tomas: [{ accion: "Señalá el reloj." }] }],
    });
    const observations = [
      { ...observation, field: "card" as const, quote: "la hora" },
      { ...observation, field: "shot" as const, quote: "Señalá el reloj" },
    ];
    const [status] = await send(id, await requestOver(id, { observations }));
    assert.equal(status, 200, MISSED_CITATION);
    assert.partialDeepStrictEqual(
      (await verdictsOf(id)).versions[0]?.verdict?.observations,
      observations,
      MISSED_CITATION,
    );
  });

  it.each(["observación", "mapa de interés"])("limita la descripción al texto corto en %s", async (section) => {
    const id = section === "observación" ? "20261230-201050" : "20261230-201051";
    const reading = (quote: string): Partial<VerdictRequest> => {
      const point = { at: "D", field: "text" as const, quote, reason: "Aclara dónde mirar." };
      return section === "observación"
        ? { observations: [{ ...observation, ...point }] }
        : { interest: [{ ...point, source: "progress", change: "clue" }] };
    };
    await save(id, { forma: "tip", descripcion: "Consulta la hora.", cierre: "", cierres_extra: [] });
    const tip = await requestOver(id);
    assert.equal((await send(id, { ...tip, ...reading("Consulta la hora.") }))[0], 400, WRONG_DESCRIPTION);
    await edit(id, { descripcion: "Consulta la fecha." });
    assert.equal((await send(id, { ...tip, ...reading("Consulta la fecha.") }))[0], 400, WRONG_DESCRIPTION);
    assert.deepEqual((await verdictsOf(id)).verdicts, [], WRONG_DESCRIPTION);

    const short = section === "observación" ? "20261230-201052" : "20261230-201053";
    await save(short, { forma: "texto_corto", descripcion: "Consulta la hora.", cierre: "", cierres_extra: [] });
    const previous = await requestOver(short);
    await edit(short, { descripcion: "Consulta la fecha." });
    const [rejected, refusal] = await send(short, { ...previous, ...reading("Consulta la fecha.") });
    assert.equal(rejected, 400, `${BAD_CITATION} Respuesta: ${JSON.stringify(refusal)}`);
    const [status, saved] = await send(short, { ...previous, ...reading("Consulta la hora.") });
    assert.equal(status, 200, MISSED_CITATION);
    assert.partialDeepStrictEqual(saved, reading("Consulta la hora."), MISSED_CITATION);
    const [current] = await send(
      short,
      await requestOver(short, {
        fingerprint: "huella-2",
        ...reading("Consulta la fecha."),
      }),
    );
    assert.equal(current, 200, MISSED_CITATION);
  });

  it("cada apertura trae lo suyo y lo común, también si después cambia el orden de los extra", async () => {
    const id = "20261229-200600";
    const extra = [...script.variantes, { dice: "Una dice ayer." }];
    await save(id, { variantes: extra });
    const openings = [script.ganchos[0]!, ...extra];
    const mine = (opening: number) => ({ ...observation, at: "G", opening, quote: openings[opening - 1]!.dice });
    const intervals = Object.fromEntries([1, 2, 3].map((opening) => [opening, interval(opening)]));
    const sent = { ...observation, source: "Dato que no corresponde", severity: "blocking" as const, intervals };
    const request = { decision: "rewrite" as const, blind: false, observations: [mine(1), mine(2), mine(3), sent] };
    const [status, saved] = await send(id, await requestOver(id, request));
    expect(status).toBe(200);
    const notes = async () =>
      (await verdictsOf(id)).versions.map(({ verdict }) => [
        verdict?.impression?.understood,
        verdict?.blind,
        verdict?.observations,
      ]);
    const [first, second, third] = [1, 2, 3].map((opening) => [
      `Entendí la apertura ${opening}.`,
      false,
      [
        { ...mine(opening), severity: "advice", id: `${saved.id}-${opening - 1}` },
        { ...observation, severity: "blocking", interval: interval(opening), id: `${saved.id}-3` },
      ],
    ]);
    const diagnosis =
      "ERROR: falta el intervalo o la gravedad de esta variante. POR QUÉ: cada apertura ubica el cuerpo en otro segundo. CÓMO: revisá foundIn y el número de la versión leída.";
    assert.deepEqual(await notes(), [first, second, third], diagnosis);
    await edit(id, { variantes: extra.map((_, index) => extra[extra.length - 1 - index]!) });
    // each one keeps what was said about it, under its number of now
    const moved = (texts: typeof first, opening: number) => [
      ...texts!.slice(0, 2),
      [{ ...(texts![2] as object[])[0], opening }, (texts![2] as object[])[1]],
    ];
    assert.deepEqual(await notes(), [first, moved(third, 2), moved(second, 3)], diagnosis);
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

const HASH = (letter: string) => letter.repeat(64);
const preferred = (verdicts: ScriptVerdicts) => verdicts.versions.map(({ verdict }) => verdict?.preferred ?? null);
const changed = (verdicts: ScriptVerdicts) => verdicts.versions.map(({ stale }) => stale?.changed ?? null);
const setPace = async (valor: number) =>
  expect((await reloop.json("PUT", "/api/preproduction/pace", { json: { valor } }))[0]).toBe(200);

describe("Lo que pierde vigencia después de una lectura", () => {
  it.each([
    ["la apertura", { gancho: "¿Cuál abriste ayer?" }, ["opening"], null],
    ["el desarrollo", { partes: ["Compará el día."] }, ["body"], ["body"]],
    ["el cierre", { cierre: "Contame.", cierres_extra: [] }, ["closing"], ["closing"]],
    ["para qué es", { intencion: "vender" }, ["brief"], ["brief"]],
    ["la apertura y el desarrollo", { gancho: "¿Y ahora?", partes: ["Otra cosa."] }, ["opening", "body"], ["body"]],
  ])("dice que cambió %s y conserva la lectura anterior", async (_name, change, first, second) => {
    const id = `20261229-21${String(made++).padStart(4, "0")}`;
    await save(id);
    await send(id, await requestOver(id));
    await edit(id, change);
    const after = await verdictsOf(id);
    expect(changed(after)).toEqual([first, second]);
    expect(after.versions[0]).toMatchObject({
      verdict: null,
      stale: { revision: 1, decision: "candidate", score: 8.4 },
    });
    expect(after.verdicts).toHaveLength(1);
  });

  it("otra apertura pide volver a leer también el cuerpo y el cierre, y otro ritmo solo los tiempos", () => {
    expect(checksAfter(["opening"])).toEqual(["opening", "body", "closing", "times"]);
    expect(checksAfter(["pace"])).toEqual(["times"]);
    expect(checksAfter(["pace", "references"])).toEqual(["claims", "times"]);
    expect(checksAfter([])).toEqual([]);
  });

  it("una apertura nueva no hereda la lectura de otra", async () => {
    const id = "20261229-211000";
    await save(id);
    await send(id, await requestOver(id));
    await edit(id, { variantes: [...script.variantes, { dice: "Una dice ayer." }] });
    const after = await verdictsOf(id);
    expect([decisions(after), changed(after)]).toEqual([
      ["candidate", "candidate", null],
      [null, null, null],
    ]);
  });

  it("renombrar o marcar el estado no invalida, y otro ritmo sí hasta que vuelve", async () => {
    const id = "20261229-211100";
    await save(id);
    await send(id, await requestOver(id, { pace: 2.7 }));
    await edit(id, { titulo: "Mi favorita", estado: "en revisión" });
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", "candidate"]);
    await setPace(3);
    const faster = await verdictsOf(id);
    expect([decisions(faster), changed(faster)]).toEqual([
      [null, null],
      [["pace"], ["pace"]],
    ]);
    await setPace(2.7);
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", "candidate"]);
  });

  it("un guion con su propio ritmo sigue leído: se lee con el ritmo medido de la persona", async () => {
    const id = "20261229-211150";
    await save(id, { ritmo: 3.5 });
    await send(id, await requestOver(id, { pace: 2.7 }));
    expect(changed(await verdictsOf(id))).toEqual([null, null]);
  });

  it("otro público invalida todas las aperturas y otra fuente solo la suya", async () => {
    const id = "20261229-211200";
    const basis = { audience: HASH("a"), references: [HASH("1"), HASH("2")] };
    await save(id, { readingBasis: basis });
    await send(id, await requestOver(id, { basis }));
    expect(changed(await verdictsOf(id))).toEqual([null, null]);
    await save(id, { readingBasis: { ...basis, references: [HASH("1"), HASH("3")] } });
    expect(changed(await verdictsOf(id))).toEqual([null, ["references"]]);
    await save(id, { readingBasis: { ...basis, audience: HASH("b") } });
    expect(changed(await verdictsOf(id))).toEqual([["audience"], ["audience"]]);
    // nobody can compare what the kit did not say, and an edit of the page keeps what it said
    await save(id);
    expect(changed(await verdictsOf(id))).toEqual([null, null]);
    await save(id, { readingBasis: { ...basis, audience: "tienda" } });
    expect(changed(await verdictsOf(id))).toEqual([null, null]);
    await save(id, { readingBasis: { ...basis, audience: HASH("b") } });
    await edit(id, { titulo: "Otro nombre" });
    expect(changed(await verdictsOf(id))).toEqual([["audience"], ["audience"]]);
    // who it is for is not part of the text: it makes no version
    const { draft } = await save(id, { readingBasis: basis });
    expect((await save(id, { readingBasis: { ...basis, audience: HASH("c") } })).draft).toEqual(draft);
    // the kit sends it with an opening it adds
    await edit(id, { readingBasis: basis });
    expect(changed(await verdictsOf(id))).toEqual([null, null]);
    // the first opening has the sources of the second one, and that one has others
    await save(id, { readingBasis: { ...basis, references: [HASH("2"), HASH("3")] } });
    expect(changed(await verdictsOf(id))).toEqual([["references"], ["references"]]);
  });

  it("cada fuente sigue a su apertura cuando la persona cambia el orden", async () => {
    const id = "20261229-211250";
    const extra = ["Una dice ayer.", "Las dos dicen final."].map((dice) => ({ dice }));
    const basis = { audience: HASH("a"), references: [1, 2, 3].map((digit) => HASH(String(digit))) };
    await save(id, { variantes: extra, readingBasis: basis });
    await send(id, await requestOver(id, { basis }));
    await edit(id, { variantes: [extra[1], extra[0]] });
    expect(changed(await verdictsOf(id))).toEqual([null, null, null]);
    const moved = { ...basis, references: [HASH("1"), HASH("3"), HASH("9")] };
    await save(id, { variantes: [extra[1], extra[0]], readingBasis: moved });
    expect(changed(await verdictsOf(id))).toEqual([null, null, ["references"]]);
  });

  it("una lectura no aprueba una indicación que se agregó después", async () => {
    const id = "20261229-211260";
    const { draft } = await save(id);
    const { versions } = await verdictsOf(id);
    await save(id, { cierre_como_decirlo: "Gritando" });
    const known = await reloop.json<ScriptVerdicts>("GET", `${pathOf(id)}/verdicts?draft=${draft!.id}`);
    expect(known[1].versions.map((version) => version.id)).toEqual(versions.map((version) => version.id));
    const late = {
      ...(await requestOver(id)),
      versions: versions.map(({ opening, id: read }) => ({ opening, id: read })),
    };
    expect((await send(id, late))[1]).toMatchObject({ late: true, revision: 1 });
    expect(changed(await verdictsOf(id))).toEqual([["closing"], ["closing"]]);
  });

  it("valida la línea de una lectura tardía contra el desarrollo que leyó", async () => {
    const id = "20261229-211301";
    await save(id, { partes: [{ texto: "Abrí la planilla." }, ...script.partes] });
    const late = await requestOver(id, { observations: [{ ...observation, at: "B2" }] });
    await edit(id, { partes: ["Compará la hora."] });
    const wrong = { ...late, observations: [{ ...observation, at: "B1" }] };
    assert.equal((await send(id, wrong))[0], 400, BAD_CITATION);
    assert.deepEqual((await verdictsOf(id)).verdicts, [], BAD_CITATION);
    const [status, kept] = await send(id, late);
    expect({ status, kept }).toMatchObject({ status: 200, kept: { late: true, revision: 1 } });
    expect(decisions(await verdictsOf(id))).toEqual([null, null]);
  });

  it("un informe tardío queda con lo que leyó y no aprueba lo nuevo", async () => {
    const id = "20261229-211300";
    const { draft } = await save(id);
    const { versions } = await verdictsOf(id);
    await edit(id, { gancho: "¿Cuál abriste ayer?" });
    const known = await reloop.json<ScriptVerdicts>("GET", `${pathOf(id)}/verdicts?draft=${draft!.id}`);
    expect(known[1].versions.map((version) => version.id)).toEqual(versions.map((version) => version.id));
    const late = {
      ...(await requestOver(id)),
      versions: versions.map(({ opening, id: read }) => ({ opening, id: read })),
    };
    const [status, kept] = await send(id, late);
    expect({ status, kept }).toMatchObject({ status: 200, kept: { late: true, revision: 1, decision: "candidate" } });
    const after = await verdictsOf(id);
    expect([decisions(after), changed(after)]).toEqual([
      [null, "candidate"],
      [["opening"], null],
    ]);
    // the same report again is the one that is there
    expect((await send(id, late))[1].id).toBe(kept.id);
    expect((await verdictsOf(id)).verdicts).toHaveLength(1);
    // one that arrives after a newer reading of the words of now does not replace it
    await send(id, await requestOver(id, { fingerprint: "huella-2", decision: "rewrite" }));
    await send(id, { ...late, evidence: "otra-prueba", decision: "priority" });
    expect(decisions(await verdictsOf(id))[0]).toBe("rewrite");
    // a text that was never kept has no reading
    expect((await reloop.json("GET", `${pathOf(id)}/verdicts?draft=aaaaaaaaaaaa`))[0]).toBe(409);
  });

  it("la lectura vencida trae lo que encontró, con el lugar que tenía en la versión que se leyó", async () => {
    const id = "20261229-211310";
    const extra = ["Una dice ayer.", "Las dos dicen final."].map((dice) => ({ dice }));
    await save(id, { variantes: extra });
    const own = { ...observation, at: "G", opening: 3, quote: "Las dos dicen final." };
    const sent = await requestOver(id, { decision: "rewrite", observations: [observation, own] });
    const [, saved] = await send(id, sent);
    const fresh = await verdictsOf(id);
    expect(fresh.versions.map(({ verdict }) => verdict?.observations.map((one) => one.id))).toEqual([
      [`${saved.id}-0`],
      [`${saved.id}-0`],
      [`${saved.id}-0`, `${saved.id}-1`],
    ]);
    // its opening moves and the body changes: the note still says where it was read
    await edit(id, { variantes: [extra[1], extra[0]], partes: ["Compará el día."] });
    const after = await verdictsOf(id);
    expect(decisions(after)).toEqual([null, null, null]);
    expect(after.versions.map(({ stale }) => stale?.observations)).toEqual([
      [{ ...observation, severity: "advice", id: `${saved.id}-0` }],
      [
        { ...observation, severity: "advice", id: `${saved.id}-0` },
        { ...own, severity: "advice", id: `${saved.id}-1` },
      ],
      [{ ...observation, severity: "advice", id: `${saved.id}-0` }],
    ]);
  });

  it("dice qué apertura elegiría quien leyó, solo si comparó más de una y aunque cambie de lugar", async () => {
    const id = "20261229-211320";
    await save(id, { variantes: ["Una dice ayer.", "Las dos dicen final."].map((dice) => ({ dice })) });
    const all = await requestOver(id, { best: 2 });
    await send(id, all);
    expect(preferred(await verdictsOf(id))).toEqual([false, true, false]);
    await edit(id, { variantes: ["Las dos dicen final.", "Una dice ayer."].map((dice) => ({ dice })) });
    expect(preferred(await verdictsOf(id))).toEqual([false, false, true]);
    const { versions } = await requestOver(id);
    await send(id, { ...all, fingerprint: "huella-2", best: 1, versions: versions.slice(0, 1) });
    expect(preferred(await verdictsOf(id))[0]).toBe(false);
  });

  it("un informe tardío no pisa el rechazo de una versión posterior en la apertura que no cambió", async () => {
    const id = "20261229-211700";
    await save(id);
    const late = await requestOver(id, { decision: "candidate" });
    await edit(id, { gancho: "¿Cuál abriste ayer?" });
    await send(id, await requestOver(id, { fingerprint: "huella-2", decision: "blocked" }));
    expect((await send(id, late))[1]).toMatchObject({ late: true, revision: 1 });
    const after = await verdictsOf(id);
    expect(decisions(after)).toEqual(["blocked", "blocked"]);
    expect(after.verdicts).toHaveLength(2);
    // back to what it read, that report is the one of its words
    await edit(id, { gancho: script.ganchos[0]!.dice });
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", "blocked"]);
  });

  it("una idea protegida entre la lectura y su llegada figura sin comprobar", async () => {
    const id = "20261229-211800";
    await save(id);
    const request = await requestOver(id);
    const before = new Date(Date.now() - 60_000).toISOString();
    const idea = { mode: "meaning", field: "body-1", quote: "la hora", condition: "Que se compara la hora" };
    const protect = { json: { id: "dddddddd0003", ...idea } };
    expect((await reloop.json("POST", `/api/history/scripts/${id}/protections`, protect))[0]).toBe(200);
    const unchecked = async () => (await verdictsOf(id)).versions.map((version) => version.unchecked.length);
    expect((await send(id, { ...request, readAt: before }))[1].readAt).toBe(before);
    expect(await unchecked()).toEqual([1, 1]);
    // the same report again keeps when it was read
    expect((await send(id, { ...request, readAt: new Date().toISOString() }))[1].readAt).toBe(before);
    // one that says it was read tomorrow counts from when it arrived
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const [, kept] = await send(id, { ...request, evidence: "otra-prueba", readAt: tomorrow });
    expect(kept.readAt).toBe(kept.at);
    expect(await unchecked()).toEqual([0, 0]);
    // a late one that does not say when, from when its text was saved
    await edit(id, { gancho: "¿Y ahora?" });
    const [, late] = await send(id, { ...request, evidence: "tercera-prueba" });
    expect(late.readAt < kept.at).toBe(true);
    expect((await send(id, { ...request, evidence: "cuarta-prueba", readAt: "ayer" }))[0]).toBe(400);
  });

  it("dice qué ideas protegidas nadie comprobó, sin invalidar una lectura por proteger", async () => {
    const id = "20261229-211400";
    await save(id);
    await send(id, await requestOver(id));
    const protect = (sent: object) => reloop.json("POST", `/api/history/scripts/${id}/protections`, { json: sent });
    const idea = { mode: "meaning", field: "body-1", quote: "la hora", condition: "Que se compara la hora" };
    expect((await protect({ id: "dddddddd0001", ...idea }))[0]).toBe(200);
    expect((await protect({ id: "dddddddd0002", mode: "words", field: "body-1", quote: "la hora" }))[0]).toBe(200);
    const unchecked = async () =>
      (await verdictsOf(id)).versions.map((version) => version.unchecked.map((protection) => protection.id));
    expect(decisions(await verdictsOf(id))).toEqual(["candidate", "candidate"]);
    expect(await unchecked()).toEqual([["dddddddd0001"], ["dddddddd0001"]]);
    // a reading that came after has it in front
    await send(id, await requestOver(id, { evidence: "otra-prueba" }));
    expect(await unchecked()).toEqual([[], []]);
    await edit(id, { gancho: "¿Y ahora?" });
    expect(await unchecked()).toEqual([[], []]);
    await edit(id, { partes: ["Compará la hora de hoy."] });
    expect(await unchecked()).toEqual([["dddddddd0001"], ["dddddddd0001"]]);
  });

  it("antes de aceptar una parte dice qué aperturas vuelven a borrador", async () => {
    const id = "20261229-211500";
    await save(id);
    await send(id, await requestOver(id));
    const history = `/api/history/scripts/${id}`;
    const [, candidate] = await reloop.json<{ id: string }>("POST", `${history}/candidates`, {
      json: { ganchos: [{ dice: "Tres pasos." }], partes: [{ texto: "Compará la hora." }, { texto: "Y el día." }] },
      headers: { "x-reloop-author": "claude" },
    });
    const preview = async (picks?: object[]) => {
      const [, { version }] = await reloop.json<{ version: string }>("GET", history);
      const json = { request: "000000000000", expected: version, source: { candidate: candidate.id }, preview: true };
      return (
        await reloop.json<ProtectedPreview>("POST", `${history}/apply`, { json: { ...json, ...(picks && { picks }) } })
      )[1].unread;
    };
    expect(await preview()).toEqual([
      { opening: 1, changed: ["opening", "body"] },
      { opening: 2, changed: ["body"] },
    ]);
    expect(await preview([{ list: "openings", from: 0, place: { over: 0 } }])).toEqual([
      { opening: 1, changed: ["opening"] },
    ]);
    // what is already a draft does not lose anything
    await edit(id, { gancho: "¿Y ahora?" });
    expect(await preview([{ list: "openings", from: 0, place: { over: 0 } }])).toEqual([]);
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

it("separa el mapa de la apertura y nunca acredita por una opinión", async () => {
  const id = "20261229-092004";
  await save(id);
  const feedback = {
    at: "B1",
    field: "text",
    opening: 2,
    source: "participant",
    authorized: true,
    mode: "interrupted",
    group: "target",
    reason: "Preferí verificar la hora.",
    quote: "Compará la hora.",
    synthetic: true,
  };
  const base = await requestOver(id, { decision: "rewrite" });
  const post = (point: object) => send(id, { ...base, interest: [point] });
  expect((await post({ ...feedback, authorized: false }))[0]).toBe(400);
  expect((await post({ ...feedback, opening: 3 }))[0]).toBe(400);
  expect((await post({ ...feedback, at: "B3" }))[0]).toBe(400);
  expect((await post({ ...feedback, quote: "Texto ajeno." }))[0]).toBe(400);
  expect((await post({ ...feedback, code: "privado" }))[0]).toBe(200);
  const result = await verdictsOf(id);
  expect(JSON.stringify(result)).not.toContain("privado");
  expect(result.versions.map(({ verdict }) => verdict?.interest)).toEqual([[], [feedback]]);
  expect(decisions(result)).toEqual(["rewrite", "rewrite"]);
  await edit(id, { partes: ["Otro texto."] });
  expect(decisions(await verdictsOf(id))).toEqual([null, null]);
});
