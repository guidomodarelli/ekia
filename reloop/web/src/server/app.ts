/**
 * Reloop's server (Reloop del curso Editar con IA): library, review, scripts, Studio and Contenido a escala. It runs only
 * on your computer (`wrangler dev` + local R2), as a Hono app on Cloudflare Workers with static assets.
 *
 * Every request goes first through {@link onlyFromThisComputer} (only this computer or the phone door; writes only from
 * Reloop's own pages) and {@link withSession} (who is asking). Then the route modules, by area, and at the end the pages:
 * the React app on its routes and the static files. An API route that does not exist answers a 404 that names it.
 *
 * `AppType` is what the app's typed client (`hc` in `web/src/app/api/api-client.ts`) is built from: a route, a method or
 * a field that does not match does not compile.
 */
import { Hono } from "hono";
import type { ReloopEnv } from "./env.ts";
import { ApiFailure, sendJsonStatus } from "./http.ts";
import { onlyFromThisComputer, unknownRouteMessage, withSession } from "./middleware.ts";
import { comparisonRoutes } from "./routes/compare.ts";
import { fileRoutes } from "./routes/files.ts";
import { historyRoutes } from "./routes/history.ts";
import { ideasRoutes } from "./routes/ideas.ts";
import { libraryRoutes } from "./routes/library.ts";
import { evaluationRoutes } from "./routes/evaluations.ts";
import { forecastRoutes } from "./routes/forecasts.ts";
import { outcomeRoutes } from "./routes/outcomes.ts";
import { pageRoutes } from "./routes/pages.ts";
import { pausesRoutes } from "./routes/pauses.ts";
import { preproductionRoutes } from "./routes/preproduction.ts";
import { openingNoteRoutes } from "./routes/opening-notes.ts";
import { scriptChatRoutes } from "./routes/script-chat.ts";
import { preferencesRoutes } from "./routes/preferences.ts";
import { productionRoutes } from "./routes/production.ts";
import { recordingRoutes } from "./routes/recording.ts";
import { reviewRoutes } from "./routes/review.ts";
import { scaleRoutes } from "./routes/scale.ts";
import { scenesRoutes } from "./routes/scenes.ts";
import { seriesRoutes } from "./routes/series.ts";
import { sessionRoutes } from "./routes/session.ts";
import { storiesRoutes } from "./routes/stories.ts";
import { skillsRoutes } from "./routes/skills.ts";
import { studioRoutes } from "./routes/studio.ts";
import { uploadRoutes } from "./routes/upload.ts";
import { watchRoutes } from "./routes/watch.ts";

/** The API, typed: what the app's client knows. */
const api = new Hono<ReloopEnv>()
  .route("/", sessionRoutes)
  .route("/", skillsRoutes)
  .route("/", scriptChatRoutes)
  .route("/", openingNoteRoutes)
  .route("/", preproductionRoutes)
  .route("/", productionRoutes)
  .route("/", recordingRoutes)
  .route("/", ideasRoutes)
  .route("/", historyRoutes)
  .route("/", preferencesRoutes)
  .route("/", seriesRoutes)
  .route("/", storiesRoutes)
  .route("/", studioRoutes)
  .route("/", scaleRoutes)
  .route("/", watchRoutes)
  .route("/", uploadRoutes)
  .route("/", libraryRoutes)
  .route("/", outcomeRoutes)
  .route("/", forecastRoutes)
  .route("/", evaluationRoutes)
  .route("/", comparisonRoutes)
  .route("/", reviewRoutes)
  .route("/", pausesRoutes)
  .route("/", scenesRoutes);

/** The routes of the API, for the app's typed client. */
export type AppType = typeof api;

export const app = new Hono<ReloopEnv>()
  .use(onlyFromThisComputer, withSession)
  .route("/", api)
  .all("/api/*", (c) =>
    sendJsonStatus(c, { error: unknownRouteMessage(c.req.method, new URL(c.req.url).pathname) }, 404),
  )
  .route("/", fileRoutes)
  .route("/", pageRoutes)
  .onError((caughtError, c) => {
    if (caughtError instanceof ApiFailure) return sendJsonStatus(c, caughtError.body, caughtError.status);
    const pathname = new URL(c.req.url).pathname;
    console.error(`reloop: ${c.req.method} ${pathname} falló`, caughtError);
    return sendJsonStatus(
      c,
      {
        error: `Algo falló en Reloop (${c.req.method} ${pathname}): ${String(caughtError?.message || caughtError).slice(0, 200)}`,
      },
      500,
    );
  });
