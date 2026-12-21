/**
 * The pages: the React app (`reloop-app.html`) on the routes of `web/public/app-routes.json`, with its `<head>` built here
 * (link previews do not run JavaScript): what goes between the `reloop:head` marks, and the local script right after
 * `<head>`. `/v/<id>` gets the video's title and link preview, only for a video that exists. Everything else is a static
 * file (or the 404 page) from `env.ASSETS`.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import APP_ROUTES from "../../../public/app-routes.json";
import type { ReloopEnv } from "../env.ts";
import { getMeta, type VideoMeta } from "../storage/video-meta.ts";

const APP_SHELL = "/reloop-app.html";
const APP_HEAD_REGION = /<!--reloop:head-->[\s\S]*?<!--\/reloop:head-->/;

/** One migrated route: the public URL with TanStack Router's syntax (`/v/$id`) and its `<title>` without « | Reloop». */
interface AppRoute {
  path: string;
  title: string;
}

/** The route of `app-routes.json` `pathname` belongs to, or null. A `$name` segment matches any non-empty one (the same rule as `reloop.py dev`). */
export function appRouteFor(pathname: string): AppRoute | null {
  const wanted = pathname.split("/");
  return (
    (APP_ROUTES.routes as AppRoute[]).find((route) => {
      const pattern = route.path.split("/");
      return (
        pattern.length === wanted.length &&
        pattern.every((segment, index) => (segment.startsWith("$") ? wanted[index] !== "" : segment === wanted[index]))
      );
    }) ?? null
  );
}

/** What goes inside `<title>` and `content=""`: no tags, no quotes. */
const headText = (text: unknown) => String(text).replace(/[<>&"]/g, "");
const titleHead = (title: string) => `<title>${headText(title)} | Reloop</title>`;
/** `/v/<id>`: the video's title and its link preview. */
function videoHead(meta: VideoMeta, origin: string): string {
  const title = headText(meta.title);
  return (
    `<title>${title} · Reloop</title><meta property="og:title" content="${title}"><meta property="og:description" content="Video para revisar">` +
    `<meta property="og:image" content="${origin}/thumb/${meta.vid}"><meta name="twitter:card" content="summary_large_image">`
  );
}

/** On the computer, the page knows it is local and who the owner is (no login): `comun.js` reads it while the page is read. */
const localScript = (ownerName: string) =>
  `<script>window.RELOOP_LOCAL=1;window.RELOOP_OWNER=${JSON.stringify(ownerName)};try{localStorage.setItem("auth_token","local");localStorage.getItem("reviewer_name")||localStorage.setItem("reviewer_name",window.RELOOP_OWNER)}catch(e){}</script>`;

async function serveApp(c: Context<ReloopEnv>, head: string): Promise<Response> {
  const shell = await c.env.ASSETS.fetch(new URL(APP_SHELL, c.req.url).toString());
  if (!shell.ok) return shell as unknown as Response;
  const page = await shell.text();
  if (!APP_HEAD_REGION.test(page)) {
    console.error(`pages:serveApp ${APP_SHELL} no tiene las marcas reloop:head`);
    return c.text(
      `serveApp: ${APP_SHELL} no tiene las marcas <!--reloop:head--> … <!--/reloop:head-->. Revisá reloop/web/reloop-app.html y compilá con: python tools/reloop.py build`,
      500,
    );
  }
  const withHead = page.replace(APP_HEAD_REGION, () => head); // a function: a title with $& or $1 stays as is
  const html =
    c.env.LOCAL_MODE === "1"
      ? withHead.replace("<head>", () => `<head>${localScript(c.get("ownerName"))}`)
      : withHead.replace("<head>", "<head><script>window.RELOOP_LOCAL=0</script>");
  return c.body(html, 200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
}

export const pageRoutes = new Hono<ReloopEnv>()
  // the video page is the React app (web/src/app/routes/video)
  .get("/v/:vid{[a-f0-9]{10}}", async (c) => {
    const meta = await getMeta(c.env, c.req.param("vid"));
    if (!meta) return c.text("Este video no existe o fue borrado.", 404);
    return serveApp(c, videoHead(meta, new URL(c.req.url).origin));
  })
  .all("*", async (c) => {
    const { pathname, searchParams } = new URL(c.req.url);
    const legacyFolder =
      pathname === "/" && (c.env.LOCAL_MODE !== "1" || searchParams.has("carpeta") || searchParams.has("estado"));
    // /v/<id> goes above: the app only for a video that exists
    const route = pathname.split("/")[1] === "v" ? null : appRouteFor(legacyFolder ? "/biblioteca" : pathname);
    if (route) return serveApp(c, titleHead(route.title));
    return c.env.ASSETS.fetch(c.req.raw as never) as unknown as Response;
  });
