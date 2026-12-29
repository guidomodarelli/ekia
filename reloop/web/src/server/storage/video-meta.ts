/**
 * Each video's meta (`m/<vid>.json`, with English names) and the library summary built from them.
 */
import type { R2Bucket } from "@cloudflare/workers-types/index.ts";
import { MAX_VIDEO_TITLE_LENGTH, VIDEO_TITLE_FIELD } from "../../comun/length-limits.ts";
import type { Bindings } from "../env.ts";
import { ApiFailure } from "../http.ts";
import { deleteComparisons } from "./comparisons.ts";
import { withinLimit } from "./document-text.ts";
import { evaluationsKey } from "./evaluations.ts";
import { forecastsKey } from "./forecasts.ts";
import { deleteCaptures } from "./outcome-captures.ts";
import { outcomesKey } from "./outcomes.ts";
import { pausesKey } from "./pauses.ts";
import { deleteScenes } from "./scenes.ts";

/** A drawing on the video frame; coordinates relative (0-1) to the frame. */
export type DrawShape =
  | { tool: "pen"; color: string; pts: [number, number][] }
  | { tool: "rect" | "ellipse" | "arrow"; color: string; x1: number; y1: number; x2: number; y2: number }
  | { tool: "text"; color: string; x1: number; y1: number; x2?: number; y2?: number; text: string };

/** A point on the frame (0-1) a comment is anchored to. */
export interface Pin {
  x: number;
  y: number;
}

/** A reply in a comment's thread. */
export interface CommentReply {
  name: string;
  text: string;
  at: string;
}

/** A review comment: at a point (`t`) or a range (`t` to `out`), with its drawings, pin, verdict and thread. */
export interface VideoComment {
  id: string;
  name: string;
  color: string;
  text: string;
  t: number;
  out: number | null;
  draw: DrawShape[];
  pin: Pin | null;
  verdict: "good" | "bad" | null;
  replies: CommentReply[];
  resolved: boolean;
  resolvedBy?: string;
  at: string;
  edited?: string;
}

/** A transcription: Claude's (Parakeet, on the computer) or Whisper's (online). */
export interface Transcription {
  status: "done" | "working" | "error";
  text?: string;
  segments?: { s: number; e: number; t: string }[];
  error?: string;
  at: string;
}

/** «Claude revisa primero»: what Claude checked before uploading the version, and the owner's decision. */
export interface ClaudeCheck {
  checkedAt: string;
  skill: string | null;
  reglasRevisadas: boolean;
  cuadros: number;
  cortes: number;
  items: ClaudeCheckItem[];
  decision?: "aceptado" | "rechazado";
  decididoEn?: string;
}

/** One rule of «Claude revisa primero». */
export interface ClaudeCheckItem {
  regla: string;
  tipo: "skill" | "auto";
  ok: boolean | null;
  titulo?: string;
  tiempos: number[];
  rangos?: [number, number][];
  zona?: Zone;
  zonas?: (Zone | null)[];
  nota: string;
  tildado?: boolean;
  cid?: string;
}

/** A frame zone (0-1). */
export interface Zone {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** What the owner lets whoever watches the link do: see the transcription, comment, download. */
export interface ShareSettings {
  tx: boolean;
  com: boolean;
  dl: boolean;
}

/** A video's review status. */
export type VideoStatus = "review" | "redo" | "rejected" | "approved";

/** The meta of a video (`m/<vid>.json`). */
export interface VideoMeta {
  vid: string;
  title: string;
  created: string;
  duration?: number;
  type?: string;
  cam?: boolean;
  camSize?: string;
  camIn?: boolean;
  w?: number;
  h?: number;
  fps?: number;
  folder?: string | null;
  author?: string;
  authorEmail?: string;
  views: number;
  comments: VideoComment[];
  colors?: Record<string, string>;
  status?: VideoStatus | null;
  skill?: string | null;
  pinnedAt?: string | null;
  code?: string | null;
  iter?: number | null;
  settings?: ShareSettings;
  tx?: Transcription | null;
  claudeCheck?: ClaudeCheck;
  trashedAt?: string;
  /** It was uploaded with its pauses (`pauses/<vid>.json`): the page asks for them only then. */
  hasPauses?: boolean;
  /** It was uploaded with what each phrase shows (`scenes/<vid>.json`). */
  hasScenes?: boolean;
}

/** One row of the library (`GET /api/videos`, `GET /api/trash`). */
export interface LibraryRow {
  vid: string;
  title: string;
  cam: boolean;
  author: string;
  created: string;
  duration: number | undefined;
  views: number;
  comments: number;
  status: VideoStatus | null;
  folder: string | null;
  pinnedAt: string | null;
  w: number | null;
  h: number | null;
  code: string | null;
  iter: number | null;
  skill: string | null;
  trashedAt: string | null;
}

export { isVideoId } from "../../comun/video-id.ts";
/** A new id: 10 hex. */
export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);

const metaKey = (vid: string) => `m/${vid}.json`;
const JSON_TYPE = { httpMetadata: { contentType: "application/json" } };

/**
 * A video's meta, or null if the video does not exist. Old videos without meta get one from their file; a hidden
 * upload (slides, plates) is not a library video.
 */
export async function getMeta(env: Bindings, vid: string): Promise<VideoMeta | null> {
  const stored = await env.VIDEOS.get(metaKey(vid));
  if (stored) return await stored.json<VideoMeta>();
  const file = await env.VIDEOS.head(`v/${vid}`);
  if (!file || file.customMetadata?.hidden === "1") return null;
  return {
    vid,
    title: file.customMetadata?.title || "Video",
    created: file.customMetadata?.created || file.uploaded.toISOString(),
    views: 0,
    comments: [],
  };
}

/** A video's title that fits, the same when it is uploaded and when it is renamed. */
export const videoTitle = (title: string): string => withinLimit(title, MAX_VIDEO_TITLE_LENGTH, VIDEO_TITLE_FIELD);

/** Saves a meta as it is (a new video). */
export async function putMeta(env: Bindings, meta: VideoMeta): Promise<void> {
  await env.VIDEOS.put(metaKey(meta.vid), JSON.stringify(meta), JSON_TYPE);
}

/**
 * What `change` decides: `false` = nothing to save. To stop with an error, `change` throws an {@link ApiFailure}.
 */
export type MetaChange = (meta: VideoMeta) => false | void | Promise<false | void>;

const EDIT_ATTEMPTS = 12;

/**
 * Reads a video's meta, changes it and saves it only if nobody touched it in between; if two requests crossed, it reads
 * again and retries. Before, each route read, changed and saved unconditionally, and the last one overwrote the other:
 * of 20 comments sent at once only 3 survived (28/11/2026).
 *
 * `change` may run more than once: it must not read the request body nor have effects outside the meta.
 *
 * @returns the meta as saved, or null if the video does not exist.
 * @throws the {@link ApiFailure} `change` threw, or an Error after {@link EDIT_ATTEMPTS} crossed attempts.
 */
export async function editMeta(env: Bindings, vid: string, change: MetaChange): Promise<VideoMeta | null> {
  const key = metaKey(vid);
  for (let attempt = 0; attempt < EDIT_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    let meta: VideoMeta | null;
    let condition: { etagMatches: string } | { etagDoesNotMatch: string };
    if (stored) {
      meta = await stored.json<VideoMeta>();
      condition = { etagMatches: stored.etag };
    } else {
      meta = await getMeta(env, vid); // old videos without meta: it gets created
      if (!meta) return null;
      condition = { etagDoesNotMatch: "*" };
    }
    if ((await change(meta)) === false) return meta;
    if (await env.VIDEOS.put(key, JSON.stringify(meta), { ...JSON_TYPE, onlyIf: condition })) return meta;
    // it crossed with another save: wait a little and retry
    await new Promise((wake) => setTimeout(wake, 5 + Math.random() * 20 * (attempt + 1)));
  }
  throw new Error(
    `editMeta: no se pudo guardar ${key} después de ${EDIT_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/** {@link editMeta} for a route: a 404 when the video does not exist. */
export async function editExistingMeta(env: Bindings, vid: string, change: MetaChange): Promise<VideoMeta> {
  const meta = await editMeta(env, vid, change);
  if (!meta) throw new ApiFailure(404, { error: "no existe" });
  return meta;
}

/**
 * A meta's row in the library.
 *
 * @param meta the video's meta.
 * @param ownerName who uploaded it when the meta does not say.
 */
export function videoRow(meta: VideoMeta, ownerName: string): LibraryRow {
  return {
    vid: meta.vid,
    title: meta.title,
    cam: !!(meta.cam || meta.camIn),
    author: meta.author || ownerName,
    created: meta.created,
    duration: meta.duration,
    views: meta.views,
    comments: (meta.comments || []).length,
    status: meta.status || null,
    folder: meta.folder || null,
    pinnedAt: meta.pinnedAt || null,
    w: meta.w || null,
    h: meta.h || null,
    code: meta.code || null,
    iter: meta.iter || null,
    skill: meta.skill || null,
    trashedAt: meta.trashedAt || null,
  };
}

/** Every object under `prefix`, with its file type and custom metadata (the hidden-upload mark). */
export async function listObjects(bucket: R2Bucket, prefix: string) {
  const objects = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({
      prefix,
      ...(cursor ? { cursor } : {}),
      include: ["httpMetadata", "customMetadata"],
    });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return objects;
}

/** The library summary: `{vid: {etag, row}}`. */
export type LibrarySummary = Record<string, { etag: string; row: LibraryRow }>;
const LIBRARY_SUMMARY_KEY = "index/library.json";

/**
 * The library summary (`index/library.json`). Listing `m/` brings each file's etag, so only what changed is read and the
 * library comes from one read instead of one per video. Since it compares etags, it also sees what scripts upload
 * straight to R2.
 */
export async function librarySummary(env: Bindings, ownerName: string): Promise<LibrarySummary> {
  const [metaObjects, cachedSummary] = await Promise.all([
    listObjects(env.VIDEOS, "m/"),
    env.VIDEOS.get(LIBRARY_SUMMARY_KEY)
      .then((stored): Promise<LibrarySummary> | LibrarySummary => (stored ? stored.json<LibrarySummary>() : {}))
      .catch((readError: unknown) => {
        console.warn(`librarySummary: no pude leer ${LIBRARY_SUMMARY_KEY}; lo armo de nuevo`, readError);
        return {} as LibrarySummary;
      }),
  ]);
  const nextSummary: LibrarySummary = {};
  const staleEntries: [string, string][] = [];
  for (const object of metaObjects) {
    const match = /^m\/([a-f0-9]{10})\.json$/.exec(object.key);
    const vid = match?.[1];
    if (!vid) continue;
    const cached = cachedSummary[vid];
    if (cached && cached.etag === object.etag) nextSummary[vid] = cached;
    else staleEntries.push([vid, object.etag]);
  }
  await Promise.all(
    staleEntries.map(async ([vid, etag]) => {
      const meta = await getMeta(env, vid);
      if (meta) nextSummary[vid] = { etag, row: videoRow(meta, ownerName) };
    }),
  );
  if (staleEntries.length || Object.keys(cachedSummary).length !== Object.keys(nextSummary).length) {
    await env.VIDEOS.put(LIBRARY_SUMMARY_KEY, JSON.stringify(nextSummary), JSON_TYPE);
  }
  return nextSummary;
}

/** Walks every library video (for bulk changes), without the hidden uploads. */
export async function eachMeta(env: Bindings, visit: (meta: VideoMeta) => Promise<void>): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: "v/", ...(cursor ? { cursor } : {}), include: ["customMetadata"] });
    await Promise.all(
      page.objects
        .filter((object) => object.customMetadata?.hidden !== "1")
        .map(async (object) => {
          const meta = await getMeta(env, object.key.slice(2));
          if (meta) await visit(meta);
        }),
    );
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

// ---- video trash (28/11/2026): deleting does not delete, it sets meta.trashedAt; it can be restored and empties itself after 30 days ----
/** How many days a deleted video waits in the trash. */
export const TRASH_DAYS = 30;

/**
 * Permanently remove a batch of trashed videos. Scan the shared decision history once before removing the media.
 * @param env - Storage bindings.
 * @param vids - Videos already checked for expiration or manual purge.
 * @returns When each video and its associated records are gone.
 */
export async function deleteForever(env: Bindings, vids: readonly string[]): Promise<void> {
  await deleteComparisons(env, vids);
  await Promise.all(vids.map((vid) => deleteCaptures(env, vid)));
  await Promise.all(vids.map((vid) => deleteScenes(env, vid)));
  await Promise.all(
    vids.map((vid) =>
      env.VIDEOS.delete([
        `v/${vid}`,
        `c/${vid}`,
        `a/${vid}`,
        metaKey(vid),
        `t/${vid}`,
        pausesKey(vid),
        outcomesKey(vid),
        forecastsKey(vid),
        evaluationsKey(vid),
      ]),
    ),
  );
}

/** To the trash (or back, with `restore`). Returns the meta, or null if the video does not exist. */
export function moveToTrash(env: Bindings, vid: string, restore = false): Promise<VideoMeta | null> {
  return editMeta(env, vid, (meta) => {
    if (restore ? !meta.trashedAt : meta.trashedAt) return false;
    if (restore) delete meta.trashedAt;
    else meta.trashedAt = new Date().toISOString();
  });
}

/** Deletes for good whatever has been in the trash longer than {@link TRASH_DAYS}. Returns how many it deleted. */
export async function purgeOldTrash(env: Bindings, ownerName: string): Promise<number> {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86400e3).toISOString();
  const expiredVids = Object.entries(await librarySummary(env, ownerName))
    .filter(([, entry]) => entry.row.trashedAt && entry.row.trashedAt < cutoff)
    .map(([vid]) => vid);
  await deleteForever(env, expiredVids);
  return expiredVids.length;
}
