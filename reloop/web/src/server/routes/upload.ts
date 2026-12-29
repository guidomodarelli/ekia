/**
 * The upload (owner only): a new video's meta (`start`), its file in multipart parts (`open`, `part`, `finish`) and its
 * thumbnail. kind: v = screen (by default), c = camera, a = audio to transcribe.
 */
import type { R2UploadedPart } from "@cloudflare/workers-types/index.ts";
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, isPlainObject, jsonBody, parsedOrThrow, queryOf, sendJson } from "../http.ts";
import { requireOwner } from "../middleware.ts";
import { REPLACES_ANOTHER } from "../storage/forecasts.ts";
import { getFolders } from "../storage/folders.ts";
import { isVideoId, newId, putMeta, videoTitle } from "../storage/video-meta.ts";

type FileKind = "v" | "c" | "a";
const kindOf = (kind: unknown): FileKind => (kind === "c" || kind === "a" ? kind : "v");
/** Only common video, audio or image: nothing the browser could run (html, svg). */
const UPLOADABLE = /^(video\/(mp4|webm|quicktime|x-matroska)|audio\/[a-z0-9.+-]+|image\/(jpeg|png|webp))$/;

/** A new video, as the recorder and `reloop.py upload` send it. */
export interface UploadStartSent {
  title?: string;
  type?: string;
  duration?: number;
  /** Camera in a separate file (old videos). */
  cam?: boolean;
  camSize?: string;
  /** Camera already merged into the video. */
  camIn?: boolean;
  w?: number;
  h?: number;
  fps?: number;
  folder?: string | null;
}

/** The end of a multipart upload. */
export interface UploadFinishSent {
  vid: string;
  kind?: FileKind;
  uploadId: string;
  parts: R2UploadedPart[];
}

/** The query of `open` and `part`. */
type UploadQuery = { vid: string; kind?: FileKind; type?: string; hidden?: "1"; uploadId?: string; n?: string };

/** The video id of the query, or a 400 «id». */
function videoIdOf(vid: unknown): string {
  if (!isVideoId(vid)) fail(400, "id");
  return vid;
}

export const uploadRoutes = new Hono<ReloopEnv>()
  .use("/api/upload/*", requireOwner)
  .post("/api/upload/start", jsonBody<UploadStartSent>(), async (c) => {
    const user = c.get("user")!;
    const parsed = parsedOrThrow(c.req.valid("json"));
    const sent = isPlainObject(parsed) ? parsed : {};
    const vid = newId();
    const folder =
      sent.folder && (await getFolders(c.env)).some((each) => each.id === sent.folder) ? String(sent.folder) : null;
    const width = Number(sent.w);
    const height = Number(sent.h);
    const fps = Number(sent.fps);
    await putMeta(c.env, {
      vid,
      title: videoTitle(String(sent.title || "")) || "Video",
      created: new Date().toISOString(),
      duration: Number(sent.duration) || 0,
      ...(sent.type === undefined ? {} : { type: sent.type as string }),
      cam: !!sent.cam,
      camSize: String(sent.camSize || "") || "M",
      camIn: !!sent.camIn,
      ...(width > 0 && height > 0 ? { w: Math.round(width), h: Math.round(height) } : {}),
      ...(fps > 0 ? { fps: Math.round(fps) } : {}),
      folder,
      author: user.name,
      authorEmail: user.email,
      views: 0,
      comments: [],
    });
    return sendJson(c, { vid });
  })
  .post("/api/upload/open", queryOf<UploadQuery>(), async (c) => {
    const vid = videoIdOf(c.req.query("vid"));
    const kind = kindOf(c.req.query("kind"));
    const type = (c.req.query("type") || "video/mp4").toLowerCase().split(";")[0]!.trim();
    if (!UPLOADABLE.test(type)) fail(400, "Ese tipo de archivo no se puede subir");
    const taken = (await c.env.VIDEOS.head(`${kind}/${vid}`)) !== null;
    if (type.startsWith("image/") && taken) fail(409, "Ese archivo ya existe");
    // hidden=1: work file (slides, plates) visible at /raw/<id> but never shown in the library
    const hidden = kind === "v" && c.req.query("hidden") === "1";
    const upload = await c.env.VIDEOS.createMultipartUpload(`${kind}/${vid}`, {
      httpMetadata: { contentType: type },
      // what was measured of the file that was there is not of this one (storage/forecasts.ts)
      customMetadata: { ...(hidden ? { hidden: "1" } : {}), ...(taken ? { [REPLACES_ANOTHER]: "1" } : {}) },
    });
    return sendJson(c, { uploadId: upload.uploadId });
  })
  .put("/api/upload/part", queryOf<UploadQuery>(), async (c) => {
    const vid = videoIdOf(c.req.query("vid"));
    const kind = kindOf(c.req.query("kind"));
    const upload = c.env.VIDEOS.resumeMultipartUpload(`${kind}/${vid}`, c.req.query("uploadId") || "");
    const part = await upload.uploadPart(Number(c.req.query("n")), c.req.raw.body as never);
    return sendJson(c, part);
  })
  .post("/api/upload/finish", jsonBody<UploadFinishSent>(), async (c) => {
    const parsed = parsedOrThrow(c.req.valid("json"));
    const sent = isPlainObject(parsed) ? parsed : {};
    const vid = videoIdOf(sent.vid);
    await c.env.VIDEOS.resumeMultipartUpload(`${kindOf(sent.kind)}/${vid}`, String(sent.uploadId)).complete(
      sent.parts as R2UploadedPart[],
    );
    return sendJson(c, { url: `${new URL(c.req.url).origin}/v/${vid}` });
  })
  .put("/api/thumb/:vid", requireOwner, async (c) => {
    const vid = videoIdOf(c.req.param("vid"));
    await c.env.VIDEOS.put(`t/${vid}`, c.req.raw.body as never, { httpMetadata: { contentType: "image/jpeg" } });
    return sendJson(c, { ok: true as const });
  });
