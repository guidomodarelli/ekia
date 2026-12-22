/**
 * The review of a video (Frame.io style): its meta, comments by point or range with drawings, threads and status; the
 * feedback Claude reads; «Claude revisa primero»; and the transcription and dictation with Whisper (online only).
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { Bindings, ReloopEnv, WhisperAnswer } from "../env.ts";
import { fail, isPlainObject, jsonBody, objectOrEmpty, objectOrNull, queryOf, sendJson } from "../http.ts";
import { requireOwner, videoIdParam } from "../middleware.ts";
import {
  cleanCheck,
  cleanDraw,
  cleanPin,
  cleanVerdict,
  colorFor,
  commentText,
  personName,
  replyText,
} from "../review-input.ts";
import { withinLimit } from "../storage/document-text.ts";
import { getFolders } from "../storage/folders.ts";
import { skillDisplayName } from "../storage/skills.ts";
import {
  editExistingMeta,
  editMeta,
  getMeta,
  type DrawShape,
  type Pin,
  type ShareSettings,
  type Transcription,
  type VideoComment,
  type VideoMeta,
  type VideoStatus,
} from "../storage/video-meta.ts";
import { STATUS_CHANGES, notifyWatch, refuseWhileClaudeHas } from "../storage/watch-state.ts";
import { STATUSES } from "./library.ts";

const VID = ":vid";
const MAX_VIDEO_TITLE_LENGTH = 200;
const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_TRANSCRIBE_BYTES = 20 * 1024 ** 2;
const MAX_DICTATION_BYTES = 4 * 1024 * 1024;

/** The bytes in base64, in pieces (a big video does not fit in one `String.fromCharCode`). */
function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode.apply(null, [...bytes.subarray(index, index + 0x8000)]);
  return btoa(binary);
}

/** Whisper on Workers AI, or (locally, without the binding) its REST API with `DEV_AI_TOKEN`. */
async function runWhisper(env: Bindings, input: Record<string, unknown>): Promise<WhisperAnswer> {
  if (env.AI) return env.AI.run(WHISPER_MODEL, input);
  const answer = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.DEV_AI_ACCOUNT}/ai/run/${WHISPER_MODEL}`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${env.DEV_AI_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return ((await answer.json()) as { result: WhisperAnswer }).result;
}

/** Transcribes a video's audio (its separate audio, or the video's own) and keeps the result (or the error) in its meta. */
async function transcribe(env: Bindings, vid: string): Promise<void> {
  let transcription: Transcription;
  try {
    const source = (await env.VIDEOS.get(`a/${vid}`)) || (await env.VIDEOS.get(`v/${vid}`));
    if (!source) throw new Error(`transcribe: el video ${vid} ya no tiene audio`);
    const answer = await runWhisper(env, {
      audio: base64Of(new Uint8Array(await source.arrayBuffer())),
      language: "es",
      vad_filter: true,
    });
    const segments = (answer.segments || [])
      .map((segment) => ({
        s: Number(Number(segment.start).toFixed(2)),
        e: Number(Number(segment.end).toFixed(2)),
        t: String(segment.text || "").trim(),
      }))
      .filter((segment) => segment.t);
    transcription = { status: "done", text: String(answer.text || "").trim(), segments, at: new Date().toISOString() };
  } catch (transcribeError) {
    console.error(`review:transcribe falló para el video ${vid}`, transcribeError);
    transcription = {
      status: "error",
      error: String((transcribeError as Error)?.message || transcribeError).slice(0, 300),
      at: new Date().toISOString(),
    };
  }
  await editMeta(env, vid, (meta) => {
    meta.tx = transcription;
  });
}

/** `00:00:01:12`: hours, minutes, seconds and frames at the video's fps. */
const timecode = (seconds: number, fps: number) => {
  const at = Math.max(0, seconds || 0);
  const frames = Math.floor((at % 1) * fps + 1e-6);
  const whole = Math.floor(at);
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60, frames]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
};

/** A new comment, or the new version of one being edited. */
export interface CommentSent {
  name: string;
  text?: string;
  t?: number;
  out?: number | null;
  draw?: DrawShape[];
  pin?: Pin | null;
  verdict?: "good" | "bad" | null;
}

/** The changes `PATCH /api/meta/<vid>` takes. */
export interface MetaChangeSent {
  title?: string;
  status?: VideoStatus | null;
  skill?: string | null;
  folder?: string | null;
  pinned?: boolean;
  settings?: Partial<ShareSettings>;
  /** The video code on the Contenido a escala board (computer only). */
  code?: string | null;
  /** The transcription Claude made on the computer (Parakeet). */
  tx?: { segments: { s: number; e: number; t: string }[] } | null;
}

/** «Feedback de Claude»: the owner's Accept or Reject. */
export interface CheckDecisionSent {
  decision?: "aceptado" | "rechazado" | null;
  tildados?: number[];
  cids?: [number, string][];
}

/** What Claude reads of a video's feedback (`GET /api/feedback/<vid>`). */
export interface VideoFeedback {
  video: {
    id: string;
    title: string;
    url: string;
    skill: string | null;
    skill_name: string | null;
    status: VideoStatus | null;
    duration: number | undefined;
    fps: number;
  };
  comments: {
    id: string;
    author: string;
    when: { from: string; to: string; from_s: number; to_s: number } | { at: string; at_s: number };
    where: { pin: Pin } | null;
    drawings: string[];
    verdict: VideoComment["verdict"];
    text: string;
    resolved: boolean;
    replies: { author: string; text: string }[];
  }[];
}

/** The comment `cid` of the meta, or a 404 «comentario no encontrado». */
function commentOf(meta: VideoMeta, cid: unknown): VideoComment {
  const comment = (meta.comments || []).find((each) => each.id === cid);
  if (!comment) fail(404, "comentario no encontrado");
  return comment;
}

/** The meta as the page gets it. */
const metaAnswer = (c: Context<ReloopEnv>, meta: VideoMeta) => sendJson(c, meta);

export const reviewRoutes = new Hono<ReloopEnv>()
  // ---- free transcription with Whisper (open model) on Workers AI ----
  .post(`/api/transcribe/${VID}`, requireOwner, async (c) => {
    if (!c.env.AI && !c.env.DEV_AI_TOKEN) fail(501, "Acá no hay transcripción automática: la hace Claude en tu compu");
    const vid = videoIdParam(c);
    const meta = await getMeta(c.env, vid);
    if (!meta) fail(404, "no existe");
    const audio = (await c.env.VIDEOS.head(`a/${vid}`)) || (await c.env.VIDEOS.head(`v/${vid}`));
    if (!audio) fail(400, "Este video no tiene audio para transcribir");
    if (audio.size > MAX_TRANSCRIBE_BYTES) fail(400, "El video es muy pesado para transcribirlo acá (más de 20 MB)");
    await editMeta(c.env, vid, (current) => {
      current.tx = { status: "working", at: new Date().toISOString() };
    });
    c.executionCtx.waitUntil(transcribe(c.env, vid));
    return sendJson(c, { ok: true as const });
  })
  // ---- what Claude reads: the comments by time, with timecodes and the skill that learns ----
  .get(`/api/feedback/${VID}`, async (c) => {
    const meta = await getMeta(c.env, videoIdParam(c));
    if (!meta) fail(404, "no existe");
    const fps = meta.fps || 25;
    const feedback: VideoFeedback = {
      video: {
        id: meta.vid,
        title: meta.title,
        url: `${new URL(c.req.url).origin}/v/${meta.vid}`,
        skill: meta.skill || null,
        skill_name: await skillDisplayName(c.env, meta.skill),
        status: meta.status || null,
        duration: meta.duration,
        fps,
      },
      comments: (meta.comments || [])
        .slice()
        .sort((first, second) => first.t - second.t)
        .map((comment) => ({
          id: comment.id,
          author: comment.name,
          when:
            comment.out != null
              ? { from: timecode(comment.t, fps), to: timecode(comment.out, fps), from_s: comment.t, to_s: comment.out }
              : { at: timecode(comment.t, fps), at_s: comment.t },
          where: comment.pin ? { pin: comment.pin } : null,
          drawings: (comment.draw || []).map((shape) => shape.tool),
          verdict: comment.verdict || null,
          text: comment.text,
          resolved: !!comment.resolved,
          replies: (comment.replies || []).map((reply) => ({ author: reply.name, text: reply.text })),
        })),
    };
    return sendJson(c, feedback);
  })
  // ---- «Claude revisa primero» (19-11): the computer does the check (claude_revisa.py); here it is only stored ----
  // PUT {items:[{regla, ok, tiempos[], nota, ...}]}: Claude sends it when uploading the version
  .put(`/api/check/${VID}`, requireOwner, jsonBody<Record<string, unknown>>(), async (c) => {
    const check = cleanCheck(objectOrEmpty(c.req.valid("json")));
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      if (!check) fail(400, "revisión inválida");
      current.claudeCheck = check;
    });
    return metaAnswer(c, meta);
  })
  // POST {decision: "aceptado"|"rechazado"|null, tildados: [i], cids: [[i, cid]]}: the owner's Accept / Reject in «Feedback de Claude»
  .post(`/api/check/${VID}`, requireOwner, jsonBody<CheckDecisionSent>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      const check = current.claudeCheck;
      if (!check || !Array.isArray(check.items)) fail(404, "este video no tiene feedback de Claude");
      const count = check.items.length;
      const indexOf = (value: unknown) =>
        Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) < count ? Number(value) : null;
      if (sent.decision === "aceptado" || sent.decision === "rechazado") {
        check.decision = sent.decision;
        check.decididoEn = new Date().toISOString();
        const checked = new Set(
          (Array.isArray(sent.tildados) ? sent.tildados : []).map(indexOf).filter((index) => index !== null),
        );
        check.items.forEach((item, index) => {
          item.tildado = checked.has(index);
          delete item.cid;
        });
        for (const pair of (Array.isArray(sent.cids) ? sent.cids : []).slice(0, 30)) {
          const index = Array.isArray(pair) ? indexOf(pair[0]) : null;
          const item = index === null ? undefined : check.items[index];
          if (item && typeof pair[1] === "string") item.cid = pair[1].slice(0, 12);
        }
      } else {
        delete check.decision;
        delete check.decididoEn;
        check.items.forEach((item) => {
          delete item.tildado;
          delete item.cid;
        });
      }
    });
    return metaAnswer(c, meta);
  })
  .get(`/api/meta/${VID}`, async (c) => {
    const meta = await getMeta(c.env, videoIdParam(c));
    if (!meta) fail(404, "no existe");
    return metaAnswer(c, meta);
  })
  .patch(`/api/meta/${VID}`, requireOwner, jsonBody<MetaChangeSent>(), async (c) => {
    const vid = videoIdParam(c);
    const sent = objectOrNull(c.req.valid("json"));
    if (!sent) fail(400, "El cambio no es un JSON válido");
    // an unknown one never clears the status silently
    if ("status" in sent && sent.status && !STATUSES.includes(sent.status as VideoStatus)) {
      fail(400, `Estado desconocido «${String(sent.status).slice(0, 40)}»: puede ser ${STATUSES.join(", ")}`);
    }
    if ("status" in sent) await refuseWhileClaudeHas(c.env, [vid]); // 29-11: Claude has it
    const local = c.env.LOCAL_MODE === "1";
    const skillIsValid = "skill" in sent && !!(await skillDisplayName(c.env, sent.skill));
    const folderIsValid =
      "folder" in sent && !!sent.folder && (await getFolders(c.env)).some((folder) => folder.id === sent.folder);
    let previousStatus: VideoStatus | null | undefined;
    const meta = await editMeta(c.env, vid, (current) => {
      previousStatus = current.status;
      if (sent.title) current.title = withinLimit(String(sent.title), MAX_VIDEO_TITLE_LENGTH, "El título");
      if ("skill" in sent) current.skill = skillIsValid ? String(sent.skill) : null;
      if ("status" in sent) current.status = (sent.status as VideoStatus | null) || null;
      if ("folder" in sent) current.folder = folderIsValid ? String(sent.folder) : null;
      if ("pinned" in sent) current.pinnedAt = sent.pinned ? current.pinnedAt || new Date().toISOString() : null;
      if ("code" in sent && local) current.code = String(sent.code || "").slice(0, 80) || null; // the video code on the Contenido a escala board
      if ("tx" in sent && local) {
        // transcription Claude made on your computer (Parakeet)
        const sentSegments =
          isPlainObject(sent.tx) && Array.isArray(sent.tx.segments)
            ? (sent.tx.segments as Record<string, unknown>[])
            : [];
        const segments = sentSegments
          .slice(0, 20000)
          .map((segment) => ({
            s: Number((Number(segment?.s) || 0).toFixed(2)),
            e: Number((Number(segment?.e) || 0).toFixed(2)),
            t: String(segment?.t || "").slice(0, 2000),
          }))
          .filter((segment) => segment.t);
        current.tx = segments.length
          ? {
              status: "done",
              text: segments.map((segment) => segment.t).join(" "),
              segments,
              at: new Date().toISOString(),
            }
          : null;
      }
      // owner settings for whoever watches the link (18-11): booleans only; whatever does not come stays as it was (by default, everything allowed)
      if ("settings" in sent) {
        const asked = isPlainObject(sent.settings) ? sent.settings : {};
        const before = current.settings || ({} as Partial<ShareSettings>);
        const settings = {} as ShareSettings;
        for (const key of ["tx", "com", "dl"] as const)
          settings[key] = typeof asked[key] === "boolean" ? asked[key] : before[key] !== false;
        current.settings = settings;
      }
    });
    if (!meta) fail(404, "no existe");
    const kind = STATUS_CHANGES[meta.status || ""];
    // 21-11: «Claude atento»
    if ("status" in sent && kind && meta.status !== previousStatus)
      await notifyWatch(c.env, c.executionCtx as never, {
        kind,
        vid: meta.vid,
        title: meta.title,
        skill: meta.skill || null,
      });
    return metaAnswer(c, meta);
  })
  // ---- comment dictation: short audio → text with Whisper (free on Workers AI) ----
  .post("/api/dictate", async (c) => {
    if (!c.env.AI && !c.env.DEV_AI_TOKEN) fail(501, "sin IA"); // the browser's live dictation is enough
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length < 500 || bytes.length > MAX_DICTATION_BYTES) fail(400, "audio inválido");
    try {
      const answer = await runWhisper(c.env, { audio: base64Of(bytes), language: "es" });
      return sendJson(c, { text: String(answer?.text || "").trim() });
    } catch (dictateError) {
      console.error("review:dictate Whisper no transcribió el audio", dictateError);
      fail(500, String((dictateError as Error)?.message || dictateError));
    }
  })
  .post(`/api/reply/${VID}`, jsonBody<{ cid: string; name: string; text: string }>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const ownerName = c.get("ownerName");
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      const comment = commentOf(current, sent.cid);
      if (!sent.text || !sent.name) fail(400, "faltan datos");
      colorFor(current, sent.name, ownerName);
      (comment.replies ||= []).push({
        name: personName(sent.name),
        text: replyText(sent.text),
        at: new Date().toISOString(),
      });
    });
    return metaAnswer(c, meta);
  })
  .post(`/api/resolve/${VID}`, jsonBody<{ cid: string; resolved: boolean; name?: string }>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      const comment = commentOf(current, sent.cid);
      comment.resolved = !!sent.resolved;
      comment.resolvedBy = personName(sent.name);
    });
    return metaAnswer(c, meta);
  })
  // edit: the author (same name) or the owner
  .patch(`/api/comment/${VID}`, jsonBody<CommentSent & { cid: string }>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const owner = !!c.get("user");
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      const comment = commentOf(current, sent.cid);
      if (
        !owner &&
        String(sent.name || "")
          .trim()
          .toLowerCase() !== comment.name.trim().toLowerCase()
      )
        fail(403, "solo quien lo escribió puede editarlo");
      if (sent.text != null) comment.text = commentText(sent.text);
      if (sent.t != null) {
        comment.t = Math.max(0, Number(sent.t) || 0);
        comment.out = sent.out != null && Number(sent.out) > comment.t ? Number(sent.out) : null;
      }
      if (sent.draw != null) comment.draw = cleanDraw(sent.draw);
      if ("pin" in sent) comment.pin = cleanPin(sent.pin);
      if ("verdict" in sent) comment.verdict = cleanVerdict(sent.verdict);
      comment.edited = new Date().toISOString();
    });
    return metaAnswer(c, meta);
  })
  .delete(`/api/comment/${VID}`, requireOwner, queryOf<{ cid: string }>(), async (c) => {
    const cid = c.req.query("cid");
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      const before = (current.comments || []).length;
      current.comments = (current.comments || []).filter((comment) => comment.id !== cid);
      if (current.comments.length === before) return false;
    });
    return metaAnswer(c, meta);
  })
  .post(`/api/view/${VID}`, async (c) => {
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      current.views = (current.views || 0) + 1;
    });
    return metaAnswer(c, meta);
  })
  .post(`/api/comment/${VID}`, jsonBody<CommentSent>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const ownerName = c.get("ownerName");
    const meta = await editExistingMeta(c.env, videoIdParam(c), (current) => {
      const draw = cleanDraw(sent.draw);
      const pin = cleanPin(sent.pin);
      if ((!sent.text && !draw.length && !pin) || !sent.name) fail(400, "faltan datos");
      const at = Math.max(0, Number(sent.t) || 0);
      const out = sent.out != null && Number(sent.out) > at ? Number(sent.out) : null;
      (current.comments ||= []).push({
        id: crypto.randomUUID().slice(0, 8),
        name: personName(sent.name),
        color: colorFor(current, sent.name, ownerName),
        text: commentText(sent.text),
        t: at,
        out,
        draw,
        pin,
        verdict: cleanVerdict(sent.verdict),
        replies: [],
        resolved: false,
        at: new Date().toISOString(),
      });
    });
    return metaAnswer(c, meta);
  });
