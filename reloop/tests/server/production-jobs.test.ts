// @vitest-environment node
/** Runs the durable production queue in the same Worker as the phone and the desktop. */
import { emptyBrief } from "../../web/src/comun/production/constants/brief.ts";
import { beforeAll, afterAll, it, describe, expect } from "vitest";
import { startTestServer, addVideo, type TestServer } from "./server-harness.ts";

const submissionError =
  "ERROR: El alta no conservó un único pedido en cola. POR QUÉ: Repetir el envío tras un corte no debe duplicar ni reemplazar trabajo. CÓMO: Revisá createJob en production/jobs.ts.";
const workerError =
  "ERROR: La entrega al asistente ignoró el modo elegido. POR QUÉ: Un pedido manual o una escucha apagada excluyen el inicio automático. CÓMO: Revisá el reclamo en production/jobs.ts y GET /api/watch/listen.";
const leaseError =
  "ERROR: El permiso de ejecución se compartió o siguió vigente. POR QUÉ: Solo un asistente puede informar avances del intento actual. CÓMO: Revisá el reclamo y reportJob en production/jobs.ts.";
const progressError =
  "ERROR: Se perdió el avance al interrumpir o retomar. POR QUÉ: La siguiente ejecución tiene que conservar cada entrega verificada. CÓMO: Revisá las transiciones de reportJob en production/jobs.ts.";
const replyError =
  "ERROR: La respuesta no reanudó la pregunta pendiente. POR QUÉ: El asistente necesita la conversación completa para continuar. CÓMO: Revisá las acciones question y reply en production/jobs.ts.";
const cancelError =
  "ERROR: Un avance tardío cambió la cancelación. POR QUÉ: El pedido debe seguir cancelándose hasta que el asistente confirme. CÓMO: Revisá el caso cancelling de reportJob en production/jobs.ts.";
const expiryError =
  "ERROR: El intento vencido sigue activo o no se puede retomar. POR QUÉ: La persona tiene que recuperar el pedido sin aceptar entregas atrasadas. CÓMO: Revisá leaseUntil en production/jobs.ts y production/job-store.ts.";
const deliveryError =
  "ERROR: Se aceptó una entrega incompleta o de otro tipo. POR QUÉ: Solo los resultados utilizables pueden completar el pedido. CÓMO: Revisá la validación de salidas de reportJob en production/jobs.ts.";
const contextError =
  "ERROR: El pedido manual perdió el contexto del proyecto. POR QUÉ: Cambiar de asistente debe conservar a quién se dirige la pieza. CÓMO: Revisá la captura de contexto en production/jobs.ts.";
const replacementError =
  "ERROR: La reanudación no distinguió la entrega descartada del reemplazo. POR QUÉ: Una pieza en la papelera no sirve como resultado. CÓMO: Revisá las referencias vigentes de reportJob en production/jobs.ts.";
const batchError =
  "ERROR: La cantidad de entregas no coincide con el pedido. POR QUÉ: Un original no es un resultado y el reintento debe sumar las piezas que faltan. CÓMO: Revisá expected y outputs en production/jobs.ts.";
const sourceError =
  "ERROR: Una fuente ausente bloqueó la cola o no permitió reanudarla. POR QUÉ: El resto de los pedidos debe avanzar mientras se recupera la pieza. CÓMO: Revisá el reclamo y la reanudación en production/jobs.ts.";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});

const jobs = "/api/production/jobs";
const id = "abcd1234abcd1234";
const jobUrl = jobs + "/" + id;
const request = { projectId: "project:" + id, request: "Prepará un reel", kind: "edit", resources: [], mode: "auto" };
const claim = async (url = jobUrl, agent = "claude") =>
  server.json<{ lease: string; job: { revision: number } }>("POST", url + "/claim", { json: { agent } });
const report = (lease: string, event: string, message: string, outputs: string[] = [], url = jobUrl) =>
  server.json("POST", url + "/report", { json: { lease, event, message, outputs } });
const command = (revision: number, action: string, url = jobUrl, text = "") =>
  server.json("PATCH", url, { json: { revision, action, text } });
describe("durable jobs", () => {
  it("deduplicates an uncertain request and rejects different data with the same key", async () => {
    const result = await server.json("PUT", jobUrl, { json: request });
    expect(result[0], `${submissionError}`).toBe(200);
    expect(result[1], `${submissionError}`).toMatchObject({
      id,
      ...request,
      revision: 1,
      state: "queued",
      outputs: [],
    });
    expect(await server.json("PUT", jobUrl, { json: request }), `${submissionError}`).toStrictEqual(result);
    expect((await server.json("PUT", jobUrl, { json: { ...request, request: "Otra" } }))[0], `${submissionError}`).toBe(
      409,
    );
    expect((await server.json("GET", jobs))[1].jobs, `${submissionError}`).toContainEqual(
      expect.objectContaining({ id, state: "queued" }),
    );
    await command(1, "cancel");
  });
  it("completes a free request with whatever piece Claude chose, or with an answer alone", async () => {
    const guide =
      "ERROR: Un pedido libre no se pudo terminar. POR QUÉ: Claude decide el formato y a veces la respuesta alcanza. CÓMO: Revisá freeform en DELIVERIES de production/jobs.ts.";
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    const url = jobs + "/f111223344556677";
    const sent = { ...request, kind: "freeform", request: "Quiero contar cómo sacar un turno" };
    expect((await server.json("PUT", url, { json: sent }))[0], `${guide}`).toBe(200);
    const { lease } = (await claim(url))[1];
    expect((await report(lease, "complete", "Te dejé tres ángulos.", [], url))[1], `${guide}`).toMatchObject({
      state: "completed",
      kind: "freeform",
    });
  });
  it("never dispatches automatic work while the listener is off", async () => {
    const url = jobs + "/a111223344556677";
    await server.json("PUT", "/api/watch", { json: { enabled: false } });
    await server.json("PUT", url, { json: request });
    expect((await claim(url))[0], `${workerError}`).toBe(409);
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    expect(
      await (await server.request("GET", "/api/watch/listen?since=1&claude=ready")).text(),
      `${workerError}`,
    ).toMatch(/^wait \d+ .*production:a111223344556677/);
    await command(1, "cancel", url);
  });
  it("gives the job to one worker, keeps partial results and invalidates its lease on resume", async () => {
    const url = jobs + "/a222223344556677";
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    await server.json("PUT", url, { json: request });
    const attempts = await Promise.all([claim(url), claim(url)]);
    expect(attempts.map(([status]) => status).sort(), `${leaseError}`).toStrictEqual([200, 409]);
    const lease = attempts.find(([status]) => status === 200)![1].lease;
    expect((await server.json("GET", url))[1].lease, `${leaseError}`).toBeUndefined();
    const output = "video:" + (await addVideo(server));
    expect(
      (await report(lease, "progress", "Un video verificado", [output], url))[1],
      `${progressError}`,
    ).toMatchObject({
      outputs: [output],
      state: "running",
    });
    const [, failed] = await report(lease, "fail", "Falta una toma", [], url);
    expect(failed, `${progressError}`).toMatchObject({ state: "failed", outputs: [output] });
    expect((await command(Number(failed.revision), "resume", url))[1], `${progressError}`).toMatchObject({
      state: "queued",
      outputs: [output],
    });
    const [, next] = await claim(url);
    expect(next.lease, `${leaseError}`).not.toBe(lease);
    expect((await report(lease, "complete", "Atrasado", [], url))[0], `${leaseError}`).toBe(409);
    expect((await report(next.lease, "complete", "Ya quedó", [output], url))[1], `${progressError}`).toMatchObject({
      outputs: [output],
      state: "completed",
      attempt: 2,
    });
    expect((await claim(url))[0], `${leaseError}`).toBe(409);
  });
  it("holds a question for the person, accepts an answer and cooperatively cancels the next attempt", async () => {
    const url = jobs + "/bb11223344556677";
    await server.json("PUT", url, { json: { ...request, mode: "manual" } });
    expect((await claim(url))[0], `${workerError}`).toBe(409);
    const [, taken] = await claim(url, "codex");
    const [, pending] = await report(taken.lease, "question", "¿Qué te dijo?", [], url);
    expect(pending.state, `${replyError}`).toBe("waiting");
    expect(
      (await command(Number(pending.revision), "reply", url, "Que no entendía."))[1],
      `${replyError}`,
    ).toMatchObject({
      state: "queued",
      messages: [{ text: "¿Qué te dijo?" }, { text: "Que no entendía." }],
    });
    const [, next] = await claim(url, "codex");
    expect((await command(next.job.revision, "cancel", url))[1].state, `${cancelError}`).toBe("cancelling");
    expect((await report(next.lease, "progress", "Listo", [], url))[1].state, `${cancelError}`).toBe("cancelling");
    expect((await report(next.lease, "cancelled", "Cancelado", [], url))[1].state, `${cancelError}`).toBe("cancelled");
  });
  it("makes a lost worker recoverable and rejects an expired completion", async () => {
    const url = jobs + "/cc11223344556677";
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    await server.json("PUT", url, { json: request });
    const [, taken] = await claim(url);
    const key = "production/jobs/cc11223344556677.json";
    const stored = await (await server.bucket.get(key))!.json<Record<string, unknown>>();
    await server.bucket.put(key, JSON.stringify({ ...stored, leaseUntil: "2000-01-01T00:00:00.000Z" }));
    expect((await server.json("GET", url))[1].state, `${expiryError}`).toBe("interrupted");
    expect((await report(taken.lease, "complete", "Tarde", [], url))[0], `${expiryError}`).toBe(409);
    const [, resumed] = await command(taken.job.revision, "resume", url);
    expect(resumed.state, `${expiryError}`).toBe("queued");
    await command(Number(resumed.revision), "cancel", url);
  });
  it("leaves unfinished uploads out of the results and refuses to complete without a delivery", async () => {
    const url = jobs + "/cc88223344556677";
    await server.json("PUT", url, { json: { ...request, mode: "manual" } });
    const [, taken] = await claim(url, "other");
    const [, partial] = await server.json("POST", "/api/upload/start", {
      json: { title: "Parcial", type: "video/mp4" },
    });
    expect(
      (await report(taken.lease, "complete", "Falta subir", ["video:" + partial.vid], url))[0],
      `${deliveryError}`,
    ).toBe(422);
    expect((await report(taken.lease, "complete", "Sin entrega", [], url))[0], `${deliveryError}`).toBe(422);
    const [, idea] = await server.json("POST", "/api/ideas", {
      json: { title: "Una idea para editar", body: "Una frase" },
    });
    expect((await report(taken.lease, "complete", "Otra cosa", ["idea:" + idea.id], url))[0], `${deliveryError}`).toBe(
      422,
    );
    expect((await server.json("GET", url))[1], `${deliveryError}`).toMatchObject({ state: "running", outputs: [] });
  });
  it("refreshes consent before starting work and excludes other people and styles", async () => {
    const url = jobs + "/4321abcd12345678";
    const projectId = "project:1234567812345678";
    await server.json("PUT", "/api/production/projects/" + projectId, {
      json: { ...emptyBrief, revision: 0, profile: "ana", style: "claro", title: "Preparación", audience: "Docentes" },
    });
    const preference = "/api/production/preferences/";
    for (const [index, fields] of [
      { profile: "ana", style: "claro", text: "Más pausa" },
      { profile: "juan", style: "claro", text: "Voz rápida" },
      { profile: "ana", style: "otro", text: "Distinto" },
      { profile: "ana", style: "claro", text: "En revisión" },
    ].entries()) {
      await server.json("PUT", preference + "223344556677889" + index, {
        json: { projectId, scope: "style", source: "Comentario", ...fields },
      });
    }
    expect(
      (await server.json("PUT", url, { json: { ...request, projectId } }))[1].context,
      `${contextError}`,
    ).toMatchObject({
      preferences: ["En revisión", "Más pausa"],
    });
    await server.json("PATCH", preference + "2233445566778893", { json: { active: false, revision: 1 } });
    expect((await command(1, "manual", url))[1], `${contextError}`).toMatchObject({ mode: "manual" });
    expect((await claim(url, "codex"))[1].job, `${contextError}`).toMatchObject({
      context: { brief: { audience: "Docentes" }, preferences: ["Más pausa"] },
    });
  });
  it.each([
    { request: " " },
    { projectId: "../" },
    { kind: "command" },
    { mode: "exec" },
    { resources: ["video:invalid"] },
  ])("rejects requests outside the editorial contract", async (invalid) => {
    expect(
      (await server.json("PUT", jobUrl, { json: { ...request, ...invalid } }))[0],
      "ERROR: Se guardó un pedido inválido. POR QUÉ: Los datos incompatibles harían fallar al asistente. CÓMO: Revisá la validación de entrada en production/jobs.ts.",
    ).toBe(400);
  });
});

it("refuses a retained delivery that went to the trash before the job resumed", async () => {
  const url = jobs + "/cc88223344556672";
  const video = await addVideo(server);
  const output = "video:" + video;
  await server.json("PUT", url, { json: { ...request, mode: "manual" } });
  const [, first] = await claim(url, "codex");
  await report(first.lease, "progress", "Primera versión", [output], url);
  const [, failed] = await report(first.lease, "fail", "Falta revisar", [], url);
  expect((await server.json("DELETE", "/api/videos/" + video))[0], `${replacementError}`).toBe(200);
  expect((await command(failed.revision as number, "resume", url))[0], `${replacementError}`).toBe(200);
  const [, next] = await claim(url, "codex");
  expect((await report(next.lease, "complete", "Listo", [], url))[0], `${replacementError}`).toBe(422);
  expect((await report(next.lease, "complete", "Listo", [output], url))[0], `${replacementError}`).toBe(422);
  expect((await server.json("GET", url))[1], `${replacementError}`).toMatchObject({
    state: "running",
    outputs: [output],
  });
  const replacement = "video:" + (await addVideo(server));
  expect(
    (await report(next.lease, "complete", "Reemplazo", [replacement], url))[1],
    `${replacementError}`,
  ).toMatchObject({
    state: "completed",
    outputs: [replacement],
  });
});

it("keeps an incomplete batch for retry and never treats source clips as new deliveries", async () => {
  const url = jobs + "/ff01234567891111";
  const source = "video:" + (await addVideo(server));
  const one = "video:" + (await addVideo(server)),
    two = "video:" + (await addVideo(server)),
    three = "video:" + (await addVideo(server));
  const sent = {
    ...request,
    request: "Sacame tres videos de este material",
    kind: "variants",
    mode: "manual",
    resources: [source],
  };
  expect((await server.json("PUT", url, { json: sent }))[0], `${batchError}`).toBe(200);
  const [, taken] = await claim(url, "codex");
  expect((await report(taken.lease, "complete", "Listo", [source, one, two], url))[0], `${batchError}`).toBe(422);
  expect((await report(taken.lease, "complete", "Listo", [one, two], url))[1], `${batchError}`).toMatchObject({
    state: "failed",
    outputs: [one, two],
    expected: 3,
  });
  const [, partial] = await server.json("GET", url);
  await command(Number(partial.revision), "resume", url);
  const [, again] = await claim(url, "codex");
  expect((await report(again.lease, "complete", "Listo", [three], url))[1], `${batchError}`).toMatchObject({
    state: "completed",
    outputs: [one, two, three],
  });
});

it("blocks a missing source once without starving the next automatic request and resumes after restore", async () => {
  const source = await addVideo(server);
  const path = jobs + "/da11ab1e00000001";
  const next = jobs + "/da11ab1e00000002";
  const bulk = (action: string) => server.json("POST", "/api/videos/bulk", { json: { vids: [source], action } });
  await server.json("PUT", "/api/watch", { json: { enabled: true } });
  const payload = { ...request, resources: ["video:" + source] };
  expect((await server.json("PUT", path, { json: payload }))[0], `${sourceError}`).toBe(200);
  expect((await server.json("PUT", next, { json: request }))[0], `${sourceError}`).toBe(200);
  await bulk("delete");
  expect((await claim(path))[0], `${sourceError}`).toBe(422);
  const [, paused] = await server.json("GET", path);
  expect(paused, `${sourceError}`).toMatchObject({
    state: "failed",
    attempt: 0,
    message: expect.stringMatching(/material|pieza/i),
  });
  expect(paused.lease, `${sourceError}`).toBeUndefined();
  expect((await server.json("PUT", path, { json: payload }))[1], `${sourceError}`).toEqual(paused);
  expect(
    await (await server.request("GET", "/api/watch/listen?since=1&claude=ready")).text(),
    `${sourceError}`,
  ).toMatch(/production:da11ab1e00000002/);
  await bulk("restore");
  expect((await command(Number(paused.revision), "resume", path))[1].state, `${sourceError}`).toBe("queued");
  const [, taken] = await claim(path);
  expect(taken.job, `${sourceError}`).toMatchObject({ attempt: 1, state: "running", resources: ["video:" + source] });
  await report(taken.lease, "fail", "Terminó la prueba", [], path);
  await command(1, "cancel", next);
});

it("completes two requested clips from three sources without demanding a third delivery", async () => {
  const url = jobs + "/ff01234567892222";
  const video = async () => "video:" + (await addVideo(server));
  const payload = {
    ...request,
    request: "Con estos tres videos, generá dos clips",
    resources: [await video(), await video(), await video()],
    mode: "manual",
    kind: "variants",
  };
  const [, created] = await server.json("PUT", url, { json: payload });
  const [, taken] = await claim(url, "codex");
  const deliveries = [await video(), await video()];
  const [, completed] = await report(taken.lease, "complete", "Listo", deliveries, url);
  const guide =
    "POR QUÉ: Tres originales alcanzan para pedir dos resultados. CÓMO: revisá requestedPieces en quantities.ts y reportJob en jobs.ts.";
  expect(created.expected, `ERROR: Se contaron las fuentes como salidas. ${guide}`).toBe(2);
  expect(completed, `ERROR: No se aceptaron los dos clips. ${guide}`).toMatchObject({
    state: "completed",
    expected: 2,
    outputs: deliveries,
  });
});
