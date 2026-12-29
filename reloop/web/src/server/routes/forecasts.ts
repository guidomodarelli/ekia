/** What was expected of a video before its numbers. */
import { Hono } from "hono";
import type { ForecastRequest } from "../../comun/forecasts.ts";
import type { Bindings, ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrNull, sendJson } from "../http.ts";
import { requireOwner, videoIdParam } from "../middleware.ts";
import { readForecasts, readMoments, saveForecast } from "../storage/forecasts.ts";
import { isScriptId, type Script } from "../storage/preproduction.ts";
import { confirmRevision } from "../storage/revisions.ts";
import { savedAt, scriptKey } from "../storage/script-documents.ts";
import { ofLibraryVideo } from "./outcomes.ts";

const path = "/api/forecasts/:vid";
const momentsPath = `${path}/moments` as const;
const MISSING_SCRIPT = "Ese guion no existe (¿lo borraste?)";

async function scriptOf(env: Bindings, id: unknown): Promise<Script> {
  if (typeof id !== "string" || !isScriptId(id)) return fail(400, "Elegí de qué guion salió este video.");
  return (await (await env.VIDEOS.get(scriptKey(id)))?.json<Script>()) ?? fail(404, MISSING_SCRIPT);
}

export const forecastRoutes = new Hono<ReloopEnv>()
  .use(path, requireOwner, ofLibraryVideo)
  .use(momentsPath, requireOwner, ofLibraryVideo)
  .get(path, async (c) => sendJson(c, await readForecasts(c.env, videoIdParam(c))))
  .get(momentsPath, async (c) => sendJson(c, await readMoments(c.env, videoIdParam(c), c.req.query("forecast"))))
  .post(path, jsonBody<ForecastRequest>(), async (c) => {
    const sent = objectOrNull(c.req.valid("json"));
    if (!sent) return fail(400, "Falta la previsión.");
    const script = await scriptOf(c.env, sent.script);
    const confirmed = async () => (await confirmRevision(c.env, "scripts", script, savedAt(script))).number;
    return sendJson(c, await saveForecast(c.env, videoIdParam(c), script, confirmed, sent));
  });
