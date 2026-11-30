/** Who is asking (`/api/me`), logging in off the computer (`/api/login`) and which server this is (`/api/server-build`). */
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { logIn } from "../session.ts";

export const sessionRoutes = new Hono<ReloopEnv>()
  // reloop.py build asks it to know when wrangler is already serving the new server, and only then removes the files
  // that are gone (tools/reloop_build.py). The id is a hash of the compiled server (vite-plugins/server-build.ts).
  .get("/api/server-build", (c) => sendJson(c, { id: RELOOP_SERVER_BUILD }))
  .post("/api/login", jsonBody<{ email: string; password: string }>(), async (c) => {
    const body = objectOrEmpty(c.req.valid("json"));
    const session = await logIn(c.env, body.email, body.password);
    if (!session) fail(401, "Mail o contraseña incorrectos");
    return sendJson(c, session);
  })
  .get("/api/me", (c) => {
    const user = c.get("user");
    if (!user) fail(401, "no");
    return sendJson(c, user);
  });
