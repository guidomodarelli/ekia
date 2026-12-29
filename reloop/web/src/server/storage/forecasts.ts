import { forOpening } from "../../comun/script-interest.ts";
/**
 * What was expected of each cut (`comun/forecasts.ts` says what it is): `forecasts/<video>.json`, the last one first.
 * Nothing here is replaced. The server, and not who writes, says whether the numbers were already known.
 */
import {
  forecastFields,
  forecastLimits,
  type ForecastNotes,
  heardOpening,
  type Forecast,
  type ForecastRisk,
  type Forecasts,
  type ForecastVersion,
  type ScriptCut,
} from "../../comun/forecasts.ts";
import { replaces } from "../../comun/outcomes.ts";
import { tooLong } from "../../comun/length-limits.ts";
import { momentsOf, type VideoMoments } from "../../comun/moments.ts";
import type { Publication } from "../../comun/production/catalog.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { isOut, publicationKey } from "../production/publication-state.ts";
import { readResults } from "./outcomes.ts";
import { hasCaptures } from "./outcome-captures.ts";
import type { Script } from "./preproduction.ts";
import { visibleText } from "./document-text.ts";
import { paceOf } from "./speaking-pace.ts";
import { contentId, listVerdicts, verdictsOf, versionsOf } from "./script-verdicts.ts";
import { getMeta, listObjects, type Transcription } from "./video-meta.ts";

const FORECASTS = "forecasts/";
export const forecastsKey = (vid: string) => `${FORECASTS}${vid}.json`;
const CONFLICT = "Alguien anotó otra previsión de este video. Volvé a abrirlo antes de guardar la tuya.";
const OLDER_VERSION = "El guion cambió. Volvé a elegir la apertura antes de anotar qué esperás.";

async function historyOf(env: Bindings, vid: string): Promise<Forecast[]> {
  return (await (await env.VIDEOS.get(forecastsKey(vid)))?.json<Forecast[]>()) ?? [];
}

async function publicationOf(env: Bindings, vid: string) {
  const [object, results, hasFiles] = await Promise.all([
    env.VIDEOS.get(publicationKey("video:" + vid)),
    readResults(env, vid),
    hasCaptures(env, vid),
  ]);
  const published = isOut(await object?.json<Publication>(), results[0]);
  return { published, known: results.length > 0 || hasFiles, results };
}

/** When a day is over everywhere, so that a measurement of the same day never counts as an earlier one. */
const dayIsOver = (day: string) => Date.parse(day) + 36 * 3_600_000;

/**
 * The forecasts of a video, without its numbers: whoever judges it afterwards does not see them here. Numbers told later
 * but read before a forecast show that it came afterwards. What was written is not touched.
 */
export async function readForecasts(env: Bindings, vid: string): Promise<Forecasts> {
  const [stored, { published, known, results }] = await Promise.all([historyOf(env, vid), publicationOf(env, vid)]);
  // a day written by mistake and corrected afterwards says nothing
  const standing = results.filter((item) => !results.some((later) => replaces(later, item)));
  const days = standing.flatMap(({ values }) => (values.capturedAt ? [dayIsOver(values.capturedAt)] : []));
  const firstRead = Math.min(...days);
  const history = stored.map((item) => ({
    ...item,
    retrospective: item.retrospective || firstRead < Date.parse(item.at),
  }));
  return { history, published, known };
}

function textOf(value: unknown, limit: number, name: string, missing: string): string {
  if (typeof value !== "string" || !value.trim()) return fail(400, missing);
  const problem = tooLong(value.trim(), limit, name);
  return problem ? fail(400, problem) : value.trim();
}

function riskOf(value: unknown): ForecastRisk | undefined {
  if (value === undefined) return undefined;
  const sent = isPlainObject(value) ? value : {};
  const missing = "Contá por qué puede perder gente ahí.";
  const reason = textOf(sent.reason, forecastLimits.reason, "El riesgo", missing);
  if (sent.quote === undefined) return { reason };
  return { reason, quote: textOf(sent.quote, forecastLimits.quote, "La frase de riesgo", "Falta la frase de riesgo.") };
}

const spokenIn = (tx: Transcription | null | undefined) =>
  tx?.status === "done" ? tx.text || tx.segments?.map((segment) => segment.t).join(" ") : undefined;

/**
 * Keeps what is expected of a video. The last one, sent again, answers itself; an earlier one is written again.
 *
 * @param confirmed leaves this version in the history of the script and says its number. Only for what is saved.
 * @throws a 409 when the script or the list changed meanwhile, a 400 when it does not say which version it is.
 */
export async function saveForecast(
  env: Bindings,
  vid: string,
  script: Script,
  confirmed: () => Promise<number>,
  sent: Record<string, unknown>,
): Promise<Forecast> {
  const hypothesis = textOf(
    sent.hypothesis,
    forecastLimits.hypothesis,
    "Lo que esperás",
    "Contá qué esperás que pase con este video.",
  );
  const risk = riskOf(sent.risk);
  const notes: ForecastNotes = {};
  for (const { key, label } of forecastFields) {
    if (sent[key] !== undefined)
      notes[key] = textOf(sent[key], forecastLimits.detail, label, `${label} necesita un texto.`);
  }
  const { seen } = sent;
  if (seen !== undefined && typeof seen !== "boolean") return fail(400, "Indicá si ya viste los números.");
  if (!Number.isFinite(sent.editado_base)) return fail(400, "Falta la versión guardada del guion.");
  if (Math.abs(Number(sent.editado_base) - script.editado) > 1e-3) return fail(409, OLDER_VERSION);
  // dated before looking for the numbers: one that says it knew none is older than any measurement
  const object = await env.VIDEOS.get(forecastsKey(vid));
  const at = new Date().toISOString();
  const [meta, file, { known }, { versions }, pace] = await Promise.all([
    getMeta(env, vid),
    env.VIDEOS.head(`v/${vid}`),
    publicationOf(env, vid),
    verdictsOf(env, script),
    paceOf(env, script),
  ]);
  if (!file) return fail(404, "Ese video todavía no terminó de subirse.");
  const hooks = [script.ganchos[0], ...(script.variantes ?? [])];
  const heard = heardOpening(
    spokenIn(meta?.tx),
    hooks.map((hook) => hook.dice),
  );
  const version = versions.find((item) => item.opening === (sent.opening ?? heard));
  if (!version)
    return fail(400, "No pude reconocer qué apertura del guion lleva este video. Elegila antes de guardar.");
  const hook = hooks[version.opening - 1]!;
  if (!notes.mechanism && hook.angulo) notes.mechanism = hook.angulo;
  const cut: Omit<ForecastVersion, "revision"> = {
    script: script.id,
    opening: version.opening,
    version: version.id,
    title: script.titulo,
    topic: script.idea ?? "",
    hook: hook.dice,
    ...(hook.angulo ? { angle: hook.angulo } : {}),
    lines: script.partes.map((part) => part.texto),
    closing: script.cierre,
    intent: script.intencion ?? "",
    format: script.forma ?? "",
    request: script.pedido?.tipo ?? "",
    ...(script.pedido?.tipo === "comenta" && script.pedido.palabra ? { keyword: script.pedido.palabra } : {}),
    ...(script.pedido?.tipo === "comenta" && script.pedido.que ? { offer: script.pedido.que } : {}),
    planned: script.segundos,
  };
  const history = object ? await object.json<Forecast[]>() : [];
  const idAt = (place: number) => contentId({ place, hypothesis, risk, cut, notes, heard, file: file.etag });
  const [last] = history;
  if (last && last.id === (await idAt(history.length - 1))) return last;
  if (!known && seen === undefined) return fail(400, "Indicá si ya viste los números de este video.");
  const { verdict } = version;
  const seconds = meta?.duration;
  const entry: Forecast = {
    id: await idAt(history.length),
    at,
    retrospective: known || seen === true,
    ...cut,
    ...notes,
    pace,
    revision: await confirmed(),
    hypothesis,
    ...(risk ? { risk } : {}),
    reading: verdict ? { decision: verdict.decision, score: verdict.score, at: verdict.at } : null,
    file: { etag: file.etag, bytes: file.size, ...(seconds ? { seconds } : {}) },
    heard,
  };
  const written = await env.VIDEOS.put(forecastsKey(vid), JSON.stringify([entry, ...history]), {
    onlyIf: object ? { etagMatches: object.etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
    customMetadata: { script: script.id },
  });
  return written ? entry : fail(409, CONFLICT);
}

/** What the reading of that day found in the version of a forecast. A later reading was not known then. */
async function foundBefore(env: Bindings, { script, version, reading, opening }: Forecast) {
  if (!reading) return;
  const verdicts = await listVerdicts(env, script);
  const verdict = verdicts.find(({ at, versions }) => at === reading.at && versions.some(({ id }) => id === version));
  if (!verdict) return;
  const matches = verdict.versions.filter(({ id }) => id === version);
  const original = (matches.length === 1 ? matches[0] : matches.find((item) => item.opening === opening))?.opening;
  if (!original) return;
  return {
    observations: verdict.observations.filter((item) => (item.opening ?? original) === original),
    interest: forOpening(verdict.interest ?? [], original, opening),
    blind: verdict.blind,
    expects: verdict.impressions[original]?.expects,
  };
}

/** The mark of a file that was uploaded over another one, with the numbers and the forecasts of the earlier one kept. */
export const REPLACES_ANOTHER = "replaces";

/** The texts of a forecast as somebody says them: a script keeps its `&` written with its name. */
const asRead = (forecast: Forecast): Forecast => ({
  ...forecast,
  hook: visibleText(forecast.hook),
  lines: forecast.lines.map(visibleText),
  closing: visibleText(forecast.closing),
});

/**
 * Where each phrase of the last forecast is heard in the file as it is now. It has no numbers: those belong to the
 * publication of this video, and another cut of the same script has its own.
 *
 * @param forecast the id of an earlier one, to read its phrases and its risks instead.
 */
export async function readMoments(env: Bindings, vid: string, forecast?: string): Promise<VideoMoments> {
  const [{ history }, meta, file] = await Promise.all([
    readForecasts(env, vid),
    getMeta(env, vid),
    env.VIDEOS.head(`v/${vid}`),
  ]);
  const last = forecast === undefined ? history[0] : history.find((item) => item.id === forecast);
  if (forecast !== undefined && !last) return fail(404, "Esa previsión no pertenece a este video.");
  const tx = meta?.tx;
  const stretches = tx?.segments ?? [];
  const seconds = meta?.duration ?? null;
  const transcript = stretches.length ? "done" : tx?.status === "working" ? "working" : "missing";
  const cutSince = file?.customMetadata?.[REPLACES_ANOTHER] ? file.uploaded.toISOString() : null;
  if (!last) return { forecast: null, moments: [], transcript, replaced: false, cutSince, seconds };
  const { id, at, retrospective, hypothesis, script, opening, version, revision } = last;
  const prior = await foundBefore(env, last);
  return {
    forecast: {
      id,
      at,
      retrospective,
      hypothesis,
      script,
      opening,
      version,
      revision,
      ...(prior ? { blind: prior.blind } : {}),
      ...(prior?.expects ? { expects: prior.expects } : {}),
    },
    ...(history.length > 1
      ? {
          choices: history.map((item) => ({
            id: item.id,
            at: item.at,
            revision: item.revision,
            opening: item.opening,
          })),
        }
      : {}),
    moments: momentsOf(asRead(last), prior?.observations ?? [], stretches, prior?.interest),
    transcript,
    replaced: file?.etag !== last.file.etag,
    cutSince,
    seconds,
  };
}

/** The cuts whose last forecast says they come from this script, the newest first. One in the trash is not shown. */
export async function cutsOf(env: Bindings, script: Script): Promise<ScriptCut[]> {
  const stored = await listObjects(env.VIDEOS, FORECASTS);
  const own = stored.filter((object) => object.customMetadata?.script === script.id);
  const versions = await versionsOf(script);
  const cuts = await Promise.all(
    own.map(async ({ key }): Promise<ScriptCut[]> => {
      const vid = key.slice(FORECASTS.length, -".json".length);
      const [meta, { history, published }] = await Promise.all([getMeta(env, vid), readForecasts(env, vid)]);
      const [last] = history;
      if (!meta || meta.trashedAt || !last) return [];
      const { opening, version, heard, retrospective, at } = last;
      const current = versions.some((known) => known.id === version);
      return [{ vid, title: meta.title, opening, current, heard, published, retrospective, at }];
    }),
  );
  // eslint-disable-next-line unicorn/no-array-sort -- a new array, and ES2022 has no toSorted
  return cuts.flat().sort((first, second) => (first.at < second.at ? 1 : -1));
}
