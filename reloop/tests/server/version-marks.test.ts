// @vitest-environment node
/** What a person writes about a version, and its numbers, over the real server and a real bucket. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DocumentHistory, Revision } from "../../web/src/comun/revisions.ts";
import type { ScriptVerdicts } from "../../web/src/comun/script-verdicts.ts";
import { compareScores, type FigureReading, type VersionFigures } from "../../web/src/comun/version-figures.ts";
import type { VersionMark } from "../../web/src/comun/version-marks.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { deleteHistory } from "../../web/src/server/storage/revisions.ts";
import { readMarks } from "../../web/src/server/storage/version-marks.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

const guide =
  "POR QUÉ: el nombre, la estrella y las notas sirven para volver a encontrar una versión y nunca la cambian. " +
  "CÓMO: revisá server/storage/version-marks.ts y version-figures.ts.";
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
  variantes: [{ dice: "Hay dos planillas iguales en la carpeta." }],
  partes: [{ texto: "Compará la hora." }],
  cierre: "¿Cómo las distinguís?",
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
const historyOf = async (path: string) => (await reloop.json<DocumentHistory>("GET", `/api/history/${path}`))[1];
const mark = (path: string, number: number | string, change: object) =>
  reloop.json<VersionMark & { error?: string }>("PUT", `/api/history/${path}/${number}/mark`, { json: change });
const figures = async (path: string, version: number | "now") => {
  const [status, answer] = await reloop.json<VersionFigures>("GET", `/api/history/${path}/${version}/figures`);
  expect(status).toBe(200);
  return answer;
};
const audience = (letter: string) => ({ audience: letter.repeat(64), references: [] });
async function read(id: string, changes: object): Promise<void> {
  const [, { versions }] = await reloop.json<ScriptVerdicts>("GET", `${pathOf(id)}/verdicts`);
  const impression = { understood: "Hay dos planillas.", expects: "La última.", leave: "Si no la muestra." };
  const [status] = await reloop.json("POST", `${pathOf(id)}/verdicts`, {
    json: {
      observations: [],
      impressions: Object.fromEntries(versions.map(({ opening }) => [opening, impression])),
      blind: true,
      missing: [],
      fingerprint: JSON.stringify(changes),
      decision: "rewrite",
      score: 7.4,
      best: 1,
      versions: versions.map(({ opening, id: version }) => ({ opening, id: version })),
      ...changes,
    },
  });
  expect(status).toBe(200);
}

it("cuenta el diálogo de la versión y conserva el conteo del texto en pantalla", async () => {
  const id = "20261229-300900";
  await save(id, {
    ganchos: [{ dice: "[mirá a cámara] Abrí la foto." }],
    partes: [{ texto: "[nota: señalá el menú] Buscá la hora." }],
    cierre: "[pausa] Guardalo.",
  });
  expect((await figures(`scripts/${id}`, "now")).words).toBe(7);
  await save(id, { forma: "texto_corto", ganchos: [{ dice: "Probá [pausa] hoy." }], partes: [], cierre: "" });
  expect((await figures(`scripts/${id}`, "now")).words).toBe(3);
});

describe("Nombre, estrella y notas de una versión", () => {
  it("se vuelven a encontrar y la versión queda igual", async () => {
    const id = "20261229-300000";
    const path = `scripts/${id}`;
    await save(id);
    await save(id, { titulo: "Otra vuelta" });
    const [, before] = await reloop.json<Revision>("GET", `/api/history/${path}/1`);
    const live = await reloop.json("GET", pathOf(id));
    expect((await mark(path, 1, { name: "  La del ejemplo corto ", favorite: true }))[1]).toEqual({
      name: "La del ejemplo corto",
      favorite: true,
    });
    await mark(path, 1, { note: "Probar otro cierre" });
    const history = await historyOf(path);
    expect(history.revisions.map(({ number, mark: kept }) => [number, kept])).toEqual([
      [2, undefined],
      [1, { name: "La del ejemplo corto", favorite: true, note: "Probar otro cierre" }],
    ]);
    expect(await reloop.json("GET", `/api/history/${path}/1`), `ERROR: marcar cambió la versión. ${guide}`).toEqual([
      200,
      before,
    ]);
    expect(await reloop.json("GET", pathOf(id)), `ERROR: marcar cambió el guion. ${guide}`).toEqual(live);
  });

  it("conserva lo que llega a la vez y saca lo que se vacía", async () => {
    const id = "20261229-300100";
    const path = `scripts/${id}`;
    await save(id);
    await save(id, { titulo: "Otra vuelta" });
    await Promise.all([
      mark(path, 1, { name: "Uno" }),
      mark(path, 1, { favorite: true }),
      mark(path, 1, { note: "Nota" }),
      mark(path, 2, { name: "Dos" }),
    ]);
    expect(
      await readMarks({ VIDEOS: reloop.bucket } as never, "scripts", id),
      `ERROR: se perdió una. ${guide}`,
    ).toEqual({
      1: { name: "Uno", favorite: true, note: "Nota" },
      2: { name: "Dos" },
    });
    expect((await mark(path, 1, { name: " ", favorite: false }))[1]).toEqual({ note: "Nota" });
  });

  it.each([
    ["una versión que no está", 9, { name: "Uno" }, 404],
    ["lo de ahora, que no está confirmado", "now", { name: "Uno" }, 404],
    ["un nombre largo", 1, { name: "a".repeat(61) }, 400],
    ["notas largas", 1, { note: "a".repeat(1001) }, 400],
    ["una estrella que no es sí o no", 1, { favorite: "sí" }, 400],
    ["nada", 1, {}, 400],
  ])("rechaza %s", async (_name, number, change, expected) => {
    const id = "20261229-300200";
    await save(id);
    const [status, answer] = await mark(`scripts/${id}`, number, change);
    expect(status).toBe(expected);
    expect(answer.error).toBeTruthy();
    expect((await historyOf(`scripts/${id}`)).revisions.every((revision) => !revision.mark)).toBe(true);
  });

  it("se borra con el resto del historial", async () => {
    const id = "20261229-300300";
    const env = { VIDEOS: reloop.bucket } as never;
    await save(id);
    await mark(`scripts/${id}`, 1, { favorite: true });
    await deleteHistory(env, "scripts", id);
    expect(await readMarks(env, "scripts", id), `ERROR: quedó una estrella suelta. ${guide}`).toEqual({});
  });
});

describe("Las versiones en números", () => {
  it("conserva la lectura histórica al cambiar el ritmo de la versión actual", async () => {
    const id = "20261229-390099";
    const path = `scripts/${id}`;
    const pace = "/api/preproduction/pace";
    await save(id);
    try {
      expect((await reloop.json("PUT", pace, { json: { valor: 2.7 } }))[0]).toBe(200);
      await read(id, { pace: 2.7, score: 7 });
      const before = await figures(path, 1);
      expect(before.reading?.score, `ERROR: la lectura histórica cambió de versión. ${guide}`).toBe(7);
      expect((await reloop.json("PUT", pace, { json: { valor: 3.1 } }))[0]).toBe(200);
      const after = await figures(path, 1);
      expect(after.seconds, `ERROR: la lectura histórica cambió de versión. ${guide}`).toBeCloseTo(before.words / 3.1);
      expect(
        (await figures(path, "now")).reading,
        `ERROR: la lectura histórica cambió de versión. ${guide}`,
      ).toBeNull();
      expect(after.reading, `ERROR: la lectura histórica cambió de versión. ${guide}`).toEqual(before.reading);
    } finally {
      await reloop.json("DELETE", pace);
    }
  });

  it("señala dos ritmos de evaluación aunque la duración use el mismo ritmo", async () => {
    const id = "20261229-390098";
    const path = `scripts/${id}`;
    const pace = "/api/preproduction/pace";
    const method = { rubric: "reglas-1", basis: audience("a") };
    await save(id);
    try {
      expect((await reloop.json("PUT", pace, { json: { valor: 2.7 } }))[0]).toBe(200);
      await read(id, { ...method, fingerprint: "lectura-al-ritmo-primero", pace: 2.7, score: 6 });
      await save(id, { cierre: "¿Vos cuál abrís?" });
      expect((await reloop.json("PUT", pace, { json: { valor: 3.1 } }))[0]).toBe(200);
      await read(id, { ...method, fingerprint: "lectura-al-ritmo-segundo", pace: 3.1, score: 8 });
      const [first, second] = await Promise.all([figures(path, 1), figures(path, 2)]);
      expect(
        compareScores(first.reading, second.reading),
        `ERROR: se restaron notas de ritmos distintos. POR QUÉ: el método de lectura cambió. CÓMO: revisá que el ritmo de cada dictamen llegue a compareScores desde version-figures.ts.`,
      ).toEqual({ comparable: false, reason: "pace" });
      expect(compareScores(second.reading, first.reading)).toEqual({ comparable: false, reason: "pace" });
      expect([first.reading, second.reading]).toMatchObject([{ pace: 2.7 }, { pace: 3.1 }]);
      expect(first.seconds).toBeCloseTo(first.words / 3.1);
      expect(second.seconds).toBeCloseTo(second.words / 3.1);
    } finally {
      await reloop.json("DELETE", pace);
    }
  });

  it("cuenta cada una sobre su texto, con el mismo ritmo", async () => {
    const id = "20261229-310000";
    await save(id);
    await save(id, { partes: [{ texto: "Compará la hora." }, { texto: "Quedate con la más nueva." }] });
    const [first, second] = [await figures(`scripts/${id}`, 1), await figures(`scripts/${id}`, 2)];
    expect([first.words, second.words]).toEqual([10, 15]);
    expect(first.seconds! / second.seconds!).toBeCloseTo(10 / 15);
    // nobody read them or checked them: that is not a zero
    expect([first.reading, first.signals]).toEqual([null, null]);
    expect(await figures(`scripts/${id}`, "now")).toEqual(second);
  });

  it("muestra la lectura y los avisos de esa versión, no los de otra", async () => {
    const id = "20261229-310100";
    const saved = await save(id);
    await read(id, { rubric: "reglas-1", basis: audience("a") });
    const [, { versions }] = await reloop.json<ScriptVerdicts>("GET", `${pathOf(id)}/verdicts`);
    const signal = {
      at: "B1",
      quote: "Compará la hora.",
      reason: "Se repite",
      effect: "Demora",
      alternative: "Sacala",
    };
    const [status] = await reloop.json("POST", `${pathOf(id)}/signals`, {
      json: { editado_base: saved.editado, versions: versions.map((version) => ({ ...version, signals: [signal] })) },
    });
    expect(status).toBe(200);
    await save(id, { cierre: "¿Vos cuál abrís?" });
    const [first, second] = [await figures(`scripts/${id}`, 1), await figures(`scripts/${id}`, 2)];
    expect(first).toMatchObject({
      reading: { decision: "rewrite", score: 7.4, rubric: "reglas-1", audience: "a".repeat(64) },
      signals: 1,
    });
    expect([second.reading, second.signals], `ERROR: heredó la evaluación de otra versión. ${guide}`).toEqual([
      null,
      null,
    ]);
  });

  it("de una idea cuenta solo las palabras", async () => {
    const [, idea] = await reloop.json<{ id: string }>("POST", "/api/ideas", {
      json: { title: "Planillas", body: "Dos planillas iguales." },
      headers: { "x-reloop-author": "claude" },
    });
    expect(await figures(`ideas/${idea.id}`, 1)).toEqual({ words: 3, seconds: null, reading: null, signals: null });
  });
});

const reading = (changes: Partial<FigureReading> = {}): FigureReading => ({
  at: "2026-12-29T10:00:00.000Z",
  decision: "rewrite",
  score: 7,
  rubric: "reglas-1",
  audience: "publico-1",
  pace: 2.7,
  ...changes,
});

describe("Dos evaluaciones", () => {
  it.each([
    ["las mismas reglas y el mismo público", reading({ score: 8.5 }), { comparable: true, difference: 1.5 }],
    ["un ritmo sin identificar", reading({ pace: null }), { comparable: false, reason: "unknownPace" }],
    ["otra rúbrica", reading({ rubric: "reglas-2" }), { comparable: false, reason: "rubric" }],
    ["una rúbrica sin identificar", reading({ rubric: null }), { comparable: false, reason: "rubric" }],
    ["otro público", reading({ audience: "publico-2" }), { comparable: false, reason: "audience" }],
    ["una sin nota", reading({ score: null }), { comparable: false, reason: "unscored" }],
    ["una sin leer", null, { comparable: false, reason: "unread" }],
  ])("con %s", (_name, other, expected) => {
    expect(compareScores(reading(), other), `ERROR: se comparó lo que no corresponde. ${guide}`).toEqual(expected);
  });

  it("sin rúbrica en ninguna de las dos no se comparan", () => {
    const unknown = reading({ rubric: null });
    expect(compareScores(unknown, unknown)).toEqual({ comparable: false, reason: "rubric" });
  });
});

it("conserva la lectura de cada público cuando las dos versiones tienen idéntica locución", async () => {
  const id = "20261229-143040";
  const path = "scripts/" + id;
  await save(id, { readingBasis: audience("a") });
  await read(id, { fingerprint: "prueba-a", basis: audience("a"), rubric: "Reglas-A", score: 5 });
  await save(id, { titulo: "Una repetición", readingBasis: audience("b") });
  const pending = await figures(path, 2);
  expect((await figures(path, "now")).reading).toBeNull();
  await read(id, { fingerprint: "prueba-b", basis: audience("b"), rubric: "Reglas-B", score: 9 });
  const first = await figures(path, 1);
  const second = await figures(path, 2);
  expect(pending.reading).toBeNull();
  expect(first.reading).toMatchObject({ score: 5, rubric: "Reglas-A" });
  expect(second.reading).toMatchObject({ score: 9, rubric: "Reglas-B" });
  expect(compareScores(first.reading, second.reading)).toEqual({ comparable: false, reason: "rubric" });
});

it.each([false, true])("ubica una lectura tardía por público aunque haya otro cierre después (%s)", async (changed) => {
  const id = changed ? "20261229-143043" : "20261229-143042";
  const path = "scripts/" + id;
  const saved = await save(id, { readingBasis: audience("a") });
  const uri = pathOf(id) + "/verdicts";
  const original = (await reloop.json<ScriptVerdicts>("GET", uri + "?draft=" + saved.draft!.id))[1];
  const versions = original.versions.map(({ opening, id: version }) => ({ opening, id: version }));
  await save(id, { titulo: "Otro título", readingBasis: audience("b") });
  if (changed) await save(id, { cierre: "Uno diferente.", readingBasis: audience("b") });
  await read(id, { fingerprint: "informe-tardio", basis: audience("a"), rubric: "Reglas-A", score: 5, versions });
  expect((await figures(path, 2)).reading).toBeNull();
  expect((await figures(path, "now")).reading).toBeNull();
  expect((await figures(path, 1)).reading?.score).toBe(5);
});
