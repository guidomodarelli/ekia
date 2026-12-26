// @vitest-environment node
/** Runs the durable production queue in the same Worker as the phone and the desktop. */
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
const claim = async (url = jobUrl, agent = "claude", mode = agent === "claude" ? "auto" : "manual") =>
  server.json<{ lease: string; job: { revision: number } }>("POST", url + "/claim", { json: { agent, mode } });
const report = (lease: string, event: string, message: string, outputs: string[] = [], url = jobUrl) =>
  server.json("POST", url + "/report", { json: { lease, event, message, outputs } });
const command = (revision: number, action: string, url = jobUrl, text = "") =>
  server.json("PATCH", url, { json: { revision, action, text } });
describe("durable jobs", () => {
  it("reserva el pedido automático solo para el motor elegido, aunque ambos estén disponibles", async () => {
    const url = jobs + "/b000000011112222";
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    await server.json("PUT", "/api/watch", { json: { provider: "codex" } });
    try {
      await server.json("PUT", url, { json: request });
      const poll = async (extra: string) =>
        (await server.request("GET", "/api/watch/listen?since=1&claude=ready" + extra)).text();
      expect(await poll(""), `${workerError}`).not.toContain("production:");
      expect(await poll("&codex=ready"), `${workerError}`).toMatch(/production:b000000011112222 provider:codex/);
      expect((await claim(url, "claude"))[0], `${workerError}`).toBe(409);
      expect((await claim(url, "codex", "manual"))[0], `${workerError}`).toBe(409);
      const [status, { lease }] = await claim(url, "codex", "auto");
      expect(status, `${workerError}`).toBe(200);
      const [reported, failed] = await report(lease, "fail", "Prueba finalizada", [], url);
      expect([reported, failed.state], `${workerError}`).toEqual([200, "failed"]);
    } finally {
      await server.json("PUT", "/api/watch", { json: { provider: "claude" } });
    }
  });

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
    expect((await claim(url, "codex", "auto"))[0], `${workerError}`).toBe(409);
    const [, taken] = await claim(url, "codex");
    const [, pending] = await report(taken.lease, "question", "¿Qué te dijo?", [], url);
    expect(pending.state, `${replyError}`).toBe("waiting");
    const [longStatus, longAnswer] = await command(Number(pending.revision), "reply", url, "r".repeat(2001));
    expect(
      [longStatus, longAnswer["error"]],
      "ERROR: El rechazo de una respuesta larga no dice cuánto sobra. POR QUÉ: La persona tiene que saber qué acortar. CÓMO: Revisá checkedText en production/workspace.ts.",
    ).toEqual([400, "El texto tiene 2001 caracteres y se admiten hasta 2000: acortá el texto"]);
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
  it("a redo takes its piece and canceling puts it back in review, even if nobody has the page open", async () => {
    const releaseError =
      "ERROR: La pieza sigue «Hacer de nuevo» después de cancelar el pedido. POR QUÉ: nadie la está rehaciendo y el Estudio la muestra ocupada. CÓMO: Revisá releasePiece en production/jobs.ts.";
    const takenError =
      "ERROR: La pieza se puede aprobar mientras hay un pedido para rehacerla. POR QUÉ: Claude la va a reemplazar. CÓMO: Revisá takePiece en production/jobs.ts.";
    const slides = { tipo: "carrusel", fecha: "2026-11-30", titulo: "Mi carrusel", placas: [{ rol: "portada" }] };
    const [, { pieza }] = await server.json<{ pieza: { id: string } }>("POST", "/api/studio/pieces", {
      json: { pieza: slides },
    });
    const pieceUrl = "/api/studio/piece/" + pieza.id;
    const working = { trabajando: { que: "Rehaciendo la placa 1" } };
    const ref = "piece:" + pieza.id;
    const redo = { ...request, projectId: ref, kind: "carousel", resources: [ref], mode: "manual" };
    const state = async () => (await server.json<{ pieza: Record<string, unknown> }>("GET", pieceUrl))[1].pieza;

    // nobody had taken it
    const waiting = jobs + "/bd11223344556677";
    await server.json("PUT", waiting, { json: redo });
    expect((await state())["estado"], `${takenError}`).toBe("hacer_de_nuevo");
    await command(1, "cancel", waiting);
    expect(await state(), `${releaseError}`).toMatchObject({ estado: "revisar", trabajando: null });

    // taken up again: it is busy from that moment
    await command(2, "resume", waiting);
    expect((await state())["estado"], `${takenError}`).toBe("hacer_de_nuevo");
    await command(3, "cancel", waiting);
    expect(await state(), `${releaseError}`).toMatchObject({ estado: "revisar", trabajando: null });

    // Claude was on it: it may still say it is working until it stops
    const taken = jobs + "/be11223344556677";
    await server.json("PUT", taken, { json: redo });
    await server.json("PATCH", pieceUrl, { json: working });
    const [, { lease, job }] = await claim(taken, "codex");
    await command(job.revision, "cancel", taken);
    expect(await state(), `${releaseError}`).toMatchObject({ estado: "revisar", trabajando: null });
    await server.json("PATCH", pieceUrl, { json: working });
    await report(lease, "cancelled", "Frenado", [], taken);
    expect(await state(), `${releaseError}`).toMatchObject({ estado: "revisar", trabajando: null });

    // asked again while the first one was still stopping: its late stop does not free the piece of the new request
    const stopping = jobs + "/af11223344556677";
    await server.json("PUT", stopping, { json: redo });
    const [, slow] = await claim(stopping, "codex");
    await command(slow.job.revision, "cancel", stopping);
    const again = jobs + "/ae11223344556677";
    await server.json("PUT", again, { json: redo });
    await report(slow.lease, "cancelled", "Frenado", [], stopping);
    expect((await state())["estado"], `${takenError}`).toBe("hacer_de_nuevo");
    await command(1, "cancel", again);

    // approved in the meantime: canceling an old request does not undo it
    const late = jobs + "/bf11223344556677";
    await server.json("PUT", late, { json: redo });
    await server.json("PATCH", pieceUrl, { json: { estado: "aprobado" } });
    await command(1, "cancel", late);
    expect((await state())["estado"], `${releaseError}`).toBe("aprobado");

    // a new piece made from this one is not a redo: it stays as it was
    const other = { ...redo, projectId: request.projectId };
    await server.json("PUT", jobs + "/ce11223344556677", { json: other });
    expect((await state())["estado"], `${takenError}`).toBe("aprobado");
    await command(1, "cancel", jobs + "/ce11223344556677");
  });
  it("a redo is not done until the piece has its new version", async () => {
    const versionError =
      "ERROR: Un «Hacer de nuevo» terminó sin versión nueva. POR QUÉ: el pedido desaparece del Estudio y la persona no sabe qué pasó. CÓMO: Revisá el caso complete en production/jobs.ts.";
    const slides = { tipo: "carrusel", fecha: "2026-11-30", titulo: "Otro carrusel", placas: [{ rol: "portada" }] };
    const [, { pieza }] = await server.json<{ pieza: { id: string } }>("POST", "/api/studio/pieces", {
      json: { pieza: slides },
    });
    const ref = "piece:" + pieza.id;
    const url = jobs + "/cf11223344556677";
    const redo = { ...request, projectId: ref, kind: "carousel", resources: [ref], mode: "manual" };
    await server.json("PUT", url, { json: redo });
    const [, { lease }] = await claim(url, "codex");
    const [status, refused] = await report(lease, "complete", "Listo", [ref], url);
    expect(status, `${versionError}`).toBe(422);
    expect(refused.error, `${versionError}`).toContain("versión nueva");

    await server.json("POST", "/api/studio/piece/" + pieza.id + "/version", { json: { placas: slides.placas } });
    expect((await report(lease, "complete", "Listo", [ref], url))[1].state, `${versionError}`).toBe("completed");
  });
  it("lets the person leave a request that failed instead of taking it up again", async () => {
    const url = jobs + "/bc11223344556677";
    await server.json("PUT", url, { json: { ...request, mode: "manual" } });
    const [, taken] = await claim(url, "codex");
    const [, failed] = await report(taken.lease, "fail", "Falta una toma", [], url);
    expect((await command(Number(failed.revision), "cancel", url))[1].state, `${cancelError}`).toBe("cancelled");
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

const learn = async (url: string, sent: Record<string, unknown>, extra: Record<string, unknown>) => {
  await server.json("PUT", url, { json: { ...request, kind: "freeform", mode: "manual", ...sent } });
  const { lease } = (await claim(url, "codex"))[1];
  return server.json("POST", url + "/report", {
    json: { lease, event: "complete", message: "Listo", outputs: [], ...extra },
  });
};
type Saved = { projects: { id: string }[]; preferences: { id: string }[] };
const workspace = async () => (await server.json<Saved>("GET", "/api/production"))[1];

const planOf = async (key: string) => (await workspace()).projects.find((plan) => plan.id === key);

type Sent = { context: { brief: Record<string, string>; preferences: string[] } };

describe("what Claude learns from a request", () => {
  const guide =
    "ERROR: Lo que Claude entendió o tenía que recordar no quedó guardado o no llegó al pedido siguiente. POR QUÉ: La persona ya no completa fichas ni preferencias. CÓMO: Revisá learnedOf y keepLearned en production/workspace.ts y contextOf en production/jobs.ts.";

  it("keeps what it understood and changes only what the next request corrects", async () => {
    const projectId = "project:aa11223344556677";
    const [status] = await learn(
      jobs + "/aa11223344556677",
      { projectId },
      { context: { audience: "Todo el mundo", goal: "Que saquen turno solos" } },
    );
    expect(status, `${guide}`).toBe(200);
    expect(await planOf(projectId), `${guide}`).toMatchObject({
      audience: "Todo el mundo",
      goal: "Que saquen turno solos",
      action: "",
    });
    await learn(jobs + "/aa11223344556688", { projectId }, { context: { audience: "Jubilados" } });
    expect(await planOf(projectId), `${guide}`).toMatchObject({
      audience: "Jubilados",
      goal: "Que saquen turno solos",
    });
    const [, next] = await server.json<Sent>("PUT", jobs + "/aa11223344556699", {
      json: { ...request, mode: "manual", projectId },
    });
    expect(next.context.brief, `${guide}`).toStrictEqual({
      audience: "Jubilados",
      goal: "Que saquen turno solos",
      action: "",
    });
  });
  it("remembers what the person asked to repeat and applies it until it is forgotten", async () => {
    const waiting = jobs + "/aa112233445566aa";
    await server.json("PUT", waiting, { json: { ...request, mode: "manual" } });
    await learn(
      jobs + "/aa112233445566bb",
      { request: "Sacá los zooms, siempre" },
      { remember: ["No usar zooms", "no usar zooms "] },
    );
    const { preferences } = await workspace();
    expect(preferences, `${guide}`).toStrictEqual([
      expect.objectContaining({ text: "No usar zooms", source: "Lo pediste en «Sacá los zooms, siempre»" }),
    ]);
    expect((await claim(waiting, "codex"))[1].job, `${guide}`).toMatchObject({
      context: { preferences: ["No usar zooms"] },
    });
    await server.json("DELETE", "/api/production/preferences/" + preferences[0]!.id);
    const [, later] = await server.json<Sent>("PUT", jobs + "/aa112233445566dd", {
      json: { ...request, mode: "manual" },
    });
    expect(later.context.preferences, `${guide}`).toStrictEqual([]);
  });
  it.each([
    { context: { profile: "ana" } },
    { context: { audience: "" } },
    { context: "Vecinos" },
    { remember: [""] },
    { remember: "siempre" },
  ])("rejects %j without finishing the request", async (extra) => {
    const url = jobs + "/aa112233445566cc";
    const lease = await (async () => {
      await server.json("PUT", url, { json: { ...request, kind: "freeform", mode: "manual" } });
      return (await claim(url, "codex"))[1].lease;
    })();
    const [status] = await server.json("POST", url + "/report", {
      json: { lease, event: "complete", message: "Listo", outputs: [], ...extra },
    });
    expect(status, `${guide}`).toBe(400);
    const [, { state, revision }] = await server.json<{ state: string; revision: number }>("GET", url);
    expect(state, `${guide}`).toBe("running");
    await command(revision, "cancel", url);
    await report(lease, "cancelled", "Frenado", [], url);
    await command(revision + 2, "resume", url);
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
