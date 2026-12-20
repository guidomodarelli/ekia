import { Hono } from "hono";
import { validateOutcome, type Outcome, type Results } from "../../comun/outcomes.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrNull, sendJson } from "../http.ts";
import { requireOwner, videoIdParam } from "../middleware.ts";
import { appendResult, cohort, matchingVideos, readResults } from "../storage/outcomes.ts";
import { getMeta } from "../storage/video-meta.ts";

const comparisonLimit = 20;
const path = "/api/outcomes/:vid";
export const outcomeRoutes = new Hono<ReloopEnv>()
  .use(path, requireOwner, async (c, next) => {
    const video = await getMeta(c.env, videoIdParam(c));
    if (!video || video.trashedAt) fail(404, "El video no está disponible en la biblioteca.");
    await next();
  })
  .get(path, async (c) => {
    const vid = videoIdParam(c);
    const history = await readResults(c.env, vid);
    const comparable: Results["comparable"] = [];
    if (history[0]) {
      const group = cohort(history[0].values);
      for await (const peer of matchingVideos(c.env, vid, group)) {
        const [video, [latest]] = await Promise.all([getMeta(c.env, peer), readResults(c.env, peer)]);
        if (video && !video.trashedAt && latest && cohort(latest.values) === group) {
          if (comparable.length === comparisonLimit)
            return sendJson<Results>(c, { history, comparable, truncated: true });
          comparable.push({ ...latest, vid: peer, title: video.title });
        }
      }
    }
    return sendJson<Results>(c, { history, comparable });
  })
  .put(path, jsonBody<{ revision: number; values: Outcome }>(), async (c) => {
    const sent = objectOrNull(c.req.valid("json"));
    if (!sent || typeof sent.revision !== "number" || !Number.isSafeInteger(sent.revision) || sent.revision < 0)
      fail(400, "Falta el número de revisión.");
    const message = validateOutcome(sent.values);
    if (message) fail(400, message);
    return sendJson(c, await appendResult(c.env, videoIdParam(c), sent.revision, sent.values as Outcome));
  });
