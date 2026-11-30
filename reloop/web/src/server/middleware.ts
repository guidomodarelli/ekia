/** What every request goes through before its route, and the checks routes share. */
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { ReloopEnv } from "./env.ts";
import { fail, sendJsonStatus } from "./http.ts";
import { ownerNameOf, userFrom } from "./session.ts";
import { isVideoId } from "./storage/video-meta.ts";

/** The phone's door (`tools/phone.py`) adds it with `PHONE_DOOR_KEY`, which only the door and Reloop know. */
export const PHONE_DOOR_HEADER = "x-phone-door";
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
const SAFE_METHODS = ["GET", "HEAD"];

/**
 * On the computer, only from this computer: another site open in the browser cannot touch your videos. From your phone
 * you come in through the kit's door (`phone.py`): it asks for the code you see on the computer and adds the door key.
 * Writes only from Reloop's own pages (same origin).
 */
export const onlyFromThisComputer = createMiddleware<ReloopEnv>(async (c, next) => {
  if (c.env.LOCAL_MODE === "1") {
    const url = new URL(c.req.url);
    const viaPhoneDoor = !!c.env.PHONE_DOOR_KEY && c.req.header(PHONE_DOOR_HEADER) === c.env.PHONE_DOOR_KEY;
    if (!viaPhoneDoor && !LOCAL_HOST.test(url.host)) {
      return c.text("Reloop solo funciona en esta compu.", 403);
    }
    const origin = c.req.header("origin");
    if (origin && origin !== url.origin && !SAFE_METHODS.includes(c.req.method)) {
      return sendJsonStatus(c, { error: "origen no permitido" }, 403);
    }
  }
  await next();
});

/** Who is asking (and the owner's name), for every route. */
export const withSession = createMiddleware<ReloopEnv>(async (c, next) => {
  const ownerName = ownerNameOf(c.env);
  c.set("ownerName", ownerName);
  c.set("user", await userFrom(c.req.raw, c.env, ownerName));
  await next();
});

/** Only the owner (on the computer, always; off it, with a session): else 401. */
export const requireOwner = createMiddleware<ReloopEnv>(async (c, next) => {
  if (!c.get("user")) fail(401, "clave incorrecta");
  await next();
});

/** The routes that exist only on the computer (`LOCAL_MODE=1`): off it they are unknown routes. */
export const onlyOnTheComputer = createMiddleware<ReloopEnv>(async (c, next) => {
  if (c.env.LOCAL_MODE !== "1") fail(404, unknownRouteMessage(c.req.method, new URL(c.req.url).pathname));
  await next();
});

/** The 404 of an API route that does not exist. */
export const unknownRouteMessage = (method: string, pathname: string) => `Ruta desconocida: ${method} ${pathname}`;

/**
 * The `:vid` of the path when it is a video id (10 hex); else the request is an unknown route (404), as it always was.
 * The check lives here and not in the path pattern so the typed client sees plain `:vid` params.
 */
export function videoIdParam(c: Context<ReloopEnv>): string {
  const vid = c.req.param("vid");
  if (!isVideoId(vid)) fail(404, unknownRouteMessage(c.req.method, new URL(c.req.url).pathname));
  return vid;
}
