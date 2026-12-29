// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  metricGroups,
  metricNames,
  publicationOf,
  readBefore,
  replaces,
  sameWindow,
  withReading,
  type Outcome,
  type Results,
} from "../../web/src/comun/outcomes.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

const guide =
  "POR QUÉ: la persona solo anota los números que ve en la red y los compara con sus otros videos. CÓMO: revisá comun/outcomes.ts, storage/outcomes.ts y routes/outcomes.ts.";
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});
const sample = { views: 1200, likes: 0, averageSeconds: 7.5 };
const save = (vid: string, revision: number, values: unknown) =>
  server.json("PUT", "/api/outcomes/" + vid, { json: { revision, values } });

it("stores only the numbers, keeps zeros and rejects a stale write", async () => {
  const vid = await addVideo(server);
  const path = "/api/outcomes/" + vid;
  expect((await server.json("GET", path))[1]).toMatchObject({ history: [] });
  expect((await save(vid, 0, sample))[0], `ERROR: pidió más que los números. ${guide}`).toBe(200);
  expect((await save(vid, 0, { ...sample, likes: 3 }))[0]).toBe(409);
  expect((await save(vid, 1, { ...sample, likes: 9 }))[0]).toBe(200);
  expect((await server.json("GET", path))[1]).toMatchObject({
    history: [
      { revision: 2, values: { ...sample, likes: 9 } },
      { revision: 1, values: sample },
    ],
  });
});

it("keeps the campaign, the ads and the curve when the person has them, each one on its own", async () => {
  for (const values of [
    { views: 1, campaign: "Invierno" },
    { views: 1, from: "2026-12-01" },
    { ctr: 1.8, conversion: 2.2, costPerCustomer: 14.5, currency: "ARS" },
    { retentionBySecond: [94, null, 42], audience: "Nuevos", from: "2026-12-01", to: "2026-12-07" },
  ]) {
    const vid = await addVideo(server);
    const [status, saved] = await save(vid, 0, values);
    expect([status, saved.values], `ERROR: no guardó ${JSON.stringify(values)}. ${guide}`).toEqual([200, values]);
  }
});

it("compares with every other measured video, the last one measured first, and never with one in the trash", async () => {
  const [first, second, third] = [await addVideo(server), await addVideo(server), await addVideo(server)];
  for (const [vid, views] of [
    [first, 1],
    [second, 2],
    [third, 3],
  ] as const)
    expect((await save(vid, 0, { views }))[0]).toBe(200);
  const peers = async () =>
    (await server.json<Results>("GET", "/api/outcomes/" + first))[1].comparable.map((item) => item.vid);
  expect((await peers()).slice(0, 2), `ERROR: faltan videos para comparar. ${guide}`).toEqual([third, second]);
  expect((await server.json("DELETE", "/api/videos/" + third))[0]).toBe(200);
  expect(await peers(), `ERROR: comparó con un video de la papelera. ${guide}`).not.toContain(third);
});

it("validates metrics, existence and concurrent first writes", async () => {
  const vid = await addVideo(server);
  expect((await save("abcdef0123", 0, sample))[0]).toBe(404);
  for (const values of [
    {},
    { completion: 110 },
    { shares: -1 },
    { views: 0.5 },
    { completion: "0" },
    { views: 1, color: "A" },
    { campaign: "A" },
    { views: 1, campaign: " " },
    { views: 1, to: "2026-02-30" },
    { views: 1, from: "2026-12-01", to: "2026-11-01" },
    { ctr: 110 },
    { costPerCustomer: 5 },
    { retentionBySecond: [null, 101] },
    { views: 1, platform: "myspace" },
    { views: 1, source: "memoria" },
    { views: 1, publishedAt: "ayer" },
    { views: 1, publishedAt: "2026-12-10", capturedAt: "2026-12-09" },
    { views: 1, to: "2026-12-10", capturedAt: "2026-12-09" },
    { views: 1, bases: { ctr: "views" } },
    { ctr: 1, bases: { ctr: "ganas" } },
    { views: 1, bases: { views: "reach" } },
    { views: 1, unavailable: { views: "noAccess" } },
    { unavailable: { views: "porque sí" } },
    { unavailable: { color: "noAccess" } },
    { unavailable: {} },
    { unavailable: null },
    { bases: null, views: 1 },
    // nothing is a part of zero
    { views: 0, completion: 40 },
    { reach: 0, ctr: 2, bases: { ctr: "reach" } },
  ])
    expect((await save(vid, 0, values))[0], `ERROR: aceptó ${JSON.stringify(values)}. ${guide}`).toBe(400);
  const responses = await Promise.all([save(vid, 0, sample), save(vid, 0, { ...sample, shares: 5 })]);
  expect(responses.map(([status]) => status).sort()).toEqual([200, 409]);
});

it("shows at most twenty videos to compare and says there are more", async () => {
  const vid = await addVideo(server);
  expect((await save(vid, 0, sample))[0]).toBe(200);
  for (let index = 0; index < 21; index++) expect((await save(await addVideo(server), 0, sample))[0]).toBe(200);
  const [status, response] = await server.json("GET", "/api/outcomes/" + vid);
  expect(status).toBe(200);
  expect(response.comparable).toHaveLength(20);
  expect(response.truncated).toBe(true);
});

it("says which context field is too long, how long it is and how much goes", async () => {
  const [status, answer] = await save(await addVideo(server), 0, { views: 1, campaign: "c".repeat(101) });
  expect([status, answer["error"]], `ERROR: el rechazo no dice cuánto sobra. ${guide}`).toEqual([
    400,
    "Campaña tiene 101 caracteres y se admiten hasta 100: acortá el texto",
  ]);
});

const publication = {
  platform: "instagram",
  account: "cuenta de ejemplo",
  publication: "https://example.com/reel/1",
  publishedAt: "2026-12-01",
  source: "typed",
};
const historyOf = async (vid: string) =>
  (await server.json<Results>("GET", "/api/outcomes/" + vid))[1].history.map(({ revision, values }) => ({
    revision,
    values,
  }));

it("keeps every window with its own meaning, and reading one again does not repeat it", async () => {
  const vid = await addVideo(server);
  const days = { ...publication, capturedAt: "2026-12-04", views: 900, ctr: 2, bases: { ctr: "impressions" } };
  const week = { ...publication, capturedAt: "2026-12-08", views: 1500, unavailable: { reach: "noAccess" } };
  const firstWeek = { ...week, from: "2026-12-01", to: "2026-12-07", views: 1400 };
  for (const [index, values] of [days, week, firstWeek].entries())
    expect((await save(vid, index, values))[0]).toBe(200);
  const saved = [
    { revision: 3, values: firstWeek },
    { revision: 2, values: week },
    { revision: 1, values: days },
  ];
  expect(await historyOf(vid), `ERROR: una ventana pisó a otra. ${guide}`).toEqual(saved);

  // the same reading again, from the last revision or as a retry of a save whose answer was lost
  const { ctr, bases, ...others } = days;
  const reordered = { bases, ...others, ctr };
  for (const revision of [0, 3]) {
    const [status, answer] = await save(vid, revision, reordered);
    expect([status, answer["revision"]], `ERROR: repetir una lectura no la reconoce. ${guide}`).toEqual([200, 1]);
  }
  expect(await historyOf(vid), `ERROR: repetir una lectura la duplicó. ${guide}`).toEqual(saved);

  // a correction and going back to the first number are saves of their own
  expect((await save(vid, 3, { ...days, views: 950 }))[0]).toBe(200);
  expect((await save(vid, 4, days))[1]["revision"], `ERROR: no se puede volver a un número. ${guide}`).toBe(5);
});

it("a measurement corrected with the day of another one is kept, once", async () => {
  const vid = await addVideo(server);
  const [early, late] = ["2026-12-04", "2026-12-08"].map((capturedAt) => ({ ...publication, capturedAt, views: 900 }));
  expect((await save(vid, 0, early))[0]).toBe(200);
  expect((await save(vid, 1, late))[0]).toBe(200);
  const correct = (revision: number) =>
    server.json("PUT", "/api/outcomes/" + vid, { json: { revision, values: early, corrects: 2 } });
  expect((await correct(2))[1], `ERROR: la corrección se perdió sin avisar. ${guide}`).toMatchObject({
    revision: 3,
    corrects: 2,
  });
  // the same save again, because its answer was lost
  expect((await correct(2))[1]["revision"], `ERROR: la corrección quedó dos veces. ${guide}`).toBe(3);
  expect((await historyOf(vid)).length).toBe(3);
});

it("tells zero, no permission, not applicable, too little data and nothing apart", async () => {
  const vid = await addVideo(server);
  const values = {
    ...publication,
    capturedAt: "2026-12-04",
    comments: 0,
    unavailable: { reach: "noAccess", ctr: "notApplicable", initialRetention: "smallSample" },
  };
  expect((await save(vid, 0, values))[0]).toBe(200);
  const read = (await historyOf(vid))[0]!.values;
  expect(read, `ERROR: se confundió por qué falta un número. ${guide}`).toEqual(values);
  expect(read.saves).toBeUndefined();
  // a network that gives nothing is an observation too
  expect((await save(vid, 1, { unavailable: { views: "noAccess" } }))[0]).toBe(200);
});

it("does not take as repeated a reading without its day, unless it is the same save sent again", async () => {
  const vid = await addVideo(server);
  expect((await save(vid, 0, sample))[1]["revision"]).toBe(1);
  expect((await save(vid, 0, sample))[1]["revision"], `ERROR: un reintento duplicó la medición. ${guide}`).toBe(1);
  expect((await save(vid, 1, sample))[1]["revision"], `ERROR: se perdió una medición nueva. ${guide}`).toBe(2);
});

it("the same numbers read in another capture confirm the measurement instead of repeating it", async () => {
  const vid = await addVideo(server);
  const values = { ...publication, source: "capture", capturedAt: "2026-12-04", views: 900 };
  const confirm = (revision: number, job: string) =>
    server.json("PUT", "/api/outcomes/" + vid, { json: { revision, values, job } });
  expect((await confirm(0, "a".repeat(16)))[0]).toBe(200);
  expect((await confirm(1, "b".repeat(16)))[1]).toMatchObject({ revision: 1, job: "b".repeat(16) });
  expect((await historyOf(vid)).length, `ERROR: la misma captura quedó dos veces. ${guide}`).toBe(1);
});

it("a reading of the same days completes what was known, and one of other days starts over", () => {
  const known: Outcome = {
    platform: "instagram",
    capturedAt: "2026-12-04",
    views: 900,
    ctr: 2,
    bases: { ctr: "impressions" },
    unavailable: { reach: "noAccess" },
  };
  expect(
    withReading(known, { capturedAt: "2026-12-04", reach: 700, unavailable: { ctr: "smallSample" } }),
    `ERROR: quedó un número junto al motivo por el que falta. ${guide}`,
  ).toEqual({
    platform: "instagram",
    capturedAt: "2026-12-04",
    views: 900,
    reach: 700,
    unavailable: { ctr: "smallSample" },
  });
  expect(withReading(known, { capturedAt: "2026-12-08", reach: 800 })).toEqual({
    platform: "instagram",
    capturedAt: "2026-12-08",
    reach: 800,
  });
});

it("a reading of another publication does not take what was known of the last one", () => {
  const known: Outcome = { ...publication, source: "typed", campaign: "Invierno" } as Outcome;
  const lost = `ERROR: una medición quedó con datos de otra publicación. ${guide}`;
  expect(withReading(known, { platform: "tiktok", views: 50 }), `${lost}`).toEqual({ platform: "tiktok", views: 50 });
  expect(withReading(known, { account: "otra cuenta", views: 50 }), `${lost}`).toEqual({
    platform: "instagram",
    account: "otra cuenta",
    views: 50,
  });
  expect(publicationOf(known, { publication: "https://example.com/reel/2" }), `${lost}`).toEqual({
    platform: "instagram",
    account: "cuenta de ejemplo",
  });
  // the same one, written as each device shares it
  const shared = { account: "@Cuenta de ejemplo", publication: "https://www.example.com/reel/1/?igsh=abc" };
  expect(publicationOf(known, shared), `${lost}`).toMatchObject({ publishedAt: "2026-12-01", campaign: "Invierno" });
  expect(sameWindow(known, { ...known, ...shared })).toBe(true);
  for (const other of [
    { platform: "tiktok" as const },
    { account: "otra cuenta" },
    { publication: "https://example.com/watch?v=2" },
    { distribution: "paid" as const },
  ])
    expect(sameWindow(known, { ...known, ...other }), `${lost}`).toBe(false);
});

it("a correction may change the day, and the measurement it corrects is not another one", async () => {
  const vid = await addVideo(server);
  const put = (json: object) => server.json("PUT", "/api/outcomes/" + vid, { json });
  const values = { ...publication, capturedAt: "2026-12-08", views: 900 };
  expect((await put({ revision: 0, values }))[0]).toBe(200);
  for (const corrects of [7, "1", 1.5, null])
    expect((await put({ revision: 1, values: { ...values, views: 901 }, corrects }))[0], `${corrects}`).toBe(400);
  const moved = { ...values, capturedAt: "2026-12-04" };
  expect((await put({ revision: 1, values: moved, corrects: 1 }))[0]).toBe(200);
  const { history } = (await server.json<Results>("GET", "/api/outcomes/" + vid))[1];
  expect(history.map(({ corrects }) => corrects)).toEqual([1, undefined]);
  expect(replaces(history[0]!, history[1]!), `ERROR: cambiar el día inventó otra medición. ${guide}`).toBe(true);
  expect(replaces(history[1]!, history[0]!)).toBe(false);
});

it("finds the measurement read in the same files, and only in all of them", () => {
  const entry = { revision: 1, savedAt: "2026-12-04T11:00:00.000Z", values: { views: 1 }, captures: ["a", "b"] };
  expect(readBefore([entry], ["b"])).toBe(entry);
  for (const captures of [["a", "c"], [], undefined]) expect(readBefore([entry], captures)).toBeUndefined();
  expect(readBefore([{ revision: 1, savedAt: entry.savedAt, values: entry.values }], ["a"])).toBeUndefined();
});

it("accepts inquiries and sales with what proves where they came from, never more than there were", async () => {
  const lost =
    "POR QUÉ: una consulta sin prueba no se atribuye al video. CÓMO: revisá problemOfOrigins en comun/outcomes.ts.";
  const vid = await addVideo(server);
  const url = "/api/outcomes/" + vid;
  const origin = { kind: "code", reference: "PLANILLA", count: 2 };
  const send = (values: object) => server.json<{ error?: string }>("PUT", url, { json: { revision: 0, values } });
  for (const [origins, problem] of [
    [{ inquiries: { ...origin, count: 4 } }, "van de 1 a 3"],
    [{ inquiries: { ...origin, count: 0 } }, "van de 1 a 3"],
    [{ inquiries: { ...origin, count: 1.5 } }, "van de 1 a 3"],
    [{ inquiries: { ...origin, reference: " " } }, "falta la referencia"],
    [{ inquiries: { ...origin, reference: "x".repeat(201) } }, "200"],
    [{ inquiries: { ...origin, kind: "after" } }, "elegí cómo sabés"],
    [{ inquiries: { ...origin, person: "x" } }, "Revisá de dónde"],
    [{ conversions: origin }, "anotá cuántas hubo"],
    [{ views: origin }, "Revisá de dónde"],
    [[], "Revisá de dónde"],
    [null, "Revisá de dónde"],
  ] as const) {
    const [status, answer] = await send({ views: 9, inquiries: 3, origins });
    expect(status, `${lost}`).toBe(400);
    expect(answer.error, `${lost}`).toContain(problem);
  }
  expect((await send({ views: 9, inquiries: 3, origins: { inquiries: origin } }))[0]).toBe(200);
  const [, results] = await server.json<Results>("GET", url);
  expect(results.history[0]!.values.origins, `${lost}`).toEqual({ inquiries: origin });
});

it("keeps the origin of the inquiries when a new reading of those days does not lower them", () => {
  const known: Outcome = { inquiries: 3, origins: { inquiries: { kind: "mention", reference: "Lo dijo", count: 2 } } };
  expect(withReading(known, { views: 5 }).origins).toEqual(known.origins);
  expect(withReading(known, { inquiries: 4 }).origins).toEqual(known.origins);
  expect(withReading(known, { inquiries: 1 }).origins).toBeUndefined();
  expect(withReading(known, { unavailable: { inquiries: "noAccess" } }).origins).toBeUndefined();
  expect(
    withReading({ ...known, capturedAt: "2026-12-01" }, { capturedAt: "2026-12-02", views: 5 }).origins,
  ).toBeUndefined();
});

it("puts every number in one group", () => {
  expect(Object.values(metricGroups).flat()).toHaveLength(metricNames.length);
  expect(new Set(Object.values(metricGroups).flat())).toEqual(new Set(metricNames));
});

it("guarda la hora de la cuenta y los comentarios clasificados sin inventar el resto", async () => {
  const vid = await addVideo(server);
  const values = {
    publishedTime: "00:00",
    replays: 0,
    firstFrame: "La tabla de costos",
    comments: 9,
    commentBreakdown: { spontaneous: 0, prompted: 5 },
  };
  expect((await save(vid, 0, values))[0], `ERROR: se perdió el cero declarado. ${guide}`).toBe(200);
  const [, results] = await server.json<Results>("GET", "/api/outcomes/" + vid);
  expect(results.history[0]!.values, `ERROR: la lectura completó datos desconocidos. ${guide}`).toStrictEqual(values);
});

it.each([
  { replays: -1 },
  { replays: 1.5 },
  { publishedTime: "24:00" },
  { publishedTime: "08:60" },
  { publishedTime: "9:32" },
  { firstFrame: " " },
  { commentBreakdown: { prompted: 1 } },
  { comments: 1, commentBreakdown: { spontaneous: 1, prompted: 1 } },
  { comments: 4, commentBreakdown: { spontaneous: -1 } },
  { comments: 4, commentBreakdown: { prompted: 0.4 } },
  { comments: 4, commentBreakdown: { other: 1 } },
  { comments: 4, commentBreakdown: [] },
])("rechaza datos de publicación o comentarios inválidos %j", async (fields) => {
  const vid = await addVideo(server);
  expect((await save(vid, 0, { views: 1, ...fields }))[0], `ERROR: se aceptó una medición inválida. ${guide}`).toBe(
    400,
  );
});

it("no usa la primera imagen ni el desglose de comentarios de otra publicación", () => {
  const previous: Outcome = {
    publishedAt: "2026-12-01",
    publishedTime: "19:30",
    firstFrame: "Tabla",
    comments: 8,
    commentBreakdown: { prompted: 4 },
  };
  expect(publicationOf(previous)).toStrictEqual({
    publishedAt: "2026-12-01",
    publishedTime: "19:30",
    firstFrame: "Tabla",
  });
  expect(withReading(previous, { publishedAt: "2026-12-02", comments: 3 })).toStrictEqual({
    publishedAt: "2026-12-02",
    comments: 3,
  });
  expect(withReading(previous, { publishedTime: "10:00", comments: 8 })).toStrictEqual({
    publishedAt: "2026-12-01",
    publishedTime: "10:00",
    comments: 8,
  });
  expect(withReading(previous, { comments: 5 }).commentBreakdown).toBeUndefined();
  expect(withReading(previous, { views: 100 }).commentBreakdown).toStrictEqual({ prompted: 4 });
});
