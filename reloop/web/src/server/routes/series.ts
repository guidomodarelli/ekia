/**
 * Series (`/api/series`): several reels connected by a topic, one per day. Claude saves them with `tools/series.py`
 * (`POST` for a new one, `PUT` to replace one, always the whole series); the page (`/series`) corrects them
 * (`PATCH` with the `updatedAt` it had: a 409 with the current series when it changed meanwhile). Only on the computer,
 * only the owner. A wrong body answers 400 with the reason; a series that is not there, 404.
 *
 * Deleting moves the series to the trash for 7 days (its scripts stay where they are) and `POST /api/series/:id/restore`
 * brings it back. A script remembers the episode it came from (`episodio_id`, Guiones' PUT); the episode's state is read
 * from it, so nothing about it is saved here.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, sendJson, type ReceivedJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  MISSING_SERIES,
  editedSeries,
  isSeriesId,
  newSeries,
  newSeriesId,
  readAllSeries,
  readSeries,
  replacedSeries,
  restoreSeries,
  trashSeries,
  writeSeries,
  type Series,
  type SeriesChanges,
  type SeriesDraft,
} from "../storage/series.ts";

const now = () => new Date().toISOString();

/** The body as it came, or a 400 when it was not JSON. */
function receivedBody(received: ReceivedJson): unknown {
  if (received.malformed)
    fail(400, 'Mandá la serie como un objeto JSON: {"title": "…", "episodes": [{"topic": "…"}]}.');
  return received.value;
}

/** The `:id` of the path, or the 404 of a missing series (an id with another shape is never one). */
function seriesIdParam(c: Context<ReloopEnv>): string {
  const id = c.req.param("id") ?? "";
  if (!isSeriesId(id)) fail(404, MISSING_SERIES);
  return id;
}

/**
 * Changes the series of the path's `:id`.
 *
 * @param change the stored series → the changed one (it throws the 400 or 409 of a wrong change).
 * @returns the saved series.
 * @throws the 404 of a missing series.
 */
async function replaceSeries(c: Context<ReloopEnv>, change: (existing: Series) => Series): Promise<Series> {
  const existing = await readSeries(c.env, seriesIdParam(c));
  if (!existing) fail(404, MISSING_SERIES);
  const changed = change(existing);
  await writeSeries(c.env, changed);
  return changed;
}

export const seriesRoutes = new Hono<ReloopEnv>()
  .use("/api/series", onlyOnTheComputer, requireOwner)
  .use("/api/series/*", onlyOnTheComputer, requireOwner)
  .get("/api/series", async (c) => sendJson(c, { series: await readAllSeries(c.env) }))
  .post("/api/series", jsonBody<SeriesDraft>(), async (c) => {
    const series = newSeries(receivedBody(c.req.valid("json")), newSeriesId(), now());
    await writeSeries(c.env, series);
    return sendJson(c, series);
  })
  .get("/api/series/:id", async (c) => {
    const series = await readSeries(c.env, seriesIdParam(c));
    if (!series) fail(404, MISSING_SERIES);
    return sendJson(c, series);
  })
  .put("/api/series/:id", jsonBody<SeriesDraft>(), async (c) =>
    sendJson(
      c,
      await replaceSeries(c, (existing) => replacedSeries(existing, receivedBody(c.req.valid("json")), now())),
    ),
  )
  .patch("/api/series/:id", jsonBody<SeriesChanges>(), async (c) =>
    sendJson(c, await replaceSeries(c, (existing) => editedSeries(existing, receivedBody(c.req.valid("json")), now()))),
  )
  .delete("/api/series/:id", async (c) => {
    const id = seriesIdParam(c);
    const existing = await readSeries(c.env, id);
    if (!existing) fail(404, MISSING_SERIES);
    await trashSeries(c.env, existing, now());
    return sendJson(c, { ok: true as const, id });
  })
  .post("/api/series/:id/restore", async (c) => {
    const id = seriesIdParam(c);
    return sendJson(c, await restoreSeries(c.env, id));
  });
