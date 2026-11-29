/**
 * The library's choices in the browser, with the old page's keys: the order the video page follows with «Siguiente»
 * (`felia_recorrido`, in both storages), squares or list (`felia_vista`) and the list's order (`felia_vista_orden`,
 * `{k, d}`). The copy of the last visit lives in `api/queries/library-local-copy.ts`.
 */
import { readStoredJson, writeStoredText } from "../../api/queries/library-local-copy.ts";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { DEFAULT_LIST_SORT, LIST_COLUMNS, type ListSort } from "./library-model.ts";

const BROWSE_ORDER_KEY = "felia_recorrido";
const VIEW_MODE_KEY = "felia_vista";
const LIST_SORT_KEY = "felia_vista_orden";

/** How the videos are shown: thumbnails or Finder-like rows. */
export type ViewMode = "cuadros" | "lista";

/** Saves the order of the list a video is opened from, for the video page's «Siguiente». */
export function saveBrowseOrder(videos: readonly LibraryVideo[]): void {
  const order = JSON.stringify(videos.map((video) => video.vid));
  writeStoredText(sessionStorage, BROWSE_ORDER_KEY, order);
  writeStoredText(localStorage, BROWSE_ORDER_KEY, order);
}

/** Squares or list, as the person left it (squares by default). */
export function readViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === "lista" ? "lista" : "cuadros";
  } catch (readError) {
    console.warn("library-storage:readViewMode no pudo leer felia_vista", readError);
    return "cuadros";
  }
}

/** Remembers squares or list in this browser. */
export function writeViewMode(mode: ViewMode): void {
  writeStoredText(localStorage, VIEW_MODE_KEY, mode);
}

/** The list's order, as the person left it, or the usual one (date, newest first). */
export function readListSort(): ListSort {
  const saved = readStoredJson(localStorage, LIST_SORT_KEY) as { k?: unknown; d?: unknown } | null;
  const column = LIST_COLUMNS.find((item) => item.column === saved?.k)?.column;
  if (!column || (saved?.d !== 1 && saved?.d !== -1)) return DEFAULT_LIST_SORT;
  return { column, direction: saved.d };
}

/** Remembers the list's order. */
export function writeListSort(sort: ListSort): void {
  writeStoredText(localStorage, LIST_SORT_KEY, JSON.stringify({ k: sort.column, d: sort.direction }));
}
