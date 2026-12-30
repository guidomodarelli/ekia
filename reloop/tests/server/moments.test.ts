// @vitest-environment node
/** Each phrase of the script at the second it is really heard, over the real server and a real bucket. */
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Forecast } from "../../web/src/comun/forecasts.ts";
import {
  momentsOf,
  ofAnotherCut,
  retentionAround,
  type Moment,
  type VideoMoments,
} from "../../web/src/comun/moments.ts";
import { localDay } from "../../web/src/comun/local-day.ts";
import { firstSavedAt, type Revision } from "../../web/src/comun/outcomes.ts";
import type { ScriptVerdicts } from "../../web/src/comun/script-verdicts.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { addVideo, replaceFile, startTestServer, type TestServer } from "./server-harness.ts";

const guide = "POR QUÉ: la curva y la frase tienen que ser del mismo segundo. CÓMO: revisá web/src/comun/moments.ts.";
const HOOK = "¿Cuál es la última planilla?";
const LINES = ["Tenés dos con el mismo nombre. Abrís cualquiera.", "Compará la hora de cada una."];
const CLOSING = "¿Cómo las distinguís?";
const forecast = { hook: HOOK, lines: LINES, closing: CLOSING, pace: 2 };
const said = (text: string, start: number, end: number) => ({ s: start, e: end, t: text });
const timesOf = (moments: readonly Moment[]) =>
  moments.map(({ place, text, heard }) => [place, text, heard && [heard.start, heard.end]]);
const find = (moments: readonly Moment[], text: string) => moments.find((moment) => moment.text.startsWith(text))!;

const save = (revision: number, day: string, extra: Partial<Revision> = {}): Revision => ({
  revision,
  savedAt: `2026-12-${day}T15:00:00.000Z`,
  values: {},
  ...extra,
});

it("conserva el tiempo previsto y la coincidencia de voz si agregan una indicación", () => {
  const transcript = [said(HOOK, 1, 3), said(LINES[0]!, 3, 6)];
  const expected = momentsOf(forecast, [], transcript);
  const directed = { ...forecast, hook: `[mirá a cámara] ${HOOK}`, lines: [`[pausa] ${LINES[0]}`, LINES[1]!] };
  expect(momentsOf(directed, [], transcript)).toEqual(expected);
});

it("conserva los operadores y los riesgos de una cita con una acotación", () => {
  const text = "Si a < 3 y b > 2 funciona.";
  const hook = "Si a [pausa] < 3 y b > 2 funciona.";
  const [moment] = momentsOf(
    { ...forecast, hook, risk: { quote: hook, reason: "La condición necesita contexto." } },
    [],
    [said(text, 0, 3.5)],
  );
  expect(moment?.text.replace(/ +/g, " ")).toBe(text);
  expect(moment?.planned).toEqual({ start: 0, end: 3.5 });
  expect(moment?.heard?.whole).toBe(true);
  expect(moment?.risks).toHaveLength(1);
});

it("ubica una cita pronunciada aunque tenga la forma de una acotación", () => {
  const quote = "[mirá a cámara]";
  const risk = { quote, reason: "La cita tiene que leerse de corrido." };
  const [literal] = momentsOf({ ...forecast, hook: `Copiá el texto «${quote}» en la columna.`, risk }, [], []);
  const [direction] = momentsOf({ ...forecast, hook: `${quote} Copiá el texto.`, risk }, [], []);
  expect(literal?.risks).toEqual([{ by: "forecast", reason: risk.reason }]);
  expect(direction?.risks).toEqual([]);
});

it("moves a phrase to where the cut left it and keeps what was estimated", () => {
  // «Tenés dos con el mismo nombre» was cut
  const moments = momentsOf(
    forecast,
    [],
    [
      said("Cual es la última planilla", 0, 2),
      said("abrís cualquiera", 2, 3),
      said("Compará la hora de cada una", 5, 8),
    ],
  );
  const compare = find(moments, "Compará");
  expect(compare.heard, `ERROR: la frase quedó en otro segundo. ${guide}`).toMatchObject({
    start: 5,
    end: 8,
    whole: true,
    rough: false,
  });
  expect(compare.planned!.start, `ERROR: se perdió la estimación original. ${guide}`).toBe(6.5);
  expect(timesOf(moments), `ERROR: una frase que no está quedó con un momento. ${guide}`).toEqual([
    ["G", HOOK, [0, 2]],
    ["B1", "Tenés dos con el mismo nombre.", null],
    ["B1", "Abrís cualquiera.", [2, 3]],
    ["B2", LINES[1], [5, 8]],
    ["C", CLOSING, null],
  ]);
});

it("finds a phrase with a hyphen or a decimal, and shows what was added as it was written", () => {
  const moments = momentsOf(
    { ...forecast, hook: "Usá GPT-4.", lines: ["Cuesta 2,7."], closing: "Probalo." },
    [],
    [
      said("Usá GPT-4.", 0, 2),
      said("Cuesta 2,7.", 2, 4),
      said("con el 2,7 de GPT-4 alcanza", 4, 6),
      said("Probalo.", 6, 7),
    ],
  );
  expect(timesOf(moments), `ERROR: una frase que se dice figura como ausente. ${guide}`).toEqual([
    ["G", "Usá GPT-4.", [0, 2]],
    ["B1", "Cuesta 2,7.", [2, 4]],
    [null, "con el 2,7 de GPT-4 alcanza", [4, 6]],
    ["C", "Probalo.", [6, 7]],
  ]);
});

it("keeps the day a measurement was first saved through its corrections", () => {
  const history = [
    save(5, "24"),
    save(4, "23", { values: { capturedAt: "2026-12-20" } }),
    save(3, "22", { corrects: 2 }),
    save(2, "21", { corrects: 1 }),
    save(1, "20", { values: { capturedAt: "2026-12-20" } }),
  ];
  const days = history.map((entry) => firstSavedAt(history, entry).slice(8, 10));
  expect(days, `ERROR: una corrección pasó por medición nueva. ${guide}`).toEqual(["24", "20", "20", "20", "20"]);
});

it("finds a line that was moved, one with words missing and what the script did not say", () => {
  const moments = momentsOf(
    forecast,
    [],
    [
      said("Compará la hora de cada una", 0, 3),
      said("cuál es la última planilla", 3, 5),
      said("esto lo improvisé en el momento", 5, 8),
      said("eh tenés dos con el nombre", 8, 10),
    ],
  );
  expect(
    moments.map(({ place, text, heard }) => [place, text.slice(0, 12), heard?.whole ?? null]),
    `ERROR: las filas no siguen el orden del video. ${guide}`,
  ).toEqual([
    ["B2", "Compará la h", true],
    ["C", "¿Cómo las di", null],
    ["G", "¿Cuál es la ", true],
    [null, "esto lo impr", true],
    ["B1", "Tenés dos co", false],
    ["B1", "Abrís cualqu", null],
  ]);
  const [added, cut] = [moments[3]!, moments[4]!];
  expect(added, `ERROR: lo que se agregó parece parte del guion. ${guide}`).toMatchObject({
    planned: null,
    // the filler that follows is not in the script either
    heard: { start: 5, end: expect.closeTo(8.2, 1) },
  });
  // it starts after a filler, so its second is an estimate inside that stretch
  expect(cut.heard!.rough, `ERROR: un segundo estimado se muestra como exacto. ${guide}`).toBe(true);
  expect(cut.heard!.start).toBeGreaterThan(8);
});

it("does not take a repeated line or a short word for the phrase", () => {
  const twice = { hook: "Mirá la hora.", lines: ["Abrí la carpeta.", "Mirá la hora."], closing: "Listo.", pace: 2 };
  const moments = momentsOf(
    twice,
    [],
    [
      said("Mirá la hora", 0, 1),
      said("abrí la carpeta", 1, 2),
      said("mirá la hora", 4, 5),
      said("ya está listado", 5, 6),
    ],
  );
  expect(timesOf(moments), `ERROR: dos frases iguales quedaron en el mismo segundo. ${guide}`).toEqual([
    ["G", "Mirá la hora.", [0, 1]],
    ["B1", "Abrí la carpeta.", [1, 2]],
    ["B2", "Mirá la hora.", [4, 5]],
    ["C", "Listo.", null],
  ]);
  const another = momentsOf(
    { hook: "Compará la hora de cada planilla abierta.", lines: [], closing: "", pace: 2 },
    [],
    [said("Compará la hora del reloj con otra", 0, 3)],
  );
  expect(another[0]!.heard, `ERROR: unas palabras en común alcanzan para ubicar la frase. ${guide}`).toBeNull();
  const alike = { hook: "Abrí la carpeta vieja.", lines: ["Abrí la carpeta nueva."], closing: "", pace: 2 };
  const [old, fresh] = momentsOf(alike, [], [said("Abrí la carpeta nueva", 0, 2)]);
  expect([old!.heard, fresh!.heard?.start], `ERROR: la frase que se cortó tomó el lugar de otra. ${guide}`).toEqual([
    null,
    0,
  ]);
});

it("puts each risk in its phrase and nothing without a script or a voice", () => {
  const observation = {
    field: "text",
    quote: "abrís cualquiera",
    reason: "No dice qué pasa.",
    fix: "Mostralo.",
  } as const;
  const moments = momentsOf(
    { ...forecast, risk: { quote: "la hora", reason: "Llega tarde." } },
    [
      { ...observation, at: "B1", kind: "estimate" },
      { ...observation, at: "B2", kind: "error" },
      { ...observation, at: "B1", kind: "error", field: "card" },
    ],
    [],
  );
  expect(
    moments.map(({ heard, risks }) => [heard, risks]),
    `ERROR: el riesgo quedó en otra frase. ${guide}`,
  ).toEqual([
    [null, []],
    [null, []],
    [null, [{ by: "estimate", reason: "No dice qué pasa.", fix: "Mostralo." }]],
    [null, [{ by: "forecast", reason: "Llega tarde." }]],
    [null, []],
  ]);
  expect(momentsOf({ hook: "", lines: [], closing: "", pace: 2 }, [], [])).toEqual([]);
});

it("answers the seconds that were measured, never one in between", () => {
  const curve = [90, null, 80, null, null, null, null, null, null, 40];
  expect(retentionAround(curve, { start: 5, end: 7 }), `ERROR: se inventó el segundo de la caída. ${guide}`).toEqual({
    before: { second: 3, value: 80 },
    after: { second: 10, value: 40 },
    wide: true,
  });
  expect(retentionAround([90, 80, null, null, 40], { start: 2, end: 3 })!.wide).toBe(true);
  expect(retentionAround([90, 0, 0], { start: 1.2, end: 2 })).toEqual({
    before: { second: 1, value: 90 },
    after: { second: 2, value: 0 },
    wide: false,
  });
  expect(retentionAround(curve, { start: 0, end: 2 }), `ERROR: se supuso el arranque. ${guide}`).toEqual({
    before: null,
    after: { second: 3, value: 80 },
    wide: false,
  });
  expect(retentionAround(curve, { start: 11, end: 12 })!.after).toBeNull();
  expect(retentionAround(undefined, { start: 0, end: 1 })).toBeNull();
  expect(retentionAround([null, null], { start: 0, end: 1 })).toBeNull();
});

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});

const scriptPath = "/api/preproduction/scripts/20261229-140000";
const body = (line: string) => ({
  titulo: "Dos planillas",
  ganchos: [{ dice: HOOK }],
  partes: [{ texto: LINES[0] }, { texto: line }],
  cierre: CLOSING,
  idea: "Saber cuál abrir",
  intencion: "educar",
});
const author = { "x-reloop-author": "claude" };
const paceIs = (valor: number) => server.json("PUT", "/api/preproduction/pace", { json: { valor, fuente: "prueba" } });
async function addCut(segments: object[]) {
  const vid = await addVideo(server);
  expect((await server.json("PATCH", "/api/meta/" + vid, { json: { tx: { segments } } }))[0]).toBe(200);
  return vid;
}
const expected = (vid: string, script: Script) =>
  server.json<Forecast>("POST", "/api/forecasts/" + vid, {
    json: {
      script: script.id,
      editado_base: script.editado,
      opening: 1,
      hypothesis: "Siguen hasta la hora.",
      seen: false,
    },
  });
const momentsAt = async (vid: string) => (await server.json<VideoMoments>("GET", `/api/forecasts/${vid}/moments`))[1];
async function readAs(reason: string) {
  const { editado, versions } = (await server.json<ScriptVerdicts>("GET", scriptPath + "/verdicts"))[1];
  const [status] = await server.json("POST", scriptPath + "/verdicts", {
    json: {
      editado_base: editado,
      fingerprint: "f".repeat(64),
      decision: "rewrite",
      score: 6,
      best: 1,
      versions: versions.map(({ opening, id }) => ({ opening, id })),
      blind: true,
      missing: [],
      impressions: { 1: { understood: "Hay dos.", expects: "Cuál abrir.", leave: "Si se demora." } },
      interest: [
        {
          at: "B2",
          field: "text",
          quote: LINES[1],
          source: "prediction",
          reason,
          fix: "Adelantala.",
          effect: "Se ve la hora antes.",
        },
        {
          at: "B2",
          field: "text",
          quote: LINES[1],
          source: "participant",
          opening: 1,
          authorized: true,
          group: "target",
          mode: "interrupted",
          synthetic: true,
          reason: "Me alcanzó el tiempo.",
        },
      ],
      observations: [{ at: "B2", field: "text", quote: LINES[1], kind: "estimate", reason, fix: "Adelantala." }],
    },
  });
  expect(status).toBe(200);
}

it("reads the moments of each cut from its own voice and with what was known that day", async () => {
  const [, script] = await server.json<Script>("PUT", scriptPath, { json: body(LINES[1]!), headers: author });
  // the script has no length of its own: what is estimated comes from how fast the person speaks
  expect((await paceIs(2))[0]).toBe(200);
  await readAs("La hora llega tarde.");
  const long = await addCut([said(HOOK, 0, 2), said(LINES[0]!, 2, 8), said(LINES[1]!, 8, 10)]);
  const short = await addCut([said(HOOK, 0, 2), said(LINES[1]!, 5, 7)]);
  expect((await expected(long, script))[0]).toBe(200);
  expect((await expected(short, script))[0]).toBe(200);
  await readAs("Lo que se dijo después de publicar.");
  expect((await paceIs(4))[0]).toBe(200);
  const [, changed] = await server.json<Script>("PUT", scriptPath, {
    json: { ...body("Otra línea."), editado_base: script.editado },
    headers: author,
  });
  expect(changed.partes[1]!.texto).toBe("Otra línea.");
  const cuts = await Promise.all([momentsAt(long), momentsAt(short)]);
  for (const cut of cuts) {
    expect(cut.forecast?.expects).toBe("Cuál abrir.");
    expect(find(cut.moments, "Compará").interest?.map((p) => p.reason)).toEqual([
      "La hora llega tarde.",
      "Me alcanzó el tiempo.",
    ]);
  }
  expect(
    cuts.map(({ moments }) => find(moments, "Compará").heard!.start),
    `ERROR: los dos cortes dan el mismo segundo. ${guide}`,
  ).toEqual([8, 5]);
  expect(
    cuts.map(({ moments }) => find(moments, "Compará").risks),
    `ERROR: el riesgo previsto cambió con una lectura o una edición posterior. ${guide}`,
  ).toEqual(cuts.map(() => [{ by: "estimate", reason: "La hora llega tarde.", fix: "Adelantala." }]));
  expect(
    cuts.map(({ moments }) => find(moments, "Compará").planned!.start),
    `ERROR: la estimación no sale del ritmo de habla de ese día. ${guide}`,
  ).toEqual([6.5, 6.5]);
  expect(cuts.map(({ replaced, transcript }) => [replaced, transcript])).toEqual([
    [false, "done"],
    [false, "done"],
  ]);
  // a cut nobody published takes nothing from its brothers, and asking for it changes nothing in them
  const values = { platform: "instagram", retentionBySecond: [90, null, null, null, 40] };
  expect((await server.json("PUT", "/api/outcomes/" + long, { json: { revision: 0, values } }))[0]).toBe(200);
  const unpublished = await addCut([said(HOOK, 0, 2), said(LINES[1]!, 3, 5)]);
  expect(await momentsAt(unpublished)).toMatchObject({ forecast: null, moments: [] });
  const [, numbers] = await server.json<{ history: object[] }>("GET", "/api/outcomes/" + unpublished);
  expect(numbers.history, `ERROR: un corte inédito heredó números. ${guide}`).toEqual([]);
  expect(await momentsAt(long), `ERROR: mirar otro corte cambió el publicado. ${guide}`).toEqual(cuts[0]);
  const [, kept] = await server.json<{ history: object[] }>("GET", "/api/forecasts/" + long);
  expect(kept.history, `ERROR: la previsión quedó repetida. ${guide}`).toHaveLength(1);
});

it("reads the signs a script keeps written with their name", async () => {
  const signs = "/api/preproduction/scripts/20261229-140100";
  const [, script] = await server.json<Script>("PUT", signs, { json: body("Compará A & B."), headers: author });
  const vid = await addCut([said(HOOK, 0, 2), said("Compará A B", 5, 7)]);
  expect((await expected(vid, script))[0]).toBe(200);
  const { moments } = await momentsAt(vid);
  expect(find(moments, "Compará"), `ERROR: se ve o se busca el código de un signo. ${guide}`).toMatchObject({
    text: "Compará A & B.",
    heard: { start: 5, whole: true },
  });
});

it("says that the forecast came afterwards when its numbers had been read before", async () => {
  const [, script] = await server.json<Script>("GET", scriptPath);
  const vid = await addCut([said(HOOK, 0, 2)]);
  await expected(vid, script);
  expect((await momentsAt(vid)).forecast!.retrospective).toBe(false);
  const values = { views: 9, capturedAt: "2026-12-04" };
  expect((await server.json("PUT", "/api/outcomes/" + vid, { json: { revision: 0, values } }))[0]).toBe(200);
  expect((await momentsAt(vid)).forecast!.retrospective, `ERROR: pasó por previsión. ${guide}`).toBe(true);
});

it("knows that numbers are of an earlier file, also when nothing was expected of it", async () => {
  const [, script] = await server.json<Script>("GET", scriptPath);
  const vid = await addCut([said(HOOK, 0, 2)]);
  const measure = async (revision: number, values: object) => {
    const [status, saved] = await server.json<Revision>("PUT", "/api/outcomes/" + vid, { json: { revision, values } });
    expect(status).toBe(200);
    return { savedAt: saved.savedAt, capturedAt: saved.values.capturedAt };
  };
  const before = await measure(0, { views: 9 });
  expect((await momentsAt(vid)).cutSince, `ERROR: el primer archivo pasó por reemplazo. ${guide}`).toBeNull();
  await replaceFile(server, vid, "another cut");
  expect((await expected(vid, script))[0]).toBe(200);
  const now = await momentsAt(vid);
  expect(now.replaced).toBe(false);
  expect(ofAnotherCut(now, before), `ERROR: un corte hereda números de otro. ${guide}`).toBe(true);
  // saved today, but read in the network before this file was uploaded
  const late = await measure(1, { views: 12, capturedAt: "2026-12-04" });
  expect(ofAnotherCut(now, late), `ERROR: se miró cuándo se guardó, no cuándo se leyó. ${guide}`).toBe(true);
  const own = await measure(2, { views: 15, capturedAt: localDay(now.cutSince!) });
  expect(ofAnotherCut(now, own), `ERROR: se ocultó la medición de este corte. ${guide}`).toBe(false);
  expect(ofAnotherCut(now, await measure(3, { views: 16 }))).toBe(false);
});

it("does not split a phrase at a dot inside a number, an hour or a name", () => {
  const lines = ["Gastás $1.500 por mes. Abrís Node.js a las 10.30.", "¿Seguro? Sí… «Listo.» Otra"];
  const written = momentsOf({ ...forecast, lines }, [], []).map(({ text }) => text);
  expect(written.slice(1, -1), `ERROR: una frase quedó partida. ${guide}`).toEqual([
    "Gastás $1.500 por mes.",
    "Abrís Node.js a las 10.30.",
    "¿Seguro?",
    "Sí…",
    "«Listo.»",
    "Otra",
  ]);
});

it("says what is missing instead of guessing", async () => {
  const silent = await addVideo(server);
  expect(await momentsAt(silent)).toMatchObject({ forecast: null, moments: [], transcript: "missing" });
  const [, script] = await server.json<Script>("GET", scriptPath);
  expect((await expected(silent, script))[0]).toBe(200);
  const { moments, transcript } = await momentsAt(silent);
  expect([moments.length > 0, moments.every(({ heard }) => heard === null), transcript]).toEqual([
    true,
    true,
    "missing",
  ]);
  await replaceFile(server, silent, "another cut");
  expect((await momentsAt(silent)).replaced, `ERROR: otro archivo pasa por el de la previsión. ${guide}`).toBe(true);
  // another forecast is of the new file, and does not move the day it changed
  const { cutSince } = await momentsAt(silent);
  expect((await expected(silent, script))[0]).toBe(200);
  expect(await momentsAt(silent)).toMatchObject({ replaced: false, cutSince });
  const timed = await addVideo(server);
  const [, own] = await server.json<Script>("PUT", scriptPath, {
    json: { ...body(LINES[1]!), ritmo: 1, editado_base: script.editado },
    headers: author,
  });
  expect((await expected(timed, own))[1].pace, `ERROR: se ignoró el ritmo del guion. ${guide}`).toBe(1);
  const [status] = await server.json("GET", "/api/forecasts/aaaaaaaaaa/moments");
  expect(status, `ERROR: responde por un video que no existe. ${guide}`).toBe(404);
});

it("keeps the forecast away from whoever has the link of the video", async () => {
  const guest = await startTestServer({ LOCAL_MODE: "0" });
  try {
    const [status] = await guest.json("GET", `/api/forecasts/${await addVideo(server)}/moments`);
    expect(status, `ERROR: alguien sin permiso ve la previsión. ${guide}`).toBe(401);
  } finally {
    await guest.stop();
  }
});

it("recupera solo la previsión pedida y su revisión después de cambiar la frase", async () => {
  const [, first] = await server.json<Script>("PUT", scriptPath, { json: body("Primera frase."), headers: author });
  const vid = await addCut([said(HOOK, 0, 2)]);
  const [, before] = await expected(vid, first);
  const [, second] = await server.json<Script>("PUT", scriptPath, { json: body("Otra frase."), headers: author });
  await expected(vid, second);
  const path = `/api/forecasts/${vid}/moments?forecast=`;
  const [, old] = await server.json<VideoMoments>("GET", path + before.id);
  expect(old.forecast, `ERROR: se mezclaron dos previsiones. ${guide}`).toMatchObject({
    id: before.id,
    revision: before.revision,
    version: before.version,
  });
  expect(old.moments.map(({ text }) => text)).toContain("Primera frase.");
  expect((await server.json("GET", path + "inexistente"))[0]).toBe(404);
});

it.each([
  ["Tenés dos con el mismo nombre. Abrís cualquiera.", "el mismo nombre. Abrís", [0, 1]],
  ["Tenés dos con el mismo nombre. Abrís cualquiera.", "el mismo nombre.", [0]],
  ["Mirá la hora en la planilla. Mirá la hora del correo.", "Mirá la hora", [0]],
  ["Mirá la hora en la planilla. Mirá la hora del correo.", "Mirá la hora del correo", [1]],
  ["Primera frase. Segunda completa. Tercera frase.", "frase. Segunda completa. Tercera", [0, 1, 2]],
  ["Hay 2,7 segundos. Hay 7 segundos.", "7 segundos", [1]],
] as const)("ubica en el bloque «%s» la primera cita «%s» y todas las frases que cruza", (line, quote, indices) => {
  const note = { at: "B1", field: "text", quote, reason: "La prueba llega tarde." } as const;
  const fix = "Mostrá los datos juntos.";
  const moments = momentsOf(
    { hook: "", lines: [line], closing: "", pace: 2, risk: { quote, reason: note.reason } },
    [{ ...note, kind: "estimate", fix }],
    [],
    [
      { ...note, source: "prediction", fix, effect: "Se ve el cambio." },
      {
        ...note,
        source: "participant",
        opening: 1,
        authorized: true,
        group: "target",
        mode: "free",
        synthetic: true,
        reason: "Lo pude seguir.",
      },
    ],
  );
  expect(
    moments.flatMap((moment, index) => (moment.risks.length ? [[index, ...moment.risks.map((risk) => risk.by)]] : [])),
    `ERROR: se perdió o duplicó el riesgo. ${guide}`,
  ).toEqual(indices.map((index) => [index, "forecast", "estimate"]));
  expect(
    moments.flatMap((moment, index) =>
      moment.interest?.length ? [[index, ...moment.interest.map((point) => point.source)]] : [],
    ),
    `ERROR: la devolución quedó en otra frase. ${guide}`,
  ).toEqual(indices.map((index) => [index, "prediction", "participant"]));
});
