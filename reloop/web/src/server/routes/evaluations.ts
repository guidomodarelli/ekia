/** What a measured video teaches, and the next test. */
import { Hono } from "hono";
import type { ExperimentRequest } from "../../comun/evaluations.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrNull, sendJson } from "../http.ts";
import { requireOwner, videoIdParam } from "../middleware.ts";
import { readEvaluations, saveExperiment } from "../storage/evaluations.ts";
import { ofLibraryVideo } from "./outcomes.ts";

const path = "/api/evaluations/:vid";

export const evaluationRoutes = new Hono<ReloopEnv>()
  .use(path, requireOwner, ofLibraryVideo)
  .get(path, async (c) => sendJson(c, await readEvaluations(c.env, videoIdParam(c))))
  .post(path, jsonBody<ExperimentRequest>(), async (c) => {
    const sent = objectOrNull(c.req.valid("json"));
    if (!sent) return fail(400, "Falta la prueba.");
    return sendJson(c, await saveExperiment(c.env, videoIdParam(c), sent));
  });
