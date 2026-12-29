// @vitest-environment node
/** What was expected of a video stays as it was written, over the real server and a real bucket. */
import { afterAll, beforeAll, expect, it } from "vitest";
import { heardOpening, type Forecast, type Forecasts, type ScriptCut } from "../../web/src/comun/forecasts.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

const guide =
  "POR QUÉ: una previsión escrita después de ver los números no predice nada. CÓMO: revisá server/storage/forecasts.ts.";
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});

const HOOKS = ["¿Cuál es la <em>última</em> planilla?", "Hay dos planillas iguales.", "Abriste la planilla vieja."];
const scriptPath = (id: string) => `/api/preproduction/scripts/${id}`;
async function addScript(id: string): Promise<Script> {
  const [status, saved] = await server.json<Script>("PUT", scriptPath(id), {
    json: {
      titulo: "Dos planillas",
      ganchos: [{ dice: HOOKS[0], angulo: "pregunta" }],
      variantes: HOOKS.slice(1).map((dice) => ({ dice })),
      partes: [{ texto: "Compará la hora." }],
      cierre: "¿Cómo las distinguís?",
      idea: "Saber cuál abrir",
      intencion: "educar",
      forma: "demo",
      segundos: 30,
      pedido: { tipo: "comenta", palabra: "COPIA", que: "Una plantilla" },
    },
    headers: { "x-reloop-author": "claude" },
  });
  expect(status).toBe(200);
  return saved;
}
async function addCut(says: string): Promise<string> {
  const vid = await addVideo(server);
  const segments = [{ s: 0, e: 2, t: says }];
  expect((await server.json("PATCH", "/api/meta/" + vid, { json: { tx: { segments } } }))[0]).toBe(200);
  return vid;
}
const write = (vid: string, script: Script, extra: object = {}) =>
  server.json<Forecast & { error?: string }>("POST", "/api/forecasts/" + vid, {
    json: {
      script: script.id,
      editado_base: script.editado,
      hypothesis: "Siguen hasta la prueba.",
      seen: false,
      ...extra,
    },
  });
const read = async (vid: string) => (await server.json<Forecasts>("GET", "/api/forecasts/" + vid))[1];
const measure = (vid: string) =>
  server.json("PUT", "/api/outcomes/" + vid, { json: { revision: 0, values: { views: 9 } } });
const publish = (vid: string) =>
  server.json("PUT", "/api/production/publications/video:" + vid, { json: { revision: 0, published: true } });

it("finds the forecast written before and which of the variants was published", async () => {
  const script = await addScript("20261229-100000");
  const cuts = [
    await addCut("Cual es la ultima planilla. Compará"),
    await addCut("Hay dos planillas iguales, compará la hora"),
  ];
  const saved = [];
  for (const [index, vid] of cuts.entries()) {
    const [status, forecast] = await write(vid, script, {
      hypothesis: `Espero ${index}`,
      risk: { reason: "Tarda", quote: "la hora" },
    });
    expect([status, forecast.opening, forecast.heard]).toEqual([200, index + 1, index + 1]);
    saved.push(forecast);
  }
  expect(saved[0]).toMatchObject({
    retrospective: false,
    script: script.id,
    revision: 1,
    hook: HOOKS[0],
    angle: "pregunta",
    mechanism: "pregunta",
    topic: "Saber cuál abrir",
    lines: ["Compará la hora."],
    closing: "¿Cómo las distinguís?",
    intent: "educar",
    risk: { reason: "Tarda", quote: "la hora" },
    reading: null,
  });
  expect(saved[0]!.file.bytes).toBeGreaterThan(0);
  expect(saved[0]!.version).not.toBe(saved[1]!.version);
  await publish(cuts[1]!);
  await measure(cuts[1]!);
  // the script changes afterwards: what was foreseen is still about the version of that day
  await server.json("POST", scriptPath(script.id), { json: { variantes: [{ dice: "Otra apertura." }] } });
  expect(await read(cuts[1]!), `ERROR: los resultados o el guion tocaron la previsión. ${guide}`).toEqual({
    history: [saved[1]],
    published: true,
    known: true,
  });
  const [, listed] = await server.json<ScriptCut[]>("GET", scriptPath(script.id) + "/cuts");
  expect(listed.map(({ vid, opening, published, current }) => [vid, opening, published, current])).toEqual([
    [cuts[1], 2, true, false],
    [cuts[0], 1, false, true],
  ]);
});

it("says it is an analysis afterwards when the numbers were known, whatever is sent", async () => {
  const script = await addScript("20261229-100100");
  const measured = await addCut(HOOKS[1]!);
  await measure(measured);
  const [, late] = await write(measured, script);
  expect(late.retrospective, `ERROR: pasó por previsión. ${guide}`).toBe(true);
  // a screenshot of the statistics is enough to know them
  const seenInFile = await addCut(HOOKS[1]!);
  await server.json("POST", `/api/outcomes/${seenInFile}/captures`, {
    body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
  });
  expect((await write(seenInFile, script))[1].retrospective).toBe(true);
  // out, without numbers in Reloop: only the person knows
  const out = await addCut(HOOKS[1]!);
  expect((await publish(out))[0]).toBe(200);
  const versions = async () => (await server.json<unknown[]>("GET", `/api/history/scripts/${script.id}`))[1];
  const before = JSON.stringify(await versions());
  expect((await write(out, script, { seen: undefined }))[0]).toBe(400);
  expect(JSON.stringify(await versions()), `ERROR: un pedido rechazado dejó otra versión del guion. ${guide}`).toBe(
    before,
  );
  expect((await write(out, script, { seen: true }))[1].retrospective).toBe(true);
  expect((await write(out, script, { seen: false, hypothesis: "Otra" }))[1].retrospective).toBe(false);
  // an earlier forecast is not relabelled when the numbers come
  const early = await addCut(HOOKS[1]!);
  await write(early, script);
  await measure(early);
  await write(early, script, { hypothesis: "Ahora lo entiendo" });
  expect((await read(early)).history.map(({ retrospective }) => retrospective)).toEqual([true, false]);
});

it("does not guess the opening, nor lose or repeat a forecast", async () => {
  const script = await addScript("20261229-100200");
  const unclear = await addCut("Hola a todos");
  expect((await write(unclear, script))[1].error).toContain("qué apertura");
  expect((await write(unclear, script, { opening: 9 }))[0]).toBe(400);
  const [, chosen] = await write(unclear, script, { opening: 3 });
  expect([chosen.opening, chosen.heard]).toEqual([3, null]);
  expect((await write(unclear, script, { opening: 3 }))[1].at).toBe(chosen.at);
  expect((await write(unclear, script, { opening: 3, editado_base: script.editado - 5 }))[0]).toBe(409);
  const together = await Promise.all(
    ["Uno", "Dos", "Tres"].map((hypothesis) => write(unclear, script, { opening: 1, hypothesis })),
  );
  const kept = together.filter(([status]) => status === 200).map(([, { id }]) => id);
  const ids = (await read(unclear)).history.map(({ id }) => id);
  expect(together.every(([status]) => status === 200 || status === 409)).toBe(true);
  expect(ids.toString().length, `ERROR: se perdió una previsión que dijo guardada. ${guide}`).toBe(
    [chosen.id, ...kept].toString().length,
  );
  expect(ids).toEqual(expect.arrayContaining([chosen.id, ...kept]));
});

it.each([
  ["sin hipótesis", { hypothesis: "  " }, 400],
  ["un público vacío", { audience: "  " }, 400],
  ["un juicio inválido", { judgment: 2 }, 400],
  ["una promesa demasiado larga", { promise: "a".repeat(601) }, 400],
  ["una hipótesis demasiado larga", { hypothesis: "a".repeat(601) }, 400],
  ["un riesgo sin motivo", { risk: { quote: "la hora" } }, 400],
  ["un guion que no existe", { script: "20200101-000000" }, 404],
  ["un guion inválido", { script: "../otro" }, 400],
  ["una respuesta que no es sí o no", { seen: "no" }, 400],
])("rejects %s and keeps nothing", async (_name, extra, expected) => {
  const script = await addScript("20261229-100300");
  const vid = await addCut(HOOKS[1]!);
  expect((await write(vid, script, extra))[0]).toBe(expected);
  expect((await read(vid)).history).toEqual([]);
});

it("going back to an earlier opening is written down, and only the last one answers itself", async () => {
  const script = await addScript("20261229-100250");
  const vid = await addCut("Hola a todos");
  for (const opening of [1, 2, 1, 1]) expect((await write(vid, script, { opening }))[0]).toBe(200);
  const { history } = await read(vid);
  expect(
    history.map(({ opening }) => opening),
    `ERROR: quedó la apertura equivocada. ${guide}`,
  ).toEqual([1, 2, 1]);
  expect(new Set(history.map(({ id }) => id)).size).toBe(3);
  const [, [listed]] = await server.json<ScriptCut[]>("GET", scriptPath(script.id) + "/cuts");
  expect(listed!.opening).toBe(1);
  // the transcript comes later: the same forecast now says what is heard
  await server.json("PATCH", "/api/meta/" + vid, { json: { tx: { segments: [{ s: 0, e: 2, t: HOOKS[0] }] } } });
  expect((await write(vid, script, { opening: 1 }))[1]).toMatchObject({ heard: 1, revision: 1 });
  const [, edited] = await server.json<Script>("POST", scriptPath(script.id), { json: { cierre: "¿Y ahora?" } });
  expect((await write(vid, edited, { opening: 1 }))[1].revision, `ERROR: apunta a otra versión. ${guide}`).toBe(2);
});

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
it("numbers read before the forecast show that it came afterwards, without touching what was written", async () => {
  const script = await addScript("20261229-100260");
  const cases: [string, boolean][] = [
    [day(-25), true],
    [day(0), false],
  ];
  for (const [capturedAt, afterwards] of cases) {
    const vid = await addCut(HOOKS[1]!);
    const [, saved] = await write(vid, script);
    const values = { views: 9, capturedAt };
    expect((await server.json("PUT", "/api/outcomes/" + vid, { json: { revision: 0, values } }))[0]).toBe(200);
    const [shown] = (await read(vid)).history;
    expect(shown, `ERROR: ${capturedAt} se rotuló mal. ${guide}`).toEqual({ ...saved, retrospective: afterwards });
    const kept = await (await server.bucket.get(`forecasts/${vid}.json`))!.json<Forecast[]>();
    expect(kept).toEqual([saved]);
    // the day was a mistake: once it is corrected, the forecast is what it was
    const fixed = { revision: 1, corrects: 1, values: { views: 9, capturedAt: day(0) } };
    expect((await server.json("PUT", "/api/outcomes/" + vid, { json: fixed }))[0]).toBe(200);
    expect((await read(vid)).history, `ERROR: una fecha ya corregida cambia la previsión. ${guide}`).toEqual([saved]);
  }
});

it("goes away with its video, and one in the trash is not listed", async () => {
  const script = await addScript("20261229-100400");
  const vid = await addCut(HOOKS[1]!);
  await write(vid, script);
  const bulk = (action: string) => server.json("POST", "/api/videos/bulk", { json: { vids: [vid], action } });
  await bulk("delete");
  expect((await server.json<ScriptCut[]>("GET", scriptPath(script.id) + "/cuts"))[1]).toEqual([]);
  await bulk("purge");
  expect(await server.bucket.get(`forecasts/${vid}.json`)).toBeNull();
});

it.each([
  ["una sola, con marcas y sin tildes", "cual es la ultima planilla, mirá", HOOKS, 1],
  ["con signos escapados", "Una planilla algo más", ["Una <em>plani</em>lla &amp; algo"], 1],
  ["dos tomas seguidas", "Hay dos planillas iguales. Abriste la planilla vieja.", HOOKS, null],
  ["dos que empiezan igual", "Hay dos planillas iguales hoy", ["Hay dos planillas", "Hay dos planillas iguales"], null],
  ["ninguna", "Hola", HOOKS, null],
  ["a mitad del video", "Hola. Hay dos planillas iguales", HOOKS, null],
  ["sin transcripción", undefined, HOOKS, null],
  ["una apertura vacía", "Hola", [""], null],
])("hears the opening: %s", (_name, says, hooks, expected) => {
  expect(heardOpening(says, hooks)).toBe(expected);
});

it("conserva la lectura previa junto con la apertura, el pedido y el corte que se juzgaron", async () => {
  const script = await addScript("20261229-102030");
  const vid = await addCut("¿Cuál es la última planilla?");
  const context = {
    plannedFirstFrame: "Dos archivos con el mismo nombre.",
    mechanism: "Una pregunta obliga a elegir.",
    promise: "Distinguir la copia más nueva.",
    demonstration: "Dos fechas en pantalla.",
    audience: "Quienes comparten planillas.",
    narrative: "Problema, comparación y decisión.",
    judgment: "Se entiende la prueba, pero llega tarde.",
  };
  const issue = `ERROR: cambió el contexto de una previsión. ${guide}`;
  const [status, first] = await write(vid, script, context);
  expect(status, `${issue}`).toBe(200);
  expect(first, `${issue}`).toMatchObject({
    ...context,
    angle: "pregunta",
    request: "comenta",
    keyword: "COPIA",
    offer: "Una plantilla",
    format: "demo",
    planned: 30,
  });
  expect((await write(vid, script, { ...context, promise: "  " + context.promise }))[1].id, `${issue}`).toBe(first.id);
  await measure(vid);
  const [, other] = await write(vid, script, { ...context, judgment: "Después de ver los datos." });
  expect(other.id, `${issue}`).not.toBe(first.id);
  expect(other.retrospective, `${issue}`).toBe(true);
  expect((await read(vid)).history, `${issue}`).toEqual([other, first]);
});
