/**
 * Series: several reels connected by a topic, planned one per day (an objection of the clients per episode, a question,
 * a mistake, a step of a process). Each series is its own document of the bucket ({@link SERIES_PREFIX}); deleted ones
 * wait {@link SERIES_TRASH_DAYS} days in {@link SERIES_TRASH_PREFIX}. Plain text (the page shows it as text), instants
 * in ISO UTC with `Z`, an episode's date without time (`AAAA-MM-DD`).
 *
 * The link between an episode and its script is kept only on the script (`episodio_id`, `storage/preproduction.ts`):
 * the episode's state is read from its script, never saved apart.
 *
 * Two writers meet here, the page (`PATCH`, always with the `updatedAt` it had) and Claude (`POST` and `PUT` with
 * `tools/series.py`, optionally with it). A write that starts from an older `updatedAt` than the stored one is refused
 * with 409 (see {@link assertCurrent}); every save moves `updatedAt` strictly forward, so two saves in the same
 * millisecond still tell which one is older.
 */
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { SCRIPT_INTENTS, SCRIPT_SHAPES } from "./script-intent.ts";
import {
  MAX_EPISODES,
  MAX_EPISODE_TOPIC_LENGTH,
  MAX_SERIES_DESCRIPTION_LENGTH,
  MAX_SERIES_TITLE_LENGTH,
} from "./series-limits.ts";

export const SERIES_PREFIX = "series/items/";
export const SERIES_TRASH_PREFIX = "series/trash/";
/** Deleted series wait this long in the trash. */
export const SERIES_TRASH_DAYS = 7;
const SERIES_ID = /^[a-f0-9]{12}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MILLISECONDS_PER_DAY = 86_400_000;

export const MISSING_SERIES = "Esa serie no existe (¿la borraste?)";
const NOT_IN_TRASH = "Esa serie no está en la papelera";
const NOT_AN_OBJECT = 'Mandá la serie como un objeto JSON: {"title": "…", "episodes": [{"topic": "…"}]}.';
const MISSING_BASE =
  "Falta «baseUpdatedAt»: mandá el «updatedAt» de la serie que tenías, para no pisar un cambio más nuevo";
const CHANGED_MEANWHILE = "La serie cambió mientras la editabas (la guardó Claude u otra pestaña)";

/** One episode: stable id, topic, day (or "") and the intention and format (or "") from the scripts' lists. */
export interface Episode {
  id: string;
  topic: string;
  /** `AAAA-MM-DD`, or "" while it has no day. */
  date: string;
  /** A key of `SCRIPT_INTENTS`, or "". */
  intent: string;
  /** A key of `SCRIPT_SHAPES`, or "". */
  shape: string;
}

/** A series, as it is saved and as the API answers it. */
export interface Series {
  id: string;
  title: string;
  description: string;
  episodes: Episode[];
  createdAt: string;
  updatedAt: string;
  /** Only in the trash: when it was deleted. */
  deletedAt?: string;
}

/** What the page sends to `PATCH /api/series/:id`: what changed (the episodes whole) and the version it had. */
export interface SeriesChanges {
  title?: string;
  description?: string;
  episodes?: Partial<Episode>[];
  baseUpdatedAt: string;
}

/** What Claude sends to `POST /api/series` and `PUT /api/series/:id`: the whole series. */
export interface SeriesDraft {
  title: string;
  description?: string;
  episodes: Partial<Episode>[];
  /** Episodes with no date get one per day from this one (not saved). */
  startDate?: string;
  /** The `updatedAt` of the series Claude read: if it changed since, the save is refused with 409. */
  baseUpdatedAt?: string;
}

/** True for a series or episode id. */
export const isSeriesId = (id: string) => SERIES_ID.test(id);
/** A new series or episode id. */
export const newSeriesId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** «Un   texto\n largo» → «Un texto largo», cut at `max` ("" for anything that is not text). */
const oneLine = (text: unknown, max: number): string =>
  (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * A longer text: lines and blank lines stay, the spaces inside a line collapse.
 *
 * @throws a 400 when it is not text (absent and `null` are an empty one).
 */
const paragraphs = (text: unknown, max: number): string =>
  (typeof text === "string" ? text : text == null ? "" : fail(400, "«description» tiene que ser un texto"))
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

const isRealDay = (text: string): boolean => {
  const parts = DAY.exec(text);
  if (!parts) return false;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/** The day `days` after `day` (both `AAAA-MM-DD`). */
const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);

/** A wrong value as the error shows it: text as is, anything else as JSON (`series.py` says it the same way), cut at 40. */
const shown = (sent: unknown): string =>
  (typeof sent === "string" ? sent : (JSON.stringify(sent) ?? String(sent))).slice(0, 40);

const wrongDay = (field: string, sent: unknown) =>
  `${field} dice «${shown(sent)}», que no es una fecha válida; usá AAAA-MM-DD`;

/**
 * A field that takes one value of a list: absent, `null` and "" leave it empty.
 *
 * @throws a 400 that says the episode, the field and which values go.
 */
function listValue(sent: unknown, where: string, field: string, allowed: Record<string, string>): string {
  if (sent === undefined || sent === null || sent === "") return "";
  if (typeof sent !== "string" || !Object.hasOwn(allowed, sent))
    fail(
      400,
      `${where}: «${field}» dice «${shown(sent)}», que no es un valor válido; usá uno de estos: ${Object.keys(allowed).join(", ")}`,
    );
  return sent;
}

/**
 * The episodes that came, checked: each one keeps its id when it brought a valid one (and gets a new one otherwise),
 * and its day, intention and format must be valid or empty.
 *
 * @param sent the `episodes` of the body.
 * @param startDate the day of the first episode: the ones with no date get one per day from it, by position.
 * @param keepIds whether an episode keeps the id it brings. A new series never does: its episodes get ids of their own,
 *   so no two series share an episode (and a script links to exactly one).
 * @throws a 400 that says which episode and what is wrong.
 */
function cleanEpisodes(sent: unknown, startDate: string, keepIds: boolean): Episode[] {
  if (!Array.isArray(sent)) fail(400, "«episodes» tiene que ser una lista de episodios");
  if (!sent.length) fail(400, "La serie necesita al menos un episodio");
  if (sent.length > MAX_EPISODES)
    fail(
      400,
      `La serie tiene ${sent.length} episodios: se admiten hasta ${MAX_EPISODES} episodios, partila en dos series`,
    );
  const seenAt = new Map<string, number>();
  return sent.map((entry: unknown, index) => {
    const position = index + 1;
    const where = `El episodio ${position}`;
    if (!isPlainObject(entry))
      fail(400, `${where} tiene que ser un objeto con «topic» (y, si querés, date, intent y shape)`);
    const topic = oneLine(entry.topic, MAX_EPISODE_TOPIC_LENGTH);
    if (!topic) fail(400, `${where}: «topic» es obligatorio (de qué trata el episodio, en una frase)`);
    let id = newSeriesId();
    if (keepIds && entry.id !== undefined && entry.id !== null && entry.id !== "") {
      if (typeof entry.id !== "string" || !isSeriesId(entry.id))
        fail(
          400,
          `${where}: «id» dice «${shown(entry.id)}», que no es un id de episodio (usá el que devuelve «series.py show --json» o no lo mandes)`,
        );
      const first = seenAt.get(entry.id);
      if (first !== undefined) fail(400, `Los episodios ${first} y ${position} tienen el mismo id`);
      seenAt.set(entry.id, position);
      id = entry.id;
    }
    let date = "";
    if (entry.date !== undefined && entry.date !== null && entry.date !== "") {
      if (typeof entry.date !== "string" || !isRealDay(entry.date))
        fail(400, `${where}: ${wrongDay("«date»", entry.date)}`);
      date = entry.date;
    } else if (startDate) date = addDays(startDate, index);
    return {
      id,
      topic,
      date,
      intent: listValue(entry.intent, where, "intent", SCRIPT_INTENTS),
      shape: listValue(entry.shape, where, "shape", SCRIPT_SHAPES),
    };
  });
}

/** The title: required, one line. @throws a 400 when it is empty. */
function cleanTitle(sent: unknown): string {
  const title = oneLine(sent, MAX_SERIES_TITLE_LENGTH);
  if (!title) fail(400, "«title» es obligatorio (el nombre de la serie, en pocas palabras)");
  return title;
}

/** `startDate`: absent is none. @throws a 400 when it is not a real day. */
function cleanStartDate(sent: unknown): string {
  if (sent === undefined || sent === null || sent === "") return "";
  if (typeof sent !== "string" || !isRealDay(sent)) fail(400, wrongDay("«startDate»", sent));
  return sent;
}

/** The body as an object. @throws a 400 when it is not one. */
function bodyObject(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) fail(400, NOT_AN_OBJECT);
  return body;
}

/**
 * The next `updatedAt`: now, or the millisecond after the stored one when the clock has not moved (two saves in the
 * same millisecond must still tell which one is older).
 */
function nextUpdatedAt(now: string, previous: string | undefined): string {
  if (!previous || now > previous) return now;
  return new Date(Date.parse(previous) + 1).toISOString();
}

/**
 * A new series from what Claude sent.
 *
 * @param body the parsed body.
 * @param id its new id.
 * @param keepEpisodeIds whether the episodes keep the ids they bring (only when replacing a series; a new one gives its own).
 * @param now the current instant (ISO UTC).
 * @throws a 400 that says what is wrong.
 */
export function newSeries(body: unknown, id: string, now: string, keepEpisodeIds = false): Series {
  const sent = bodyObject(body);
  return {
    id,
    title: cleanTitle(sent.title),
    description: paragraphs(sent.description, MAX_SERIES_DESCRIPTION_LENGTH),
    episodes: cleanEpisodes(sent.episodes, cleanStartDate(sent.startDate), keepEpisodeIds),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * The series Claude sent in place of the stored one (the same id and creation).
 *
 * @throws a 400 that says what is wrong, or the 409 of {@link assertCurrent} when it starts from an older version.
 */
export function replacedSeries(existing: Series, body: unknown, now: string): Series {
  const sent = bodyObject(body);
  assertCurrent(existing, sent.baseUpdatedAt, false);
  const replaced = newSeries(sent, existing.id, now, true);
  return { ...replaced, createdAt: existing.createdAt, updatedAt: nextUpdatedAt(now, existing.updatedAt) };
}

/**
 * The stored series with what the page changed: only the fields it sends (the episodes, whole).
 *
 * @throws a 400 for a wrong value or no `baseUpdatedAt`, or the 409 of {@link assertCurrent}.
 */
export function editedSeries(existing: Series, body: unknown, now: string): Series {
  const sent = bodyObject(body);
  assertCurrent(existing, sent.baseUpdatedAt, true);
  return {
    ...existing,
    ...(sent.title !== undefined ? { title: cleanTitle(sent.title) } : {}),
    ...(sent.description !== undefined
      ? { description: paragraphs(sent.description, MAX_SERIES_DESCRIPTION_LENGTH) }
      : {}),
    ...(sent.episodes !== undefined ? { episodes: cleanEpisodes(sent.episodes, "", true) } : {}),
    updatedAt: nextUpdatedAt(now, existing.updatedAt),
  };
}

/**
 * Stops a save that starts from an older version than the stored one.
 *
 * @param existing the stored series.
 * @param base the `updatedAt` the writer had.
 * @param required whether a missing one is an error (the page always sends it).
 * @throws a 400 for a missing or malformed base, or a 409 with `{conflict: true, series}` when the series changed.
 */
function assertCurrent(existing: Series, base: unknown, required: boolean): void {
  if (base === undefined || base === null) {
    if (required) fail(400, MISSING_BASE);
    return;
  }
  if (typeof base !== "string") fail(400, "«baseUpdatedAt» tiene que ser el «updatedAt» de la serie, como texto");
  if (base !== existing.updatedAt) fail(409, CHANGED_MEANWHILE, { conflict: true, series: existing });
}

const seriesKey = (id: string) => `${SERIES_PREFIX}${id}.json`;
const trashKey = (id: string) => `${SERIES_TRASH_PREFIX}${id}.json`;
const jsonHeaders = { httpMetadata: { contentType: "application/json" } };

/** A document of the bucket, or null. A live series marked as deleted (`deletedAt`, see {@link trashSeries}) is not there. */
async function readDocument(env: Bindings, key: string): Promise<Series | null> {
  const stored = await env.VIDEOS.get(key);
  if (!stored) return null;
  const document = await stored.json<Series>();
  return key.startsWith(SERIES_PREFIX) && document.deletedAt ? null : document;
}

async function listDocuments(env: Bindings, prefix: string): Promise<Series[]> {
  const documents: Series[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix, ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) {
      const document = await readDocument(env, object.key);
      if (document) documents.push(document);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return documents;
}

/** The series in the order the page shows them: the newest first. */
export const newestSeriesFirst = (series: Series[]): Series[] =>
  [...series].sort((first, second) => second.createdAt.localeCompare(first.createdAt));

/** Every series that is not in the trash, newest first. */
export async function readAllSeries(env: Bindings): Promise<Series[]> {
  return newestSeriesFirst(await listDocuments(env, SERIES_PREFIX));
}

/** The series with that id, or null. */
export const readSeries = (env: Bindings, id: string): Promise<Series | null> => readDocument(env, seriesKey(id));

/** The live series of this id when it is marked as deleted (a delete that stopped before finishing), or null. */
async function readMarkedSeries(env: Bindings, id: string): Promise<Series | null> {
  const stored = await env.VIDEOS.get(seriesKey(id));
  const series = stored ? await stored.json<Series>() : null;
  return series?.deletedAt ? series : null;
}

/** Saves a series. */
export const writeSeries = (env: Bindings, series: Series): Promise<unknown> =>
  env.VIDEOS.put(seriesKey(series.id), JSON.stringify(series), jsonHeaders);

/** How many times a save that another one crossed reads the series again before giving up. */
const EDIT_ATTEMPTS = 12;

/**
 * Changes a stored series without ever overwriting a save that came in after the read: the put only goes through if the
 * series is still the version that was read (`etagMatches`). If it crossed with another save or a delete, it reads again
 * and evaluates the change on what is there now: an older base answers the 409 with the current series, a series that
 * is gone the 404 (it is never created again).
 *
 * `change` may run more than once: it must not read the request body nor have effects outside the series.
 *
 * @param change the stored series → the changed one (it throws the 400 or 409 of a wrong change).
 * @returns the saved series.
 * @throws the 404 of a missing series, what `change` threw, or an Error after {@link EDIT_ATTEMPTS} crossed attempts.
 */
export async function editSeries(env: Bindings, id: string, change: (existing: Series) => Series): Promise<Series> {
  const key = seriesKey(id);
  for (let attempt = 0; attempt < EDIT_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    const existing = stored ? await stored.json<Series>() : null;
    if (!stored || !existing || existing.deletedAt) fail(404, MISSING_SERIES);
    const changed = change(existing);
    const written = await env.VIDEOS.put(key, JSON.stringify(changed), {
      ...jsonHeaders,
      onlyIf: { etagMatches: stored.etag },
    });
    if (written) return changed;
    await new Promise((wake) => setTimeout(wake, 5 + Math.random() * 20 * (attempt + 1)));
  }
  throw new Error(
    `editSeries: no se pudo guardar ${key} después de ${EDIT_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/**
 * Moves a series to the trash with every edit that was answered before, and empties what has been there for more than
 * {@link SERIES_TRASH_DAYS} days. In this order:
 *
 * 1. The live series is marked with `deletedAt` by a put that only goes through if it is still the version that was
 *    read (`etagMatches`). It is the commit: from here no edit goes through, every reader sees it as gone, and only the
 *    delete that made the mark goes on. If an edit crossed, it reads again; if another delete won, it answers 404.
 * 2. The marked version is copied to the trash. If the process stops before, the only copy is the marked series and
 *    {@link restoreSeries} takes it from there.
 * 3. The marked series is removed.
 *
 * @throws the 404 of a missing (or already deleted) series, or an Error after {@link EDIT_ATTEMPTS} crossed attempts.
 */
export async function trashSeries(env: Bindings, id: string, now: string): Promise<void> {
  const key = seriesKey(id);
  for (let attempt = 0; attempt < EDIT_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    const series = stored ? await stored.json<Series>() : null;
    if (!stored || !series || series.deletedAt) fail(404, MISSING_SERIES);
    const deleted = JSON.stringify({ ...series, deletedAt: now });
    const marked = await env.VIDEOS.put(key, deleted, { ...jsonHeaders, onlyIf: { etagMatches: stored.etag } });
    if (marked) {
      await env.VIDEOS.put(trashKey(id), deleted, jsonHeaders);
      await env.VIDEOS.delete(key);
      const limit = new Date(Date.parse(now) - SERIES_TRASH_DAYS * MILLISECONDS_PER_DAY).toISOString();
      for (const old of await listDocuments(env, SERIES_TRASH_PREFIX))
        if ((old.deletedAt ?? "") < limit) await env.VIDEOS.delete(trashKey(old.id));
      return;
    }
    await new Promise((wake) => setTimeout(wake, 5 + Math.random() * 20 * (attempt + 1)));
  }
  throw new Error(
    `trashSeries: no se pudo borrar ${key} después de ${EDIT_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/**
 * Brings a series back from the trash, as it was.
 *
 * @throws a 404 when it is not in the trash and a 409 when a live series already has its id.
 */
export async function restoreSeries(env: Bindings, id: string): Promise<Series> {
  // the copy of the trash, or the marked series if the delete stopped before copying it (the same version)
  const trashed = (await readDocument(env, trashKey(id))) ?? (await readMarkedSeries(env, id));
  if (!trashed) fail(404, NOT_IN_TRASH);
  if (await readSeries(env, id)) fail(409, "Ya hay otra serie con ese id: no se pisa");
  const series: Series = { ...trashed };
  delete series.deletedAt;
  await writeSeries(env, series);
  await env.VIDEOS.delete(trashKey(id));
  return series;
}

/** Whether some series has an episode with this id (a script says it comes from one). */
export async function episodeExists(env: Bindings, episodeId: string): Promise<boolean> {
  return (await readAllSeries(env)).some((series) => series.episodes.some((episode) => episode.id === episodeId));
}
