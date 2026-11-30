/**
 * «Anterior · N de M · Siguiente»: the videos the owner goes through without going back to the library. The list is the
 * one opened from the library (`folder_sequence`) or, after a direct link, the videos in the same folder in the
 * library's order.
 */

/** Where the library leaves the list it opened the video from. */
export const SEQUENCE_STORAGE_KEY = "folder_sequence";
/** The library's cached list (`{ all: rows }`), to avoid asking Reloop again. */
export const LIBRARY_CACHE_KEY = "library_cache";

/** A library row (`GET /api/videos`): only the fields the order uses. */
export interface LibraryRow {
  vid: string;
  title?: string;
  folder?: string | null;
  created?: string;
  pinnedAt?: string | null;
}

/** A storage the page can read (sessionStorage, localStorage). */
export interface StorageReader {
  getItem(key: string): string | null;
}

/**
 * The list the person opened the video from, if it has this video.
 *
 * @param vid this video.
 * @param storages where to look, in order (sessionStorage, then localStorage).
 * @returns the video ids, or `null`.
 */
export function savedSequence(vid: string, storages: readonly StorageReader[]): string[] | null {
  for (const storage of storages) {
    try {
      const list: unknown = JSON.parse(storage.getItem(SEQUENCE_STORAGE_KEY) ?? "null");
      if (Array.isArray(list) && list.includes(vid)) return list.map(String);
    } catch (readError) {
      console.warn(`video-page:savedSequence no pudo leer ${SEQUENCE_STORAGE_KEY}`, readError);
    }
  }
  return null;
}

/** Newest first, comparing ISO dates as text (they sort the same). */
const newestFirst = (first: string, second: string): number => (first < second ? 1 : first > second ? -1 : 0);

/**
 * The videos in the same folder as this one, in the library's order: pinned first (the newest pin first), then from
 * the newest to the oldest.
 *
 * @param rows the library's rows.
 * @param vid this video.
 * @returns the video ids, or `null` when this video is not in the rows.
 */
export function folderSequence(rows: readonly LibraryRow[], vid: string): string[] | null {
  const current = rows.find((row) => row.vid === vid);
  if (!current) return null;
  const sameFolder = rows.filter((row) => (row.folder ?? null) === (current.folder ?? null));
  const pinned = sameFolder.filter((row) => row.pinnedAt);
  const rest = sameFolder.filter((row) => !row.pinnedAt);
  // toSorted is ES2023 and tsconfig targets ES2022: these are the filters' own copies
  // oxlint-disable-next-line unicorn/no-array-sort
  pinned.sort((first, second) => newestFirst(String(first.pinnedAt), String(second.pinnedAt)));
  // oxlint-disable-next-line unicorn/no-array-sort
  rest.sort((first, second) => newestFirst(String(first.created), String(second.created)));
  return [...pinned, ...rest].map((row) => row.vid);
}
