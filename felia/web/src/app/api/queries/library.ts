/**
 * The library's data in Felia's API (`_worker.js`): the videos (`GET /api/videos`), the folders (`GET /api/folders`),
 * the trash (`GET /api/papelera`), the storage used (`GET /api/storage`) and each video's state with «Claude atento»
 * (`GET /api/atento` → `videos`). The library and the shared sidebar read them; TanStack Query keeps one copy for both.
 */
import { queryOptions } from "@tanstack/solid-query";
import type { AttentiveResponse } from "../../../comun/attentive-status.ts";
import type { ApiClient } from "../api-client.ts";
import { applyPendingStatusChanges, readLocalCopy } from "./library-local-copy.ts";

/** A video's review status. `null` is «Sin estado». */
export type VideoStatus = "revisar" | "hacer de nuevo" | "rechazado" | "aprobado";

/** One row of `GET /api/videos` (only the fields the pages read). Instants are UTC ISO strings. */
export interface LibraryVideo {
  vid: string;
  title?: string | null;
  created: string;
  status?: VideoStatus | null;
  folder?: string | null;
  pinnedAt?: string | null;
  duration?: number | null;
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

/** `GET /api/papelera`: the deleted videos (`papelera` is when they went there) and how many days they are kept. */
export interface TrashListing {
  dias: number;
  videos: (LibraryVideo & { papelera: string })[];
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

/** The query keys of the library, so a change in one place refreshes the others. */
export const LIBRARY_KEYS = {
  videos: ["library", "videos"],
  folders: ["library", "folders"],
  trash: ["library", "trash"],
  storage: ["library", "storage"],
  attentive: ["library", "attentive"],
} as const;

/** How often the library asks for each video's state with Claude atento (like the old page). */
export const ATTENTIVE_VIDEOS_POLL_MS = 5000;

/**
 * The library's videos. The copy of the last visit (`felia_lista`) is drawn at once and refreshed (it counts as old);
 * the status changes the video page has just written down show over both.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function videosQuery(api: ApiClient) {
  return queryOptions({
    queryKey: LIBRARY_KEYS.videos,
    queryFn: async () => applyPendingStatusChanges(await api.get<LibraryVideo[]>("/api/videos"), { fromServer: true }),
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
    queryFn: () => api.get<Folder[]>("/api/folders"),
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
  return queryOptions({ queryKey: LIBRARY_KEYS.trash, queryFn: () => api.get<TrashListing>("/api/papelera") });
}

/**
 * The storage used. Walking the whole store is slow: it is kept fresh for 10 minutes unless something is deleted.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function storageQuery(api: ApiClient) {
  return queryOptions({
    queryKey: LIBRARY_KEYS.storage,
    queryFn: () => api.get<StorageUsage>("/api/storage"),
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * Each video's state with Claude atento, asked every {@link ATTENTIVE_VIDEOS_POLL_MS} while the page is visible.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function attentiveVideosQuery(api: ApiClient) {
  return queryOptions({
    queryKey: LIBRARY_KEYS.attentive,
    queryFn: () => api.get<AttentiveResponse>("/api/atento"),
    refetchInterval: ATTENTIVE_VIDEOS_POLL_MS,
  });
}
