/**
 * The library's data in Reloop's API (`server/routes/library.ts`): the videos (`GET /api/videos`), the folders (`GET /api/folders`),
 * the trash (`GET /api/trash`) and the storage used (`GET /api/storage`). The library and the shared sidebar read
 * them; TanStack Query keeps one copy for both. Each video's state with «Claude atento» is not here: every page reads
 * it from the floating button's store (`useAttentiveResponse()`, components/claude-attentive-dock.tsx).
 */
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "../api-client.ts";
import { applyPendingStatusChanges, readLocalCopy } from "./library-local-copy.ts";

/** A video's review status. `null` is «Sin estado». */
export type VideoStatus = "review" | "redo" | "rejected" | "approved";

/** One row of `GET /api/videos` (only the fields the pages read). Instants are UTC ISO strings. */
export interface LibraryVideo {
  vid: string;
  size?: number;
  title?: string | null;
  created: string;
  status?: VideoStatus | null;
  folder?: string | null;
  pinnedAt?: string | null;
  /** Missing in a meta that never had one. */
  duration?: number | null | undefined;
  cam?: boolean | null;
  views?: number | null;
  comments?: number | null;
  author?: string | null;
  w?: number | null;
  h?: number | null;
}

/** One folder of `GET /api/folders`. `old`: «Anteriores», where the versions already redone go (they do not count). */
export interface Folder {
  id: string;
  name: string;
  parent?: string | null;
  old?: boolean;
  created?: string;
}

/** `GET /api/trash`: the deleted videos (`trashedAt` is when they went there) and how many days they are kept. */
export interface TrashListing {
  days: number;
  videos: (LibraryVideo & { trashedAt: string })[];
}

/** `GET /api/storage`: the bytes the videos take and the free plan's limit (the computer has no limit). */
export interface StorageUsage {
  bytes: number;
  limit: number;
}

/** The actions of `POST /api/videos/bulk`. */
export type BulkAction = "move" | "pin" | "unpin" | "status" | "delete" | "restore" | "purge";

/** What `POST /api/videos/bulk` gets: the videos, the action and its value (the folder or the status). */
export interface BulkRequest {
  vids: string[];
  action: BulkAction;
  value?: string | null;
}

/** The library's videos as Reloop lists them (`GET /api/videos`). */
async function libraryVideos(api: ApiClient): Promise<LibraryVideo[]> {
  return api.call(api.rpc.api.videos.$get());
}

/** The query keys of the library, so a change in one place refreshes the others. */
export const LIBRARY_KEYS = {
  videos: ["library", "videos"],
  folders: ["library", "folders"],
  trash: ["library", "trash"],
  storage: ["library", "storage"],
} as const;

/**
 * The library's videos. The copy of the last visit (`library_cache`) is drawn at once and refreshed (it counts as old);
 * the status changes the video page has just written down show over both.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function videosQuery(api: ApiClient) {
  return queryOptions({
    queryKey: LIBRARY_KEYS.videos,
    queryFn: async () => applyPendingStatusChanges(await libraryVideos(api), { fromServer: true }),
    initialData: () => {
      const copy = readLocalCopy();
      return copy ? applyPendingStatusChanges(copy.all, { fromServer: false }) : undefined;
    },
    initialDataUpdatedAt: 0,
  });
}

/**
 * The library's folders, drawn at once from the copy of the last visit and refreshed.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function foldersQuery(api: ApiClient) {
  return queryOptions({
    queryKey: LIBRARY_KEYS.folders,
    queryFn: (): Promise<Folder[]> => api.call(api.rpc.api.folders.$get()),
    initialData: () => readLocalCopy()?.folders,
    initialDataUpdatedAt: 0,
  });
}

/**
 * The trash, read when it is opened.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function trashQuery(api: ApiClient) {
  return queryOptions({
    queryKey: LIBRARY_KEYS.trash,
    queryFn: (): Promise<TrashListing> => api.call(api.rpc.api.trash.$get()),
  });
}

/** Refresh once per upload batch, including files saved before a later failure. */
export function refreshUploadedVideos(cache: QueryClient) {
  void cache.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
  // A first measurement may still be running. Invalidation alone would reuse that stale request.
  void cache.resetQueries({ queryKey: LIBRARY_KEYS.storage });
}

/**
 * The storage used. Walking the whole store is slow: cache for 10 minutes between uploads and deletions.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function storageQuery(api: ApiClient) {
  return queryOptions({
    queryKey: LIBRARY_KEYS.storage,
    queryFn: ({ signal }): Promise<StorageUsage> => api.call(api.rpc.api.storage.$get(undefined, { init: { signal } })),
    staleTime: 10 * 60 * 1000,
  });
}
