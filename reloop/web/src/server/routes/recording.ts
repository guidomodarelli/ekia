/**
 * Local recording sessions, accessible through the same owner and phone door as Guiones.
 * @module recording
 */
import { Hono } from "hono";
import type { Bindings, ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import { isScriptId, nextEdited, type Script } from "../storage/preproduction.ts";
import { applyRecordingCommand, recordingView, type RecordingCommand } from "../storage/recording-session.ts";
import { signatureOf } from "../storage/revisions.ts";
import { changeScript, scriptKey } from "../storage/script-documents.ts";
import { recordingTakes, recordingVideo } from "../storage/recording-takes.ts";
import { isVideoId } from "../storage/video-meta.ts";

const MISSING_SCRIPT = "No encontré el guion. Volvé a Guiones para elegir otro.";

async function readScript(env: Bindings, id: string) {
  if (!isScriptId(id)) fail(404, MISSING_SCRIPT);
  const stored = await env.VIDEOS.get(scriptKey(id));
  if (!stored) fail(404, MISSING_SCRIPT);
  return stored.json<Script>();
}

export const recordingRoutes = new Hono<ReloopEnv>()
  .use("/api/recording/*", onlyOnTheComputer, requireOwner)
  .get("/api/recording/:id/takes", async (context) => {
    const script = await readScript(context.env, context.req.param("id"));
    return sendJson(context, await recordingTakes(context.env, script));
  })
  .get("/api/recording/:id", async (context) => {
    const script = await readScript(context.env, context.req.param("id"));
    return sendJson(context, recordingView(script));
  })
  .post("/api/recording/:id", jsonBody<RecordingCommand & { version: number }>(), async (context) => {
    const id = context.req.param("id");
    if (!isScriptId(id)) fail(404, MISSING_SCRIPT);
    const sent = objectOrEmpty(context.req.valid("json"));
    const linkingVideo = (sent.action === "video" && sent.linked === true) || sent.action === "support-video";
    if (linkingVideo && isVideoId(sent.videoId)) {
      const video = await recordingVideo(context.env, sent.videoId);
      if (!video) fail(404, "Ese video ya no está en la biblioteca. Elegí otra toma.");
    }
    const saved = await changeScript(
      context.env,
      id,
      (script) => {
        if (!script) fail(404, MISSING_SCRIPT);
        const changed = applyRecordingCommand(script, sent);
        changed.editado = nextEdited(script.editado);
        return changed;
      },
      signatureOf(context.req),
    );
    return sendJson(context, recordingView(saved));
  });
