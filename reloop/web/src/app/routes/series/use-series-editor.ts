/**
 * The state of one series on the page while the person corrects it, with Reloop and Claude saving the same series: the
 * shared editor of a versioned document (`../../lib/use-versioned-editor.ts`) with the series' own words. A save that
 * Reloop refuses keeps what the person wrote on screen, says why and sends it again when it is corrected.
 */
import type { RefObject } from "react";
import type { Episode, Series, SeriesChanges } from "../../api/queries/series.ts";
import { useVersionedEditor, type EditorWords } from "../../lib/use-versioned-editor.ts";

/** What the person edits of a series (the rest is Reloop's). */
export interface SeriesDraft {
  title: string;
  description: string;
  goal: string;
  deadline: string;
  episodes: Episode[];
}

/** What the page sends for one save: the fields that changed (the episodes whole). */
export type SeriesEdit = Partial<SeriesDraft>;

const SERIES_WORDS: EditorWords = {
  conflict:
    "Mientras editabas, la serie cambió (la guardó Claude u otra pestaña). Te muestro la de ahora: volvé a hacer tu cambio.",
  discardedText: "Tu texto sin guardar se descartó porque la serie cambió: mirá la de ahora y volvé a escribirlo.",
  droppedChange: "Lo que cambiaste después tampoco se guardó: mirá cómo quedó la serie y volvé a hacerlo.",
  logName: "series",
};

const draftOf = (series: Series): SeriesDraft => ({
  title: series.title,
  description: series.description,
  goal: series.goal ?? "",
  deadline: series.deadline ?? "",
  episodes: series.episodes,
});

/** What {@link useSeriesEditor} needs from the page. */
export interface SeriesEditorOptions {
  /** The series as the page's list has it now. */
  series: Series;
  /** Sends one save (`PATCH`); a refusal is thrown as the ApiError of the call. */
  send: (id: string, changes: SeriesChanges) => Promise<Series>;
  /** Asks Reloop for the series as it is now (after a 409). */
  fetchCurrent: (id: string) => Promise<Series>;
  /** A series came from Reloop (a save, or the current one after a 409): the page's list takes it. */
  onSeries: (series: Series) => void;
  /** The series' section: a refresh waits while a text box in it is being typed in. */
  sectionRef: RefObject<HTMLElement | null>;
}

/**
 * The editor of one series.
 *
 * @param options the series and how to talk to Reloop.
 * @returns what is on screen, how to type and how to save a change.
 */
export function useSeriesEditor({ series, send, fetchCurrent, onSeries, sectionRef }: SeriesEditorOptions) {
  return useVersionedEditor<Series, SeriesDraft>({
    document: series,
    draftOf,
    send,
    fetchCurrent,
    onDocument: onSeries,
    sectionRef,
    words: SERIES_WORDS,
  });
}
