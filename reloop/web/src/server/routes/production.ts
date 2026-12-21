/**
 * Serves the local owner's production workspace to desktop, phone and the kit.
 * @module server/routes/production
 */
import { Hono } from "hono";
import type { Brief, PreferenceDraft } from "../../comun/production/workspace.ts";
import type { ReloopEnv } from "../env.ts";
import { ApiFailure, jsonBody, objectOrEmpty, sendJson, sendJsonStatus } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import { projectKey, savePlan, savePreference, togglePreference, workspaceOf } from "../production/workspace.ts";

export const productionRoutes = new Hono<ReloopEnv>()
  .use("/api/production", onlyOnTheComputer, requireOwner)
  .use("/api/production/*", onlyOnTheComputer, requireOwner)
  .get("/api/production", async (context) => sendJson(context, await workspaceOf(context.env)))
  .put("/api/production/projects/:id", jsonBody<Brief & { revision: number }>(), async (context) =>
    sendJson(
      context,
      await savePlan(
        context.env,
        projectKey(context.req.param("id")),
        objectOrEmpty(context.req.valid("json")),
        context.get("user")!.name,
      ),
    ),
  )
  .put("/api/production/preferences/:id", jsonBody<PreferenceDraft>(), async (context) =>
    sendJson(
      context,
      await savePreference(context.env, context.req.param("id"), objectOrEmpty(context.req.valid("json"))),
    ),
  )
  .patch("/api/production/preferences/:id", jsonBody<{ active: boolean; revision: number }>(), async (context) =>
    sendJson(
      context,
      await togglePreference(context.env, context.req.param("id"), objectOrEmpty(context.req.valid("json"))),
    ),
  )
  .onError((error, context) => {
    if (error instanceof ApiFailure) return sendJsonStatus(context, error.body, error.status);
    console.error("production: error al acceder al almacén local", {
      method: context.req.method,
      operation: context.req.routePath,
      status: 500,
    });
    return sendJsonStatus(
      context,
      { error: "No pude confirmar el cambio en Reloop. Actualizá para ver qué se guardó." },
      500,
    );
  });
