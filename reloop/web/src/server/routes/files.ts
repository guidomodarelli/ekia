/** The files: a video's thumbnail (`/thumb/<id>`), its screen video (`/raw/<id>`) and its camera (`/cam/<id>`), by ranges. */
import type { Context } from "hono";
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";

const VID = ":vid{[a-f0-9]{10}}";
/** Open range from a browser: 8 MB at a time. The browser asks again for what follows, and play and seeking start right away. */
const BROWSER_RANGE_BYTES = 8 * 1048576;

/** A video file, whole or by the range the browser (or ffmpeg) asks for. */
async function serveFile(c: Context<ReloopEnv>, folder: "v" | "c") {
  const vid = c.req.param("vid") ?? "";
  // cors (4-11): the GHL classroom imports the videos from this link with the owner's browser, so any page can read them
  // (they are public with the link anyway). nosniff: the browser respects the stored type.
  const headers: Record<string, string> = { "access-control-allow-origin": "*", "x-content-type-options": "nosniff" };
  const key = `${folder}/${vid}`;
  const head = await c.env.VIDEOS.head(key);
  if (!head) return c.text("No existe", 404);
  const type = head.httpMetadata?.contentType || "video/webm";
  // whatever is not audio, video or photo never runs as a page (Safari needs its media controls)
  if (!/^(video|audio)\/|^image\/(jpeg|png|webp|gif)$/i.test(type.split(";")[0]!.trim()))
    headers["content-security-policy"] = "sandbox";
  if (c.req.query("download"))
    headers["content-disposition"] = `attachment; filename="reloop-${vid}.${type.includes("mp4") ? "mp4" : "webm"}"`;
  const range = c.req.header("range");
  const asked = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
  if (asked) {
    const [, from = "", to = ""] = asked;
    const start = from === "" ? head.size - Number(to) : Number(from);
    let end = from !== "" && to ? Number(to) : head.size - 1;
    end = Math.min(end, head.size - 1);
    // On your computer the local store prepares the whole requested span before sending the first byte (with a video of hundreds
    // of MB, a few seconds each time). Browsers only: ffmpeg (the feedback frames) and other tools keep receiving the whole span.
    const fromBrowser =
      /Mozilla\//.test(c.req.header("user-agent") || "") ||
      /^(video|audio)$/.test(c.req.header("sec-fetch-dest") || "");
    if (from !== "" && !to && fromBrowser) end = Math.min(end, start + BROWSER_RANGE_BYTES - 1);
    const part = await c.env.VIDEOS.get(key, { range: { offset: start, length: end - start + 1 } });
    if (!part) return c.text("No existe", 404);
    return c.body(part.body as never, 206, {
      ...headers,
      "content-type": type,
      "accept-ranges": "bytes",
      "content-range": `bytes ${start}-${end}/${head.size}`,
      "content-length": String(end - start + 1),
    });
  }
  const whole = await c.env.VIDEOS.get(key);
  if (!whole) return c.text("No existe", 404);
  return c.body(whole.body as never, 200, {
    ...headers,
    "content-type": type,
    "accept-ranges": "bytes",
    "content-length": String(whole.size),
  });
}

export const fileRoutes = new Hono<ReloopEnv>()
  .get(`/thumb/${VID}`, async (c) => {
    const thumbnail = await c.env.VIDEOS.get(`t/${c.req.param("vid")}`);
    if (!thumbnail) return c.text("sin miniatura", 404);
    return c.body(thumbnail.body as never, 200, {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=86400",
    });
  })
  .get(`/raw/${VID}`, (c) => serveFile(c, "v"))
  .get(`/cam/${VID}`, (c) => serveFile(c, "c"));
