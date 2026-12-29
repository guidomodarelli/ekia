/**
 * What Faro has to keep in mind in an idea or a script (`comun/preferences.ts`). The person saves, ignores and takes
 * off. The kit reads it and says who a document is for.
 */
import { createMiddleware } from "hono/factory";
import { Hono } from "hono";
import type { PreferenceDraft } from "../../comun/preferences.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  documentPreferences,
  ignoreSuggestion,
  nameOwner,
  preferencesOfOwner,
  removePreference,
  savePreference,
} from "../storage/preferences.ts";
import { signatureOf } from "../storage/revisions.ts";
import { liveDocument } from "./history.ts";

const ONLY_THE_PERSON =
  "Las preferencias las guarda, ignora o quita la persona, desde Reloop. Si ves una corrección repetida, contásela en tu respuesta.";

const onlyThePerson = createMiddleware<ReloopEnv>(async (c, next) => {
  if (signatureOf(c.req).author === "claude") fail(403, ONLY_THE_PERSON);
  await next();
});

export const preferencesRoutes = new Hono<ReloopEnv>()
  .use("/api/preferences", onlyOnTheComputer, requireOwner)
  .use("/api/preferences/*", onlyOnTheComputer, requireOwner)
  .get("/api/preferences", async (c) => sendJson(c, await preferencesOfOwner(c.env, c.req.query("owner"))))
  .get("/api/preferences/:kind/:id", async (c) => sendJson(c, await documentPreferences(c.env, await liveDocument(c))))
  .put("/api/preferences/:kind/:id/owner", jsonBody<{ owner: string }>(), async (c) => {
    const { kind, document } = await liveDocument(c);
    const { owner } = objectOrEmpty(c.req.valid("json"));
    return sendJson(c, await nameOwner(c.env, kind, document.id, owner, signatureOf(c.req).author));
  })
  .put(
    "/api/preferences/:kind/:id/ignored",
    onlyThePerson,
    jsonBody<{ key: string; ignored: boolean }>(),
    async (c) => {
      const sent = objectOrEmpty(c.req.valid("json"));
      return sendJson(c, await ignoreSuggestion(c.env, await liveDocument(c), sent));
    },
  )
  .post("/api/preferences/:kind/:id", onlyThePerson, jsonBody<PreferenceDraft>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    return sendJson(c, await savePreference(c.env, await liveDocument(c), sent));
  })
  .delete("/api/preferences/:kind/:id/:preference", onlyThePerson, async (c) =>
    sendJson(c, await removePreference(c.env, await liveDocument(c), c.req.param("preference"))),
  );
