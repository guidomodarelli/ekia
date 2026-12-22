/**
 * What the Series page works out before it shows or sends anything: how the episodes reorder (the days stay in their
 * places), the day a new episode gets, the scripts an episode has, the request copied for Claude's chat and the idea an
 * episode brings to Guiones' composer. The values of an episode's intention and format are the scripts' own
 * (`../preproduction/script-intent-model.ts`).
 */
import { MAX_EPISODES } from "../../../server/storage/series-limits.ts";
import { SCRIPT_INTENTS, SCRIPT_SHAPES } from "../../../server/storage/script-intent.ts";
import type { Episode, Series } from "../../api/queries/series.ts";

/** How many episodes the request can ask for (the server takes up to {@link MAX_EPISODES}) and the one it starts with. */
export const EPISODE_COUNTS = { min: 1, max: MAX_EPISODES, default: 7 } as const;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MILLISECONDS_PER_DAY = 86_400_000;

/** The instant of a real day (`AAAA-MM-DD`, at midnight UTC), or null for text that is not one. */
function utcOfDay(day: string): number | null {
  const parts = DAY.exec(day);
  if (!parts) return null;
  const [year, month, dayOfMonth] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const instant = Date.UTC(year, month - 1, dayOfMonth);
  const date = new Date(instant);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === dayOfMonth
    ? instant
    : null;
}

/**
 * Moves an episode to another place. Each day stays where it was: reordering changes which topic goes on which day,
 * never the calendar.
 *
 * @param episodes the episodes in order.
 * @param from the place of the one that moves.
 * @param to the place it goes to.
 * @returns the new list (the same episodes when a place does not exist or does not change).
 */
export function moveEpisode(episodes: readonly Episode[], from: number, to: number): Episode[] {
  const exists = (place: number) => Number.isInteger(place) && place >= 0 && place < episodes.length;
  if (!exists(from) || !exists(to) || from === to) return [...episodes];
  const reordered = [...episodes];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved!);
  return reordered.map((episode, place) => ({ ...episode, date: episodes[place]!.date }));
}

/**
 * The day a new episode gets: the one after the latest day the series has (a day changed by hand may not be the last
 * episode's).
 *
 * @param episodes the episodes in order.
 * @returns `AAAA-MM-DD`, or "" when no episode has a day.
 */
export function nextEpisodeDate(episodes: readonly Episode[]): string {
  const days = episodes.map((episode) => utcOfDay(episode.date)).filter((instant) => instant !== null);
  if (!days.length) return "";
  return new Date(Math.max(...days) + MILLISECONDS_PER_DAY).toISOString().slice(0, 10);
}

/** The short weekday of a day («jue»), or "" when it is not a day. */
export function weekdayOf(day: string): string {
  const instant = utcOfDay(day);
  return instant === null
    ? ""
    : new Date(instant).toLocaleDateString("es-AR", { weekday: "short", timeZone: "UTC" }).replace(".", "");
}

/** The scripts that say they come from the episode, in the order they were given. */
export const episodeScripts = <Script extends { episodio_id?: string | undefined }>(
  episodeId: string,
  scripts: readonly Script[],
): Script[] => scripts.filter((script) => script.episodio_id === episodeId);

/** What the person asks Claude for: the topic, how many episodes and, optionally, the day the first one is published. */
export interface SeriesRequestInput {
  topic: string;
  count: number;
  /** `AAAA-MM-DD`, or "" for no calendar. */
  startDate: string;
}

/**
 * The request copied for Claude's chat. It is all Claude has (no skill here): what the series is, where and how to save
 * it with `tools/series.py`, the values that go in each field, and that the person corrects what Claude proposes.
 *
 * @param input what the person wrote.
 * @returns the text.
 */
export function seriesRequest({ topic, count, startDate }: SeriesRequestInput): string {
  const intents = Object.keys(SCRIPT_INTENTS).join(" | ");
  const shapes = Object.keys(SCRIPT_SHAPES).join(" | ");
  return [
    `Armame una serie de ${count} episodios sobre: ${topic.trim()}`,
    "Es para publicar un reel por día, uno por episodio: cada episodio se entiende solo, aunque sea parte de la serie." +
      (startDate
        ? ` Un episodio por día desde el ${startDate} (poné "startDate": "${startDate}" en el serie.json y Reloop reparte los días).`
        : ""),
    "Guardala con tools/series.py: escribí un serie.json y corré «python series.py save serie.json». Lleva:\n" +
      `{"title": "nombre corto de la serie", "description": "de qué va, en una frase", ${startDate ? `"startDate": "${startDate}", ` : ""}"episodes": [{"topic": "de qué trata el episodio, en una frase", "intent": "…", "shape": "…"}]}`,
    `Proponé una intención y un formato para cada episodio (la persona los corrige en la página Series): "intent" es ${intents}; "shape" es ${shapes}. Cualquier formato va con cualquier intención.`,
    'Si la persona tiene una meta para la serie («Conseguir 10 clientes»), sumá "goal" con sus palabras y, si dijo hasta cuándo, "deadline": "AAAA-MM-DD". Si no la contó, no la inventes.',
    "No inventes datos, casos ni resultados de la persona: si un formato los necesita, dejá el tema general y preguntale. Cuando la guardes, decime en una línea qué serie quedó y con qué idea de intención y formato.",
  ].join("\n\n");
}

/** The goal of the series for Claude, or "" when it has none. */
function goalSentence({ goal, deadline }: Series): string {
  if (!goal) return "";
  return ` La meta de la serie es: ${goal}${deadline ? ` (hasta el ${deadline})` : ""}.`;
}

/**
 * The idea an episode brings to Guiones' composer: its topic and where it stands in the series.
 *
 * @param series the series the episode is in.
 * @param episode the episode.
 * @returns the text for the composer (only the topic when the episode is not in that series).
 */
export function episodeAsScriptIdea(series: Series, episode: Episode): string {
  const place = series.episodes.findIndex((one) => one.id === episode.id);
  if (place < 0) return episode.topic;
  return `${episode.topic}\n\nEs el episodio ${place + 1} de ${series.episodes.length} de la serie «${series.title}», y se entiende solo, aunque sea parte de la serie.${goalSentence(series)}`;
}

/**
 * The list with `saved` in place of the series that has its id, unless the list already has a newer version of it (an
 * answer that arrives late never goes over a newer one).
 *
 * @param list the series the page has.
 * @param saved a series as Reloop answered it.
 * @returns the list to keep.
 */
export function mergeSeries(list: readonly Series[], saved: Series): Series[] {
  return list.map((one) => (one.id === saved.id && one.updatedAt <= saved.updatedAt ? saved : one));
}
