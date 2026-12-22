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
 * with 409 (see {@link assertCurrentVersion}); every save moves `updatedAt` strictly forward, so two saves in the same
 * millisecond still tell which one is older.
 */
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { listValue, nextUpdatedAt, oneLine, paragraphs, shown, withinLimit } from "./document-text.ts";
import { SCRIPT_INTENTS, SCRIPT_SHAPES } from "./script-intent.ts";
import {
  MAX_EPISODES,
  MAX_EPISODE_TOPIC_LENGTH,
  MAX_SERIES_DESCRIPTION_LENGTH,
  MAX_SERIES_GOAL_LENGTH,
  MAX_SERIES_TITLE_LENGTH,
} from "./series-limits.ts";
import { assertCurrentVersion, createDocumentStore } from "./versioned-documents.ts";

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
  /** What the series is after («Conseguir 10 clientes»), or "". Missing in a series saved before it. */
  goal?: string;
  /** The day the goal ends (`AAAA-MM-DD`), or "". Missing in a series saved before it. */
  deadline?: string;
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
  goal?: string;
  deadline?: string;
  episodes?: Partial<Episode>[];
  baseUpdatedAt: string;
}

/** What Claude sends to `POST /api/series` and `PUT /api/series/:id`: the whole series. */
export interface SeriesDraft {
  title: string;
  description?: string;
  goal?: string;
  deadline?: string;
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

const wrongDay = (field: string, sent: unknown) =>
  `${field} dice «${shown(sent)}», que no es una fecha válida; usá AAAA-MM-DD`;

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
    const topic = withinLimit(oneLine(entry.topic), MAX_EPISODE_TOPIC_LENGTH, `${where}: el tema`);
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

/** The title: required, one line. @throws a 400 when it is empty or too long. */
function cleanTitle(sent: unknown): string {
  const title = withinLimit(oneLine(sent), MAX_SERIES_TITLE_LENGTH, "El título");
  if (!title) fail(400, "«title» es obligatorio (el nombre de la serie, en pocas palabras)");
  return title;
}

/** The description: optional, with its lines. @throws a 400 when it is not text or is too long. */
const cleanDescription = (sent: unknown): string =>
  withinLimit(paragraphs(sent, "description"), MAX_SERIES_DESCRIPTION_LENGTH, "La descripción");

/** The goal: optional, one line. @throws a 400 when it is not text or is too long. */
function cleanGoal(sent: unknown): string {
  if (sent === undefined || sent === null) return "";
  if (typeof sent !== "string") fail(400, "«goal» tiene que ser un texto");
  return withinLimit(oneLine(sent), MAX_SERIES_GOAL_LENGTH, "La meta");
}

/** A day of the series (`startDate`, `deadline`): absent is none. @throws a 400 when it is not a real day. */
function cleanDay(sent: unknown, field: string): string {
  if (sent === undefined || sent === null || sent === "") return "";
  if (typeof sent !== "string" || !isRealDay(sent)) fail(400, wrongDay(field, sent));
  return sent;
}

/** The body as an object. @throws a 400 when it is not one. */
function bodyObject(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) fail(400, NOT_AN_OBJECT);
  return body;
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
    description: cleanDescription(sent.description),
    goal: cleanGoal(sent.goal),
    deadline: cleanDay(sent.deadline, "«deadline»"),
    episodes: cleanEpisodes(sent.episodes, cleanDay(sent.startDate, "«startDate»"), keepEpisodeIds),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * The series Claude sent in place of the stored one (the same id and creation).
 *
 * @throws a 400 that says what is wrong, or the 409 of {@link assertCurrentVersion} when it starts from an older version.
 */
export function replacedSeries(existing: Series, body: unknown, now: string): Series {
  const sent = bodyObject(body);
  assertCurrentVersion(existing, sent.baseUpdatedAt, false, VERSION_WORDS);
  const replaced = newSeries(sent, existing.id, now, true);
  return { ...replaced, createdAt: existing.createdAt, updatedAt: nextUpdatedAt(now, existing.updatedAt) };
}

/**
 * The stored series with what the page changed: only the fields it sends (the episodes, whole).
 *
 * @throws a 400 for a wrong value or no `baseUpdatedAt`, or the 409 of {@link assertCurrentVersion}.
 */
export function editedSeries(existing: Series, body: unknown, now: string): Series {
  const sent = bodyObject(body);
  assertCurrentVersion(existing, sent.baseUpdatedAt, true, VERSION_WORDS);
  return {
    ...existing,
    ...(sent.title !== undefined ? { title: cleanTitle(sent.title) } : {}),
    ...(sent.description !== undefined ? { description: cleanDescription(sent.description) } : {}),
    ...(sent.goal !== undefined ? { goal: cleanGoal(sent.goal) } : {}),
    ...(sent.deadline !== undefined ? { deadline: cleanDay(sent.deadline, "«deadline»") } : {}),
    ...(sent.episodes !== undefined ? { episodes: cleanEpisodes(sent.episodes, "", true) } : {}),
    updatedAt: nextUpdatedAt(now, existing.updatedAt),
  };
}

/** How a series names itself when a save starts from an older version (see {@link assertCurrentVersion}). */
const VERSION_WORDS = {
  ofTheDocument: "de la serie",
  changedMeanwhile: CHANGED_MEANWHILE,
  conflictKey: "series",
} as const;

const store = createDocumentStore<Series>({
  logName: { edit: "editSeries", trash: "trashSeries" },
  prefix: SERIES_PREFIX,
  trashPrefix: SERIES_TRASH_PREFIX,
  trashDays: SERIES_TRASH_DAYS,
  missingMessage: MISSING_SERIES,
  notInTrashMessage: NOT_IN_TRASH,
  idInUseMessage: "Ya hay otra serie con ese id: no se pisa",
});

/** The series in the order the page shows them: the newest first. */
export const newestSeriesFirst = (series: Series[]): Series[] =>
  [...series].sort((first, second) => second.createdAt.localeCompare(first.createdAt));

/** Every series that is not in the trash, newest first. */
export async function readAllSeries(env: Bindings): Promise<Series[]> {
  return newestSeriesFirst(await store.readAll(env));
}

/** The series with that id, or null. A live series marked as deleted is not there. */
export const readSeries = store.read;

/** Saves a series. */
export const writeSeries = store.write;

/**
 * Changes a stored series without ever overwriting a save that came in after the read (see `DocumentStore.edit`): an
 * older base answers the 409 with the current series, a series that is gone the 404 (it is never created again).
 *
 * @param change the stored series → the changed one (it throws the 400 or 409 of a wrong change); it may run more than once.
 * @returns the saved series.
 */
export const editSeries = store.edit;

/** Moves a series to the trash (7 days) and empties what has been there longer (see `DocumentStore.trash`). */
export const trashSeries = store.trash;

/** Brings a series back from the trash, as it was (a 404 when it is not there, a 409 over a live one with its id). */
export const restoreSeries = store.restore;

/** Whether some series has an episode with this id (a script says it comes from one). */
export async function episodeExists(env: Bindings, episodeId: string): Promise<boolean> {
  return (await readAllSeries(env)).some((series) => series.episodes.some((episode) => episode.id === episodeId));
}
