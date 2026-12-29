import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { validateOutcome, type Outcome, type Results } from "../../comun/outcomes.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrNull, sendJson } from "../http.ts";
import { requireOwner, videoIdParam } from "../middleware.ts";
import { findJob } from "../production/job-store.ts";
import { isProductionId } from "../production/workspace.ts";
import { readReference } from "../storage/references.ts";
import { appendResult, measuredVideos, readResults } from "../storage/outcomes.ts";
import { readCapture, storeCapture } from "../storage/outcome-captures.ts";
import { getMeta } from "../storage/video-meta.ts";

const comparisonLimit = 20;
const path = "/api/outcomes/:vid";
const captures = "/api/outcomes/:vid/captures";
export const ofLibraryVideo = createMiddleware<ReloopEnv>(async (c, next) => {
  const video = await getMeta(c.env, videoIdParam(c));
  if (!video || video.trashedAt) fail(404, "El video no está disponible en la biblioteca.");
  await next();
});
export const outcomeRoutes = new Hono<ReloopEnv>()
  .use(path, requireOwner, ofLibraryVideo)
  .use("/api/outcomes/:vid/*", requireOwner, ofLibraryVideo)
  .post(captures, async (c) =>
    sendJson(c, await storeCapture(c.env, videoIdParam(c), new Uint8Array(await c.req.arrayBuffer()))),
  )
  .get("/api/outcomes/:vid/captures/:captureId", async (c) => {
    const capture = await readCapture(c.env, videoIdParam(c), c.req.param("captureId") ?? "");
    return c.body(capture.body as never, 200, {
      "content-type": capture.httpMetadata?.contentType ?? "image/png",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=300",
    });
  })
  .get("/api/outcomes/:vid/reference", async (c) => sendJson(c, await readReference(c.env, videoIdParam(c))))
  .get(path, async (c) => {
    const vid = videoIdParam(c);
    const history = await readResults(c.env, vid);
    const comparable: Results["comparable"] = [];
    if (history[0]) {
      for (const peer of await measuredVideos(c.env, vid)) {
        const [video, [latest]] = await Promise.all([getMeta(c.env, peer), readResults(c.env, peer)]);
        if (video && !video.trashedAt && latest) {
          if (comparable.length === comparisonLimit)
            return sendJson<Results>(c, { history, comparable, truncated: true });
          comparable.push({ ...latest, vid: peer, title: video.title });
        }
      }
    }
    return sendJson<Results>(c, { history, comparable });
  })
  .put(path, jsonBody<{ revision: number; values: Outcome; job?: string; corrects?: number }>(), async (c) => {
    const sent = objectOrNull(c.req.valid("json"));
    if (!sent || typeof sent.revision !== "number" || !Number.isSafeInteger(sent.revision) || sent.revision < 0)
      fail(400, "Falta el número de revisión.");
    const message = validateOutcome(sent.values);
    if (message) fail(400, message);
    if (sent.job !== undefined && !isProductionId(sent.job)) fail(400, "Revisá el identificador del pedido.");
    const { job, corrects } = sent;
    if (corrects !== undefined && (typeof corrects !== "number" || !Number.isSafeInteger(corrects)))
      fail(400, "Revisá qué medición corregís.");
    const vid = videoIdParam(c);
    const reading = job ? (await findJob(c.env, job))?.job : undefined;
    const files = reading?.resources.includes("video:" + vid) ? reading.captures : undefined;
    return sendJson(
      c,
      await appendResult(c.env, vid, sent.revision, sent.values as Outcome, {
        ...(job ? { job } : {}),
        ...(files ? { captures: files } : {}),
        ...(corrects === undefined ? {} : { corrects }),
      }),
    );
  });
