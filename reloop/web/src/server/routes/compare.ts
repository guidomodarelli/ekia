/** The owner's side-by-side review of two library edits. */
import { Hono } from "hono";
import {
  EDIT_DIMENSIONS,
  LETTERS,
  REASON_LIMIT,
  sharedDuration,
  validInterval,
  type Comparison,
  type SelectionRequest,
} from "../../comun/comparison.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, isPlainObject, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { requireOwner } from "../middleware.ts";
import { comparisonBrief } from "../storage/comparison-brief.ts";
import { checkMedia, MEDIA_CHANGED, readComparison, saveSelection } from "../storage/comparisons.ts";
import { withinLimit } from "../storage/document-text.ts";
import { readRevision, readPair, missingEdit } from "../storage/comparison-data.ts";

const pairPath = "/api/compare/:baseId/:alternativeId";
const revisionPath = `${pairPath}/revisions/:revision` as const;
function readSelection(input: Record<string, unknown>, duration: number) {
  const { revision, start, end, choices, reason } = input;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
    fail(400, "Falta la revisión de la comparación.");
  if (typeof start !== "number" || typeof end !== "number" || !validInterval(start, end, duration))
    fail(400, "Elegí un tramo válido dentro de las dos ediciones.");
  if (
    !isPlainObject(choices) ||
    !Object.keys(choices).length ||
    Object.entries(choices).some(
      ([dimension, source]) =>
        !Object.hasOwn(EDIT_DIMENSIONS, dimension) || typeof source !== "string" || !Object.hasOwn(LETTERS, source),
    )
  )
    fail(400, "Indicá qué querés conservar de cada edición.");
  if (typeof reason !== "string" || !reason.trim()) fail(400, "Contá el motivo de la decisión.");
  const saidReason = withinLimit(reason.trim(), REASON_LIMIT, "El motivo");
  return { revision, selection: { start, end, choices, reason: saidReason } };
}

export const comparisonRoutes = new Hono<ReloopEnv>()
  .use("/api/compare/*", requireOwner)
  .get(pairPath, async (context) => {
    const { baseId, alternativeId } = context.req.param();
    const pair = await readPair(context.env, baseId, alternativeId);
    const { revision, review } = await readComparison(context.env, pair);
    return sendJson<Comparison>(context, { ...pair, revision, history: review.history });
  })
  .get(revisionPath, async (context) => {
    const { review, target } = await readRevision(context.env, context.req.param());
    return sendJson(context, comparisonBrief(review, target, review.history));
  })
  .get(`${revisionPath}/media/:source`, async (context) => {
    const { source } = context.req.param();
    if (source !== "base" && source !== "alternative") fail(404, missingEdit);
    const { review } = await readRevision(context.env, context.req.param());
    const video = review[source];
    // A replacement between the metadata check and this read must not reach the renderer.
    const file = await context.env.VIDEOS.get(`v/${video.id}`, { onlyIf: { etagMatches: video.etag } });
    if (!file) fail(404, missingEdit);
    if (!("body" in file)) fail(409, MEDIA_CHANGED);
    return context.body(file.body as never, 200, {
      "cache-control": "no-store",
      "content-type": "application/octet-stream",
      "content-length": String(file.size),
      "x-content-type-options": "nosniff",
      etag: file.httpEtag,
    });
  })
  .put(pairPath, jsonBody<SelectionRequest>(), async (context) => {
    const { baseId, alternativeId } = context.req.param();
    const pair = await readPair(context.env, baseId, alternativeId);
    const sent = objectOrEmpty(context.req.valid("json"));
    const { revision, selection } = readSelection(sent, sharedDuration(pair));
    checkMedia(pair, sent.baseEtag, sent.alternativeEtag);
    const saved = await saveSelection(context.env, pair, revision, selection, context.get("user")!.name);
    return sendJson<Comparison>(context, { ...pair, ...saved });
  });
