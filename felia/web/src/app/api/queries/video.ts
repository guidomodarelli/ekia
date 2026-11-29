/**
 * One video in Felia's API: its meta (`GET /api/meta/<vid>`) and every change the video page makes to it. Each change
 * that answers with the whole meta (comment, reply, resolve, edit, delete, settings, status) leaves that answer in the
 * query, so the page shows what Felia saved.
 */
import { queryOptions } from "@tanstack/react-query";
import type { VideoFeedback } from "../../routes/video/model/claude-feedback.ts";
import type { LibraryRow } from "../../routes/video/model/folder-sequence.ts";
import type { DrawShape, Pin, ShareSettings, VideoMeta, Verdict } from "../../routes/video/model/video-meta.ts";
import type { AttentiveResponse } from "../../../comun/attentive-status.ts";
import type { ApiClient, SendOptions } from "../api-client.ts";

/** The query key of a video's meta. */
export const videoMetaKey = (vid: string) => ["video", vid, "meta"] as const;

/**
 * The query of a video's meta, to use with `useQuery(() => videoMetaQuery(api, vid))`.
 *
 * @param api the app's client.
 * @param vid the video id.
 * @returns the query options.
 */
export function videoMetaQuery(api: ApiClient, vid: string) {
  return queryOptions({ queryKey: videoMetaKey(vid), queryFn: () => api.get<VideoMeta>(`/api/meta/${vid}`) });
}

/** A skill to choose (`GET /api/skills`): its value and its name. */
export interface SkillOption {
  v: string;
  n: string;
}

/** A library folder (`GET /api/folders`). */
export interface Folder {
  id: string;
  name: string;
  parent?: string;
}

/**
 * The skills the owner can choose (the kit's and their own). Only on the computer (`LOCAL_MODE`).
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function skillsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: ["skills"],
    queryFn: async () => (await api.get<{ skills: SkillOption[] }>("/api/skills")).skills,
  });
}

/**
 * The library's folders.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function foldersQuery(api: ApiClient) {
  return queryOptions({ queryKey: ["folders"], queryFn: () => api.get<Folder[]>("/api/folders") });
}

/** A new comment, or the new version of one being edited (`cid`). */
export interface CommentDraft {
  name: string;
  text: string;
  t: number;
  out: number | null;
  draw: DrawShape[];
  pin: Pin | null;
  verdict?: Verdict | null;
}

/** The changes `PATCH /api/meta/<vid>` takes from the video page. */
export interface MetaChange {
  title?: string;
  status?: string | null;
  skill?: string | null;
  folder?: string | null;
  pinned?: boolean;
  settings?: Partial<ShareSettings>;
}

/** `POST /api/watch/reveal` with a video: the request the background program answers. */
export interface RevealRequest {
  id?: string;
  listening?: boolean;
  working?: boolean;
}

/** `GET /api/watch/reveal?id=`: how the request is going (`path`: where the file was, once opened). */
export interface RevealStatus {
  state?: "waiting" | "opened" | "not_found" | "expired";
  path?: string | null;
}

/**
 * The calls of the video page, all through the app's client.
 *
 * @param api the app's client.
 * @param vid the video id.
 * @returns the calls.
 */
export function videoApi(api: ApiClient, vid: string) {
  return {
    comment: (draft: CommentDraft) => api.send<VideoMeta>("POST", `/api/comment/${vid}`, draft),
    editComment: (cid: string, draft: CommentDraft) =>
      api.send<VideoMeta>("PATCH", `/api/comment/${vid}`, { ...draft, cid }),
    deleteComment: (cid: string) => api.send<VideoMeta>("DELETE", `/api/comment/${vid}?cid=${encodeURIComponent(cid)}`),
    reply: (cid: string, name: string, text: string) =>
      api.send<VideoMeta>("POST", `/api/reply/${vid}`, { cid, name, text }),
    resolve: (cid: string, resolved: boolean, name: string) =>
      api.send<VideoMeta>("POST", `/api/resolve/${vid}`, { cid, resolved, name }),
    changeMeta: (change: MetaChange, options?: SendOptions) =>
      api.send<VideoMeta>("PATCH", `/api/meta/${vid}`, change, options),
    feedback: () => api.get<VideoFeedback>(`/api/feedback/${vid}`),
    transcribe: () => api.send<{ ok: true }>("POST", `/api/transcribe/${vid}`),
    countView: () => api.send<VideoMeta>("POST", `/api/view/${vid}`),
    deleteVideo: () => api.send<{ ok: true }>("DELETE", `/api/videos/${vid}`),
    askAttentive: () => api.send<AttentiveResponse>("POST", "/api/watch/request", { vid }),
    revealFast: () => api.send<unknown>("POST", "/api/watch/reveal", { fast: true }),
    reveal: () => api.send<RevealRequest>("POST", "/api/watch/reveal", { vid }),
    revealStatus: (id: string) => api.get<RevealStatus>(`/api/watch/reveal?id=${encodeURIComponent(id)}`),
    library: () => api.get<LibraryRow[]>("/api/videos"),
    dictate: (audio: Blob) => api.send<{ text?: string }>("POST", "/api/dictate", audio),
  };
}

/** The calls of the video page. */
export type VideoApi = ReturnType<typeof videoApi>;
