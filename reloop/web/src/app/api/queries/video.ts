/**
 * One video in Reloop's API: its meta (`GET /api/meta/<vid>`) and every change the video page makes to it. Each change
 * that answers with the whole meta (comment, reply, resolve, edit, delete, settings, status) leaves that answer in the
 * query, so the page shows what Reloop saved.
 */
import { queryOptions } from "@tanstack/react-query";
import type { VideoFeedback } from "../../routes/video/model/claude-feedback.ts";
import type { LibraryRow } from "../../routes/video/model/folder-sequence.ts";
import type {
  DrawShape,
  Pin,
  ShareSettings,
  VideoMeta,
  VideoStatus,
  Verdict,
} from "../../routes/video/model/video-meta.ts";
import type { AttentiveResponse } from "../../../comun/attentive-status.ts";
import type { ApiClient } from "../api-client.ts";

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
  return queryOptions({
    queryKey: videoMetaKey(vid),
    queryFn: (): Promise<VideoMeta> => api.call(api.rpc.api.meta[":vid"].$get({ param: { vid } })),
  });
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
    queryFn: async (): Promise<SkillOption[]> => (await api.call(api.rpc.api.skills.$get())).skills,
  });
}

/**
 * The library's folders.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function foldersQuery(api: ApiClient) {
  return queryOptions({
    queryKey: ["folders"],
    queryFn: (): Promise<Folder[]> => api.call(api.rpc.api.folders.$get()),
  });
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
  status?: VideoStatus | null;
  skill?: string | null;
  folder?: string | null;
  pinned?: boolean;
  settings?: Partial<ShareSettings>;
}

/** How a change goes out. */
export interface SendOptions {
  /** It keeps going if the person leaves the page right after (a status chosen just before going to the library). */
  keepalive?: boolean;
}

/** `POST /api/watch/reveal` with a video: the request the background program answers. */
export interface RevealRequest {
  /** Null when «Claude atento» is off (nobody would open the folder). */
  id?: string | null;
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
  const { rpc } = api;
  const param = { vid };
  return {
    comment: (draft: CommentDraft): Promise<VideoMeta> =>
      api.call(rpc.api.comment[":vid"].$post({ param, json: draft })),
    editComment: (cid: string, draft: CommentDraft): Promise<VideoMeta> =>
      api.call(rpc.api.comment[":vid"].$patch({ param, json: { ...draft, cid } })),
    deleteComment: (cid: string): Promise<VideoMeta> =>
      api.call(rpc.api.comment[":vid"].$delete({ param, query: { cid } })),
    reply: (cid: string, name: string, text: string): Promise<VideoMeta> =>
      api.call(rpc.api.reply[":vid"].$post({ param, json: { cid, name, text } })),
    resolve: (cid: string, resolved: boolean, name: string): Promise<VideoMeta> =>
      api.call(rpc.api.resolve[":vid"].$post({ param, json: { cid, resolved, name } })),
    changeMeta: (change: MetaChange, options?: SendOptions): Promise<VideoMeta> =>
      api.call(
        rpc.api.meta[":vid"].$patch(
          { param, json: change },
          options?.keepalive ? { init: { keepalive: true } } : undefined,
        ),
      ),
    feedback: (): Promise<VideoFeedback> => api.call(rpc.api.feedback[":vid"].$get({ param })),
    transcribe: () => api.call(rpc.api.transcribe[":vid"].$post({ param })),
    countView: (): Promise<VideoMeta> => api.call(rpc.api.view[":vid"].$post({ param })),
    deleteVideo: () => api.call(rpc.api.videos[":vid"].$delete({ param })),
    askAttentive: (): Promise<AttentiveResponse> => api.call(rpc.api.watch.request.$post({ json: { vid } })),
    revealFast: () => api.call(rpc.api.watch.reveal.$post({ json: { fast: true } })),
    reveal: async (): Promise<RevealRequest> => {
      const answer = await api.call(rpc.api.watch.reveal.$post({ json: { vid } }));
      // the same route answers `{ok}` to `{fast: true}`; with a video it is always the request
      return "id" in answer ? answer : {};
    },
    revealStatus: (id: string): Promise<RevealStatus> => api.call(rpc.api.watch.reveal.$get({ query: { id } })),
    library: (): Promise<LibraryRow[]> => api.call(rpc.api.videos.$get()),
    dictate: (audio: Blob): Promise<{ text?: string }> =>
      api.call(rpc.api.dictate.$post(undefined, { init: { body: audio } })),
  };
}
/** The calls of the video page. */
export type VideoApi = ReturnType<typeof videoApi>;
