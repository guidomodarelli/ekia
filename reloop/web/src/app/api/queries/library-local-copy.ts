/**
 * The library's copy in the browser, with the keys and shapes the old page used, because the video page (review.html,
 * lite.html) reads and writes them too:
 *
 * - `library_cache` `{me, all, folders}`: the copy of the last visit. The library and the sidebar draw it at once while
 *   Reloop answers; the video page reads `all` for titles and for the order of «Siguiente» when opened from a link.
 * - `library_pending_changes` `{vid: {status, at}}`: a status the video page has just changed, shown before the server has it.
 *
 * A storage the browser blocks (private mode) never breaks the page: reads give «nothing saved» and writes are
 * skipped, with a warning in the console.
 */
import type { Folder, LibraryVideo, VideoStatus } from "./library.ts";
import type { Owner } from "./owner.ts";

const LOCAL_COPY_KEY = "library_cache";
const PENDING_CHANGES_KEY = "library_pending_changes";

/** After this long a status change the video page wrote down is forgotten (the server already has it). */
export const PENDING_CHANGE_MAX_AGE_MS = 120_000;

/** The copy of the last visit. */
export interface LocalCopy {
  me: Owner | null;
  all: LibraryVideo[];
  folders: Folder[];
}

/**
 * Reads JSON from a storage.
 *
 * @param storage localStorage or sessionStorage.
 * @param key the key.
 * @returns the value, or null when there is none or it cannot be read.
 */
export function readStoredJson(storage: Storage, key: string): unknown {
  try {
    const text = storage.getItem(key);
    return text === null ? null : JSON.parse(text);
  } catch (readError) {
    console.warn(`library-local-copy:readStoredJson no pudo leer ${key}`, readError);
    return null;
  }
}

/**
 * Writes a text in a storage, or warns if the browser does not let it.
 *
 * @param storage localStorage or sessionStorage.
 * @param key the key.
 * @param text what to save.
 */
export function writeStoredText(storage: Storage, key: string, text: string): void {
  try {
    storage.setItem(key, text);
  } catch (writeError) {
    console.warn(`library-local-copy:writeStoredText no pudo guardar ${key}`, writeError);
  }
}

/** The copy of the last visit, or `null` if there is none (or it is not the expected shape). */
export function readLocalCopy(): LocalCopy | null {
  const copy = readStoredJson(localStorage, LOCAL_COPY_KEY) as Partial<LocalCopy> | null;
  if (!copy || !Array.isArray(copy.all) || !Array.isArray(copy.folders)) return null;
  return { me: copy.me ?? null, all: copy.all, folders: copy.folders };
}

/** Saves the copy of this visit (the next one draws it at once, the video page reads it). */
export function writeLocalCopy(copy: LocalCopy): void {
  writeLocalCopyJson(JSON.stringify(copy));
}

/**
 * Saves the copy already as JSON: the page serializes it where it reads the queries (inside the effect's tracked
 * part), so every field it reads keeps it up to date.
 *
 * @param json `JSON.stringify` of a {@link LocalCopy}.
 */
export function writeLocalCopyJson(json: string): void {
  writeStoredText(localStorage, LOCAL_COPY_KEY, json);
}

/** One status change the video page wrote down. */
interface PendingChange {
  status: VideoStatus | null;
  at: number;
}

/**
 * Shows the status changes the video page has just made over the list, and forgets the ones the server already has
 * (or that are older than {@link PENDING_CHANGE_MAX_AGE_MS}).
 *
 * @param videos the list.
 * @param options `fromServer`: the list just came from Reloop (a change it already has is forgotten); `now` in ms.
 * @returns the list with the changes applied (the same array when nothing changed).
 */
export function applyPendingStatusChanges(
  videos: LibraryVideo[],
  { fromServer, now = Date.now() }: { fromServer: boolean; now?: number },
): LibraryVideo[] {
  const pending = (readStoredJson(localStorage, PENDING_CHANGES_KEY) ?? {}) as Record<string, PendingChange>;
  const entries = Object.entries(pending);
  if (!entries.length) return videos;
  const changes = new Map<string, VideoStatus | null>();
  for (const [vid, change] of entries) {
    const video = videos.find((item) => item.vid === vid);
    const sameStatus = !!video && (video.status ?? null) === change.status;
    if (now - change.at > PENDING_CHANGE_MAX_AGE_MS || (fromServer && sameStatus)) delete pending[vid];
    else if (video && !sameStatus) changes.set(vid, change.status);
  }
  writeStoredText(localStorage, PENDING_CHANGES_KEY, JSON.stringify(pending));
  if (!changes.size) return videos;
  return videos.map((video) => (changes.has(video.vid) ? { ...video, status: changes.get(video.vid) ?? null } : video));
}

/** Whether a `storage` event is the video page (in another tab) writing down a status change. */
export function isPendingChangesEvent(event: StorageEvent): boolean {
  return event.key === PENDING_CHANGES_KEY;
}
