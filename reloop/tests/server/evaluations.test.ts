// @vitest-environment node
/** What a measured video teaches, over the real server: what is not known stays unknown and nothing else is touched. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changesBetween,
  evaluationOf,
  experimentProblem,
  type Evaluations,
  type Evidence,
  type Finding,
  type SavedExperiment,
  type Topic,
} from "../../web/src/comun/evaluations.ts";
import type { Forecast } from "../../web/src/comun/forecasts.ts";
import type { Outcome } from "../../web/src/comun/outcomes.ts";
import type { Reference, ReferenceMetric } from "../../web/src/comun/references.ts";
import type { ScriptVerdicts } from "../../web/src/comun/script-verdicts.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { addVideo, replaceFile, startTestServer, type TestServer } from "./server-harness.ts";

const guide =
  "POR QUÉ: un solo video no prueba una regla ni lo que nadie midió. CÓMO: revisá web/src/comun/evaluations.ts.";
const reference: Reference = {
  missing: [],
  intent: "vender",
  format: "",
  days: 7,
  videos: [],
  metrics: [],
  unmatched: [],
  leftOut: [],
  differences: { seconds: null, field: {}, untold: 0 },
  unattributed: [],
  sales: null,
};
const against = (metric: ReferenceMetric["metric"], value: number): ReferenceMetric => ({
  metric,
  value,
  median: 60,
  lowest: 40,
  highest: 80,
  videos: 5,
});
const prediction = (decision: string) =>
  ({ id: "f1", retrospective: false, reading: { decision, score: 9, at: "" } }) as unknown as Forecast;
const evidence = (values: Outcome, extra: Partial<Evidence> = {}): Evidence => ({
  firstSavedAt: "2026-12-10T12:00:00.000Z",
  measurement: { revision: 2, savedAt: "2026-12-10T12:00:00.000Z", values },
  reference,
  prediction: null,
  moments: { forecast: null, moments: [], transcript: "done", replaced: false, cutSince: null, seconds: 10 },
  otherCuts: [],
  ...extra,
});
const finding = (given: Evidence, topic: Topic): Finding =>
  evaluationOf(given).findings.find((one) => one.topic === topic)!;

describe("the start", () => {
  it("is not proven by the average time, by a later second or by numbers of another file", () => {
    const unknown: [Outcome, RegExp, Partial<Evidence>?][] = [
      [{ averageSeconds: 2.1 }, /Solo está el tiempo medio: 2,1 s/],
      [{ retentionBySecond: [null, null, null, null, 50] }, /al segundo 5 \(50 %\), no al 3/],
      [{ views: 9 }, /No hay datos de retención/],
      [{ initialRetention: 10 }, /El archivo cambió/, { moments: { ...evidence({}).moments, replaced: true } }],
      [
        { initialRetention: 10 },
        /El archivo cambió/,
        { moments: { ...evidence({}).moments, cutSince: "2026-12-11T12:00:00.000Z" } },
      ],
      [
        // saved after the file changed, read in the network before
        { initialRetention: 10, capturedAt: "2026-12-04" },
        /El archivo cambió/,
        { moments: { ...evidence({}).moments, cutSince: "2026-12-09T12:00:00.000Z" } },
      ],
    ];
    for (const [values, observation, extra] of unknown) {
      const opening = finding(evidence(values, { ...extra, prediction: prediction("candidate") }), "opening");
      expect(opening.result, `ERROR: se dio por probada una caída al inicio. ${guide}`).toBe("unknown");
      expect(opening.observation).toMatch(observation);
      expect(opening.conclusion).toContain("La caída al inicio sigue sin comprobarse.");
      expect(opening.before, `ERROR: se juzgó una previsión sin dato. ${guide}`).toBeNull();
    }
  });

  it("dropped early in a well rated script, against the comparable ones", () => {
    const opening = finding(
      evidence(
        { initialRetention: 35 },
        {
          reference: { ...reference, metrics: [against("initialRetention", 35)] },
          prediction: prediction("priority"),
        },
      ),
      "opening",
    );
    expect(opening, `ERROR: no se ve la caída temprana. ${guide}`).toMatchObject({
      result: "unfavorable",
      before: "wrong",
      observation: "Al segundo 3 quedaba 35 %. La mediana de 5 videos comparables es 60 %, entre 40 % y 80 %.",
    });
    expect(opening.explanations.length).toBeGreaterThan(1);
    expect(experimentProblem(opening.experiment)).toBeNull();
  });

  it("reports the measured opening without extrapolating the rest of the curve", () => {
    const early = finding(evidence({ retentionBySecond: [80, 60, 50, 45, 40] }), "opening");
    expect([early.result, early.observation]).toEqual(["unknown", "Al segundo 3 quedaba 50 %."]);
    for (const curve of [
      [95, 92, 90, 60, 20],
      [100, 100, 100, 100],
      [60, 50, 40],
    ])
      expect(finding(evidence({ retentionBySecond: curve }), "opening").result, `${curve}: ${guide}`).toBe("unknown");
    // zero is a measurement
    expect(finding(evidence({ retentionBySecond: [10, 5, 0, 0] }), "opening").observation).toContain("quedaba 0 %");
  });

  it("checks the risk that was written before, over the opinion of the reading", () => {
    const risky = {
      ...evidence({}).moments,
      moments: [
        {
          place: "G",
          text: "Mirá.",
          planned: null,
          heard: { start: 0, end: 2, whole: true, rough: false },
          risks: [{ by: "forecast" as const, reason: "Lenta." }],
        },
      ],
    };
    const given = (value: number) =>
      evidence(
        { initialRetention: value },
        {
          moments: risky,
          prediction: prediction("candidate"),
          reference: { ...reference, metrics: [against("initialRetention", value)] },
        },
      );
    expect(finding(given(35), "opening").before).toBe("right");
    expect(finding(given(85), "opening").before).toBe("wrong");
    expect(finding(given(60), "opening")).toMatchObject({ result: "even", before: null });
  });
});

const phrase = (text: string, start: number, end: number, by?: "forecast") => ({
  place: "B1",
  text,
  planned: null,
  heard: { start, end, whole: true, rough: false },
  risks: by ? [{ by, reason: "Se repite." }] : [],
});
const reachingTheEnd = (value: number) =>
  finding(
    evidence({ completion: value }, { reference: { ...reference, metrics: [against("completion", value)] } }),
    "development",
  );
const withPhrases = (...moments: ReturnType<typeof phrase>[]): Partial<Evidence> => ({
  moments: { ...evidence({}).moments, moments },
});

describe("what comes after the start", () => {
  const falling = [95, 94, 92, 90, 60, 55];

  it("says between which measured seconds most people left, and in which phrase only when there is one", () => {
    const one = finding(
      evidence(
        { retentionBySecond: falling },
        withPhrases(phrase("Otra vez lo mismo.", 4, 5), phrase("Y ya está.", 5, 6)),
      ),
      "development",
    );
    expect(one, `ERROR: no se ve la caída del desarrollo. ${guide}`).toMatchObject({
      result: "unknown",
      observation:
        "La mayor caída medida después del inicio es de 30 puntos, del segundo 4 al 5. Ahí se dice «Otra vez lo mismo».",
      conclusion: expect.stringContaining("videos comparables"),
    });
    expect(one.experiment.signal).toContain("del segundo 4 al 5");
    // the steepest second is at the start, and that is not the development
    const both = finding(evidence({ retentionBySecond: [100, 70, 65, 55, 45, 25] }), "development");
    expect(both.observation, `ERROR: se mezcló el inicio con el desarrollo. ${guide}`).toBe(
      "La mayor caída medida después del inicio es de 20 puntos, del segundo 5 al 6.",
    );
    const wide = finding(
      evidence(
        { retentionBySecond: [95, null, 90, null, null, null, null, 40] },
        withPhrases(phrase("Uno.", 3, 5), phrase("Dos.", 5, 8)),
      ),
      "development",
    );
    expect(wide.observation, `ERROR: se inventó el segundo de la caída. ${guide}`).toBe(
      "La mayor caída medida después del inicio es de 50 puntos, del segundo 3 al 8. Ahí se dicen 2 frases y no se sabe en cuál se fueron.",
    );
  });

  it("deja sin calificar una previsión si la caída abarca otra frase o parte sin identificar", () => {
    const measured = (...moments: ReturnType<typeof phrase>[]) =>
      finding(
        evidence(
          { retentionBySecond: [95, null, 90, null, null, null, null, 40], completion: 35 },
          {
            ...withPhrases(...moments),
            prediction: prediction("candidate"),
            reference: { ...reference, metrics: [against("completion", 35)] },
          },
        ),
        "development",
      );
    const first = phrase("Uno.", 3, 5, "forecast");
    const split = measured(first, phrase("Dos.", 5, 8));
    expect(split.observation).toContain("no se sabe en cuál");
    expect(split.before, `ERROR: se atribuyó la caída a otra frase. ${guide}`).toBeNull();
    expect(measured(first).before, `ERROR: se atribuyó la caída a otra frase. ${guide}`).toBeNull();
    expect(
      measured(phrase("Una sola frase.", 3, 8, "forecast")).before,
      `ERROR: se atribuyó la caída a otra frase. ${guide}`,
    ).toBe("right");
  });

  it("is not known with the average time, with the curve of another file or when most left at the start", () => {
    const average = finding(evidence({ averageSeconds: 4 }), "development");
    expect([average.result, average.observation, average.conclusion]).toEqual([
      "unknown",
      "Solo está el tiempo medio: 4 s.",
      "No se sabe en qué parte se fue la gente.",
    ]);
    const other = { moments: { ...evidence({}).moments, cutSince: "2026-12-11T12:00:00.000Z" } };
    expect(finding(evidence({ retentionBySecond: falling }, other), "development")).toMatchObject({
      result: "unknown",
      observation: expect.stringContaining("El archivo cambió"),
    });
    const earlier = { moments: { ...evidence({}).moments, cutSince: "2026-12-09T12:00:00.000Z" } };
    expect(
      finding(evidence({ retentionBySecond: falling, capturedAt: "2026-12-04" }, earlier), "development").result,
      `ERROR: se juzgó con números de otro archivo. ${guide}`,
    ).toBe("unknown");
    expect(finding(evidence({ retentionBySecond: [80, 60, 50, 45, 40] }), "development").result).toBe("unknown");
  });

  it("compares how many reached the end", () => {
    expect(reachingTheEnd(35)).toMatchObject({
      result: "unfavorable",
      observation: "35 % llegó al final. La mediana de 5 videos comparables es 60 %, entre 40 % y 80 %.",
    });
    expect(reachingTheEnd(85).result).toBe("favorable");
    expect(reachingTheEnd(60).result).toBe("even");
  });

  it("a feared phrase was right only where people left", () => {
    const before = (...moments: ReturnType<typeof phrase>[]) =>
      finding(
        evidence(
          { retentionBySecond: falling, completion: 35 },
          {
            ...withPhrases(...moments),
            prediction: prediction("candidate"),
            reference: { ...reference, metrics: [against("completion", 35)] },
          },
        ),
        "development",
      ).before;
    expect(before(phrase("Otra vez.", 4, 5, "forecast"))).toBe("right");
    expect(before(phrase("Otra vez.", 4, 5), phrase("Y ya.", 5.2, 6, "forecast")), `ERROR: ${guide}`).toBeNull();
    // nobody feared this part: what is left is the opinion of the reading
    expect(before(phrase("Hola.", 0, 2, "forecast"))).toBe("wrong");
  });
});

it("a script nobody trusted did better than its reference, and being over the median is not standing out", () => {
  const reach = (value: number, decision = "rewrite") =>
    finding(
      evidence(
        { views: value },
        { reference: { ...reference, metrics: [against("views", value)] }, prediction: prediction(decision) },
      ),
      "reach",
    );
  expect(reach(200), `ERROR: no se ve la sorpresa favorable. ${guide}`).toMatchObject({
    result: "favorable",
    before: "wrong",
    conclusion: "Superó tu referencia.",
  });
  expect(reach(70).conclusion).toContain("Está dentro de lo habitual.");
  expect(reach(50)).toMatchObject({ result: "even", before: null });
  expect(reach(35)).toMatchObject({ result: "unfavorable", before: "right" });
  expect(reach(200, "pending").before).toBeNull();
  const alone = finding(evidence({ views: 200 }, { prediction: prediction("candidate") }), "reach");
  expect(alone, `ERROR: se comparó sin referencia. ${guide}`).toMatchObject({ result: "unknown", before: null });
});

it("interest is not a sale, and a sale without an origin is not one of this video", () => {
  const sales = (state: Reference["sales"], values: Outcome) =>
    finding(evidence(values, { reference: { ...reference, sales: state } }), "sales");
  expect(sales("none", { views: 900, saves: 40, inquiries: 0 })).toMatchObject({
    result: "unfavorable",
    observation: "Tuvo 900 reproducciones, 40 guardados. Consultas: 0.",
    conclusion: "No trajo consultas. Falta anotar las conversiones.",
  });
  expect(sales("none", { conversions: 0 }).conclusion).toBe("No trajo conversiones. Falta anotar las consultas.");
  expect(sales("none", { inquiries: 0, conversions: 0 }).conclusion).toBe("No trajo consultas ni conversiones.");
  expect(
    sales("unattributed", { views: 900, inquiries: 3 }),
    `ERROR: se atribuyó por la fecha. ${guide}`,
  ).toMatchObject({
    result: "unknown",
    conclusion: expect.stringContaining("no lo prueba"),
  });
  expect(sales("met", { views: 9, inquiries: 1 }).result).toBe("favorable");
  expect(sales("unmeasured", {}).observation).toBe("No hay consultas ni conversiones anotadas.");
  expect(finding(evidence({ views: 1 }), "sales")).toBeUndefined();
});

it("names everything that changed between two cuts, also what nobody told", () => {
  const forecast = { opening: 1, hook: "Uno", lines: ["a"], closing: "c" };
  const values: Outcome = {
    platform: "instagram",
    account: "x",
    distribution: "organic",
    publishedAt: "2026-12-01",
    publishedTime: "08:30",
    audience: "Docentes",
    campaign: "Marzo",
    firstFrame: "Dos planillas",
  };
  const cut = { values, seconds: 20, forecast };
  expect(changesBetween(cut, { ...cut, values: { ...values, account: "@X" } })).toEqual({ changed: [], missing: [] });
  expect(
    changesBetween(cut, {
      values: {
        ...values,
        distribution: "paid",
        publishedAt: "2026-12-02",
        publishedTime: "10:00",
        audience: "Estudiantes",
        campaign: "Abril",
        firstFrame: "Un recibo",
      },
      seconds: 30,
      forecast: { ...forecast, hook: "Dos" },
    }),
    `ERROR: se escondió un cambio que impide aislar el efecto. ${guide}`,
  ).toEqual({
    changed: [
      "la apertura",
      "la duración",
      "la distribución (Orgánica → Con publicidad)",
      "el día de publicación (2026-12-01 → 2026-12-02)",
      "la hora de publicación (08:30 → 10:00)",
      "la primera imagen (Dos planillas → Un recibo)",
      "la audiencia (Docentes → Estudiantes)",
      "la campaña (Marzo → Abril)",
    ],
    missing: [],
  });
  // nobody told it for any of the two: it cannot be said to be the same
  const untold = { values: {}, forecast };
  expect(changesBetween(untold, untold)).toEqual({
    changed: [],
    missing: [
      "la duración",
      "la red",
      "la cuenta",
      "la distribución",
      "el día de publicación",
      "la hora de publicación",
      "la primera imagen",
      "la audiencia",
      "la campaña",
    ],
  });
});

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});
const pathOf = (vid: string) => "/api/evaluations/" + vid;
const read = async (vid: string) => (await server.json<Evaluations>("GET", pathOf(vid)))[1];
const measure = async (vid: string, revision: number, values: Outcome) =>
  expect((await server.json("PUT", "/api/outcomes/" + vid, { json: { revision, values } }))[0]).toBe(200);
const choose = (vid: string, sent: object) =>
  server.json<SavedExperiment & { error?: string }>("POST", pathOf(vid), { json: sent });
/** Every object of the bucket and what it has, to see what a save touches. */
async function stored(): Promise<Record<string, string>> {
  const { objects } = await server.bucket.list();
  const entries = await Promise.all(
    objects.map(async ({ key }) => [key, (await server.bucket.get(key))!.etag] as const),
  );
  return Object.fromEntries(entries);
}

it("keeps the test with what was known that day, once, and touches nothing else", async () => {
  const vid = await addVideo(server);
  expect(await read(vid)).toEqual({ evaluation: null, experiments: [] });
  const test = { variable: "La apertura.", control: "El resto.", signal: "Retención a los 3 s." };
  const [without] = await choose(vid, { ...test, topic: "opening", revision: 0 });
  expect(without).toBe(400);
  await measure(vid, 0, { averageSeconds: 4, capturedAt: "2026-12-04", source: "typed" });
  const { evaluation } = await read(vid);
  expect(evaluation).toMatchObject({ revision: 1, source: { capturedAt: "2026-12-04", source: "typed" } });

  const before = await stored();
  const [status, saved] = await choose(vid, { ...test, variable: " La apertura. ", topic: "opening", revision: 1 });
  expect(status).toBe(200);
  const opening = evaluation!.findings.find(({ topic }) => topic === "opening")!;
  const { observation, conclusion, explanations } = opening;
  expect(saved, `ERROR: la prueba perdió de dónde salió. ${guide}`).toMatchObject({
    ...test,
    revision: 1,
    result: "unknown",
    observation,
    conclusion,
    explanations,
    forecast: null,
  });
  const after = await stored();
  expect(
    Object.keys(after).filter((key) => after[key] !== before[key]),
    `ERROR: evaluar un video cambió otra cosa. ${guide}`,
  ).toEqual([`evaluations/${vid}.json`]);
  // the answer was lost and it is sent again
  expect((await choose(vid, { ...test, topic: "opening", revision: 1 }))[1].id).toBe(saved.id);
  expect((await read(vid)).experiments, `ERROR: la prueba quedó repetida. ${guide}`).toHaveLength(1);

  await measure(vid, 1, { averageSeconds: 9, capturedAt: "2026-12-08" });
  const [late, answer] = await choose(vid, { ...test, topic: "reach", revision: 1 });
  expect([late, answer.error], `ERROR: se guardó sobre números viejos. ${guide}`).toEqual([
    409,
    expect.stringContaining("Los números cambiaron"),
  ]);
  expect((await choose(vid, { ...test, topic: "reach", revision: 2 }))[0]).toBe(200);
  expect((await read(vid)).experiments.map((one) => [one.topic, one.revision, one.observation])).toEqual([
    ["reach", 2, "Faltan las reproducciones."],
    ["opening", 1, "Solo está el tiempo medio: 4 s."],
  ]);
});

it("two people choosing a test at once lose none that was said to be kept", async () => {
  const vid = await addVideo(server);
  await measure(vid, 0, { views: 9 });
  const answers = await Promise.all(
    ["a", "b", "c", "d"].map((variable) =>
      choose(vid, { variable, control: "x", signal: "y", topic: "reach", revision: 1 }),
    ),
  );
  expect(answers.every(([status]) => status === 200 || status === 409)).toBe(true);
  const kept = answers.flatMap(([status, { variable }]) => (status === 200 ? [variable] : []));
  const stays = (await read(vid)).experiments.map(({ variable }) => variable);
  expect(new Set(stays), `ERROR: se perdió una prueba que dijo guardada. ${guide}`).toEqual(new Set(kept));
});

it("goes away with its video", async () => {
  const vid = await addVideo(server);
  await measure(vid, 0, { views: 9 });
  await choose(vid, { variable: "a", control: "b", signal: "c", topic: "reach", revision: 1 });
  for (const action of ["delete", "purge"])
    await server.json("POST", "/api/videos/bulk", { json: { vids: [vid], action } });
  expect(await server.bucket.get(`evaluations/${vid}.json`), `ERROR: quedó la prueba de un video borrado.`).toBeNull();
});

const said = async (vid: string) =>
  (await read(vid)).evaluation!.findings.find(({ topic }) => topic === "sales")!.before;
it("only a forecast of this file, written before its numbers, was right or wrong", async () => {
  const id = "20261229-170000";
  const path = "/api/preproduction/scripts/" + id;
  const [, script] = await server.json<Script>("PUT", path, {
    json: { titulo: "Venta", ganchos: [{ dice: "Uno." }], partes: [{ texto: "Mirá." }], intencion: "vender" },
  });
  const [, { editado, versions }] = await server.json<ScriptVerdicts>("GET", path + "/verdicts");
  const [version] = versions;
  const verdict = {
    observations: [],
    impressions: { 1: { understood: "Algo.", expects: "Verlo.", leave: "Si tarda." } },
    blind: true,
    missing: [],
    editado_base: editado,
    fingerprint: "huella-1",
    decision: "rewrite",
    score: 5,
    best: 1,
    versions: [{ opening: 1, id: version!.id }],
  };
  expect((await server.json("POST", path + "/verdicts", { json: verdict }))[0]).toBe(200);
  const values: Outcome = { views: 900, inquiries: 0 };
  const forecast = (vid: string, extra: object = {}) =>
    server.json("POST", "/api/forecasts/" + vid, {
      json: {
        script: id,
        editado_base: script.editado,
        opening: 1,
        hypothesis: "Nadie consulta.",
        seen: false,
        ...extra,
      },
    });
  const [before, after, replaced] = [await addVideo(server), await addVideo(server), await addVideo(server)];
  await forecast(before);
  await measure(before, 0, values);
  expect(await said(before)).toBe("right");
  // a risk told with the numbers in sight is not one that somebody foresaw
  const segments = [{ s: 0, e: 2, t: "Uno" }];
  await server.json("PATCH", "/api/meta/" + before, { json: { tx: { segments } } });
  await measure(before, 1, { ...values, retentionBySecond: [50, 40, 30, 30] });
  const opening = async () =>
    (await read(before)).evaluation!.findings.find(({ topic }) => topic === "opening")!.before;
  expect(await opening()).toBeNull();
  await forecast(before, { hypothesis: "Ya se fueron.", risk: { quote: "Uno", reason: "Lento." } });
  const { prediction: kept } = (await read(before)).evaluation!;
  expect(kept, `ERROR: un análisis posterior pasa por previsión. ${guide}`).toMatchObject({
    hypothesis: "Nadie consulta.",
    reading: { decision: "rewrite" },
  });
  expect(kept).not.toHaveProperty("risk");
  await measure(after, 0, values);
  await forecast(after);
  expect(await said(after), `ERROR: un análisis posterior cuenta como acierto. ${guide}`).toBeNull();
  await forecast(replaced);
  await replaceFile(server, replaced, "another cut");
  await measure(replaced, 0, values);
  expect(await said(replaced), `ERROR: acertó sobre otro archivo. ${guide}`).toBeNull();
});

it("asks for one variable, one control and one signal, and for a conclusion this video has", async () => {
  const vid = await addVideo(server);
  await measure(vid, 0, { views: 9 });
  const whole = { variable: "a", control: "b", signal: "c", topic: "opening", revision: 1 };
  for (const wrong of [
    { variable: " " },
    { control: 4 },
    { signal: "c".repeat(401) },
    { topic: "other" },
    { topic: "sales" },
  ])
    expect((await choose(vid, { ...whole, ...wrong }))[0], `${JSON.stringify(wrong)}: ${guide}`).toBe(400);
  expect((await read(vid)).experiments).toEqual([]);
  expect((await choose("aaaaaaaaaa", whole))[0]).toBe(404);
  const guest = await startTestServer({ LOCAL_MODE: "0" });
  try {
    expect((await guest.json("GET", pathOf(vid)))[0], `ERROR: lo ve un invitado. ${guide}`).toBe(401);
  } finally {
    await guest.stop();
  }
});

it("another cut of the script brings its differences, only when it was measured, and never its numbers", async () => {
  const id = "20261229-160000";
  const [, script] = await server.json<Script>("PUT", "/api/preproduction/scripts/" + id, {
    json: { titulo: "Dos", ganchos: [{ dice: "Uno." }], variantes: [{ dice: "Dos." }], partes: [{ texto: "Mirá." }] },
  });
  const cuts = [];
  for (const opening of [1, 2]) {
    const vid = await addVideo(server);
    const json = { script: id, editado_base: script.editado, opening, hypothesis: "Siguen.", seen: false };
    expect((await server.json("POST", "/api/forecasts/" + vid, { json }))[0]).toBe(200);
    cuts.push(vid);
  }
  const [published, draft] = cuts as [string, string];
  const values: Outcome = { platform: "instagram", account: "x", distribution: "organic", publishedAt: "2026-12-01" };
  await measure(published, 0, {
    ...values,
    views: 900,
    initialRetention: 40,
    publishedTime: "08:45",
    firstFrame: "Planilla",
  });
  expect(
    (await read(published)).evaluation!.otherCuts,
    `ERROR: un corte inédito cuenta como publicado. ${guide}`,
  ).toEqual([]);
  expect((await read(draft)).evaluation, `ERROR: un corte inédito heredó números. ${guide}`).toBeNull();
  await measure(draft, 0, { ...values, views: 5, publishedTime: "16:30", firstFrame: "Recibo" });
  expect((await read(published)).evaluation!.otherCuts).toEqual([
    {
      vid: draft,
      title: "Video de prueba",
      changed: ["la apertura", "la hora de publicación (08:45 → 16:30)", "la primera imagen (Planilla → Recibo)"],
      missing: ["la audiencia", "la campaña"],
    },
  ]);
  await replaceFile(server, draft, "otro archivo de prueba");
  expect(
    (await read(published)).evaluation!.otherCuts,
    `ERROR: se comparó la imagen de otro archivo. ${guide}`,
  ).toEqual([]);
  expect(
    (await read(draft)).evaluation!.otherCuts,
    `ERROR: el corte nuevo heredó datos del anterior. ${guide}`,
  ).toEqual([]);
});

const about = async (vid: string, topic: Topic) =>
  (await read(vid)).evaluation!.findings.find((one) => one.topic === topic)!;
async function judge(path: string, decision: "candidate" | "rewrite") {
  const [, { editado, versions }] = await server.json<ScriptVerdicts>("GET", path + "/verdicts");
  const json = {
    observations: [],
    impressions: { 1: { understood: "Algo.", expects: "Verlo.", leave: "Si tarda." } },
    blind: true,
    missing: [],
    editado_base: editado,
    fingerprint: "huella-1",
    decision,
    score: decision === "candidate" ? 9 : 4,
    best: 1,
    versions: versions.map((version) => ({ opening: version.opening, id: version.id })),
  };
  expect((await server.json("POST", path + "/verdicts", { json }))[0]).toBe(200);
}
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** The three pieces of the epic, each against five of the same account, network, purpose, format and age. */
describe("three pieces next to five comparable ones", () => {
  const context: Outcome = {
    platform: "instagram",
    account: "tres_piezas",
    distribution: "organic",
    publishedAt: daysAgo(7),
    // read today: an earlier day would say that the forecast came afterwards
    capturedAt: daysAgo(0),
  };
  let last = 0;
  async function addPiece(values: Outcome, decision?: "candidate" | "rewrite"): Promise<string> {
    const id = "20261229-18000" + last++;
    const path = "/api/preproduction/scripts/" + id;
    const [, script] = await server.json<Script>("PUT", path, {
      json: {
        titulo: "Pieza " + last,
        ganchos: [{ dice: "Uno." }],
        partes: [{ texto: "Mirá." }],
        intencion: "vender",
        forma: "demo",
      },
    });
    if (decision) await judge(path, decision);
    const vid = await addVideo(server);
    const json = { script: id, editado_base: script.editado, opening: 1, hypothesis: "Siguen.", seen: false };
    expect((await server.json("POST", "/api/forecasts/" + vid, { json }))[0]).toBe(200);
    await measure(vid, 0, { ...context, ...values });
    return vid;
  }

  it("a well rated one drops early, one nobody trusted goes over its reference and one with interest has no proven inquiry", async () => {
    for (const [index, initialRetention] of [55, 58, 60, 62, 65].entries())
      await addPiece({ views: 100 * (index + 1), initialRetention });
    const praised = await addPiece({ views: 300, initialRetention: 35 }, "candidate");
    const doubted = await addPiece({ views: 2000, initialRetention: 60 }, "rewrite");
    const interesting = await addPiece({ views: 300, initialRetention: 75, saves: 90, inquiries: 4 });

    expect(await about(praised, "opening"), `ERROR: la caída temprana no se ve. ${guide}`).toMatchObject({
      result: "unfavorable",
      before: "wrong",
      conclusion: "El inicio perdió más gente que tus videos comparables.",
    });
    expect(await about(doubted, "reach"), `ERROR: la sorpresa favorable no se ve. ${guide}`).toMatchObject({
      result: "favorable",
      before: "wrong",
      conclusion: "Superó tu referencia.",
    });
    expect((await about(interesting, "opening")).result).toBe("favorable");
    expect(await about(interesting, "sales"), `ERROR: se atribuyó por la fecha. ${guide}`).toMatchObject({
      result: "unknown",
      observation: "Tuvo 300 reproducciones, 90 guardados. Consultas: 4.",
    });
    const { evaluation } = await read(praised);
    expect(evaluation).toMatchObject({
      source: context,
      prediction: { hypothesis: "Siguen.", reading: { decision: "candidate", score: 9 } },
      scope: expect.stringContaining("no para cambiar tus reglas"),
    });
    for (const one of evaluation!.findings) {
      expect([one.observation, one.conclusion].every(Boolean), `ERROR: ${one.topic} quedó sin decir algo.`).toBe(true);
      expect(one.explanations.length).toBeGreaterThan(1);
      expect(experimentProblem(one.experiment)).toBeNull();
    }

    // the number was wrong: only the average is left, and what was chosen before stays
    const { experiment } = await about(praised, "opening");
    const [, chosen] = await choose(praised, { ...experiment, topic: "opening", revision: 1 });
    const only = { ...context, averageSeconds: 3 };
    const corrected = { revision: 1, corrects: 1, values: only };
    expect((await server.json("PUT", "/api/outcomes/" + praised, { json: corrected }))[0]).toBe(200);
    expect(await about(praised, "opening")).toMatchObject({ result: "unknown", before: null });
    const again = { revision: 2, corrects: 2, values: { ...context, views: 300, initialRetention: 35 } };
    expect((await server.json("PUT", "/api/outcomes/" + praised, { json: again }))[0]).toBe(200);
    expect(await about(praised, "opening")).toMatchObject({ result: "unfavorable", before: "wrong" });
    // with the numbers in sight somebody blames the opening: that was not foreseen
    const { script } = (await server.json<{ history: Forecast[] }>("GET", "/api/forecasts/" + praised))[1].history[0]!;
    const [, { editado }] = await server.json<Script>("GET", "/api/preproduction/scripts/" + script);
    await server.json("PATCH", "/api/meta/" + praised, { json: { tx: { segments: [{ s: 0, e: 2, t: "Uno" }] } } });
    const risk = { quote: "Uno", reason: "Lento." };
    const late = { script, editado_base: editado, opening: 1, hypothesis: "Se fueron.", risk };
    expect((await server.json("POST", "/api/forecasts/" + praised, { json: late }))[0]).toBe(200);
    expect((await about(praised, "opening")).before, `ERROR: acertó con los números a la vista. ${guide}`).toBe(
      "wrong",
    );
    expect((await read(praised)).experiments, `ERROR: se perdió o repitió la prueba. ${guide}`).toEqual([chosen]);
  });
});

it.each([
  { seconds: 60, curve: [90, 80, 70, 68] },
  { seconds: 10, curve: [97, 95, 93, 92, 92, 91, 91, 90, 90, 90] },
  { seconds: 30, curve: Array.from({ length: 30 }, (_, index) => 99 - (39 * index) / 29) },
])("reports measured intervals without judging a $seconds second video on its own", ({ seconds, curve }) => {
  const own = evidence(
    { retentionBySecond: curve },
    { prediction: prediction("candidate"), moments: { ...evidence({}).moments, seconds } },
  );
  const opening = finding(own, "opening");
  const development = finding(own, "development");

  expect(opening).toMatchObject({
    result: "unknown",
    before: null,
    observation: expect.stringContaining("Al segundo 3"),
  });
  expect(opening.observation).not.toContain("el resto");
  expect(development).toMatchObject({
    result: "unknown",
    before: null,
    observation: expect.stringContaining("caída medida"),
  });
});

it.each([
  ["views", "reach", 299, 100, 300, 500],
  ["initialRetention", "opening", 59.9, 55, 60, 65],
  ["completion", "development", 55, 55, 60, 65],
  ["completion", "development", 65, 55, 60, 65],
] as const)("leaves %s inside the usual range ungraded at %s (%s)", (metric, topic, value, lowest, median, highest) => {
  const metrics = [{ metric, value, lowest, median, highest, videos: 5 }];
  const own = evidence(
    { [metric]: value },
    { reference: { ...reference, metrics }, prediction: prediction("candidate") },
  );
  expect(finding(own, topic)).toMatchObject({
    result: "even",
    before: null,
    conclusion: expect.stringContaining("habitual"),
  });
});

it("keeps the first measurement date when correcting numbers after a file replacement", async () => {
  const vid = await addVideo(server);
  const id = "20261229-190000";
  const [, script] = await server.json<Script>("PUT", "/api/preproduction/scripts/" + id, {
    json: { titulo: "Venta", ganchos: [{ dice: "Uno." }], partes: [{ texto: "Mirá." }], intencion: "vender" },
  });
  const forecast = (seen: boolean) =>
    server.json("POST", "/api/forecasts/" + vid, {
      json: { script: id, editado_base: script.editado, opening: 1, hypothesis: "Siguen.", seen },
    });
  expect((await forecast(false))[0]).toBe(200);
  const values = { views: 900, inquiries: 0, retentionBySecond: [90, 60, 50, 48, 46, 44, 42, 40, 38, 36] };
  await measure(vid, 0, values);
  expect((await about(vid, "opening")).observation).toContain("quedaba 50 %");

  await replaceFile(server, vid, "nuevo corte");
  expect((await about(vid, "opening")).observation).toContain("Registrá una previsión para este corte");
  expect((await forecast(true))[0]).toBe(200);
  expect((await about(vid, "opening")).observation).toContain("El archivo cambió");
  const correction = { revision: 1, corrects: 1, values: { ...values, views: 901 } };
  expect((await server.json("PUT", "/api/outcomes/" + vid, { json: correction }))[0]).toBe(200);
  const { evaluation } = await read(vid);
  expect(evaluation!.findings.map(({ observation }) => observation)).toStrictEqual(
    Array(4).fill("El archivo cambió y estos números pueden ser del anterior."),
  );
  await measure(vid, 2, { ...values, views: 902 });
  expect((await about(vid, "opening")).observation).toContain("quedaba 50 %");
});

it("does not transfer reach or attributable sales to another cut", () => {
  const own = evidence(
    { views: 5000, inquiries: 3 },
    {
      reference: { ...reference, metrics: [against("views", 5000)], sales: "met" },
      prediction: prediction("candidate"),
    },
  );
  expect(finding(own, "reach").result).toBe("favorable");
  expect(finding(own, "sales").result).toBe("favorable");
  const changed = { ...own, moments: { ...own.moments, replaced: true } };
  expect(evaluationOf(changed).findings.map(({ result, before }) => [result, before])).toStrictEqual(
    Array.from({ length: 4 }, () => ["unknown", null]),
  );
});
