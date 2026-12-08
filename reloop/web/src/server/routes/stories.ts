/**
 * Historias (`/api/stories`): short sequences of screens for Instagram stories. Claude saves them with
 * `tools/stories.py` (`POST` for a new one, `PUT` to replace one, always the whole story); the page (`/stories`)
 * corrects them (`PATCH` with the `updatedAt` it had: a 409 with the current story when it changed meanwhile) and
 * uploads the photo or video of each screen. Only on the computer, only the owner. A wrong body answers 400 with the
 * reason; a story or a script that is not there, 404.
 *
 * Deleting moves the story to the trash for 7 days (its files stay with it) and `POST /api/stories/:id/restore` brings it
 * back. `GET /api/stories?scriptId=…` lists the stories that go with a script: the script keeps nothing.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import { parseByteRange } from "../byte-range.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, queryOf, sendJson, type ReceivedJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  MISSING_STORY,
  editStory,
  editedStory,
  isStoryId,
  mediaIdsIn,
  newStory,
  newStoryId,
  readAllStories,
  readStory,
  replacedStory,
  restoreStory,
  scriptExists,
  trashStory,
  writeStory,
  type StoryChanges,
  type StoryDraft,
} from "../storage/stories.ts";
import { isScriptId } from "../storage/preproduction.ts";
import { contentDispositionOf } from "../storage/script-files.ts";
import { isStoryFileId, openStoryFile, storeStoryFile, uploadedStoryFiles } from "../storage/story-files.ts";

const now = () => new Date().toISOString();

/** The body as it came, or a 400 when it was not JSON. */
function receivedBody(received: ReceivedJson): unknown {
  if (received.malformed)
    fail(400, 'Mandá la historia como un objeto JSON: {"title": "…", "frames": [{"visual": "…", "text": "…"}]}.');
  return received.value;
}

/** The `:id` of the path, or the 404 of a missing story (an id with another shape is never one). */
function storyIdParam(c: Context<ReloopEnv>): string {
  const id = c.req.param("id") ?? "";
  if (!isStoryId(id)) fail(404, MISSING_STORY);
  return id;
}

/**
 * Stops a body that says the story goes with a script that is not there. A script the story already had is not looked up
 * again: it may have been deleted since, and a save that does not change it is not refused for that.
 *
 * @throws a 404 that names the script.
 */
async function assertScriptIsThere(c: Context<ReloopEnv>, body: unknown, keptScriptId: string): Promise<void> {
  const sent = typeof body === "object" && body !== null ? (body as { scriptId?: unknown }).scriptId : undefined;
  if (typeof sent !== "string" || !sent || sent === keptScriptId) return;
  // a value that is not the id of a script is the body's own 400, said when the body is checked
  if (!isScriptId(sent)) return;
  if (!(await scriptExists(c.env, sent))) fail(404, `Ese guion no existe (¿lo borraste?): ${sent.slice(0, 40)}`);
}

const MEDIA_HEADERS = { "x-content-type-options": "nosniff", "cache-control": "private, max-age=300" } as const;

export const storiesRoutes = new Hono<ReloopEnv>()
  .use("/api/stories", onlyOnTheComputer, requireOwner)
  .use("/api/stories/*", onlyOnTheComputer, requireOwner)
  .get("/api/stories", queryOf<{ scriptId?: string }>(), async (c) => {
    const scriptId = c.req.query("scriptId");
    const stories = await readAllStories(c.env);
    return sendJson(c, {
      stories: scriptId === undefined ? stories : stories.filter((story) => story.scriptId === scriptId),
    });
  })
  .post("/api/stories", jsonBody<StoryDraft>(), async (c) => {
    const body = receivedBody(c.req.valid("json"));
    await assertScriptIsThere(c, body, "");
    const id = newStoryId();
    const story = newStory(body, id, now(), await uploadedStoryFiles(c.env, id, mediaIdsIn(body)));
    await writeStory(c.env, story);
    return sendJson(c, story);
  })
  .get("/api/stories/:id", async (c) => {
    const story = await readStory(c.env, storyIdParam(c));
    if (!story) fail(404, MISSING_STORY);
    return sendJson(c, story);
  })
  .put("/api/stories/:id", jsonBody<StoryDraft>(), async (c) => {
    const id = storyIdParam(c);
    const body = receivedBody(c.req.valid("json"));
    await assertScriptIsThere(c, body, (await readStory(c.env, id))?.scriptId ?? "");
    const uploaded = await uploadedStoryFiles(c.env, id, mediaIdsIn(body));
    return sendJson(c, await editStory(c.env, id, (existing) => replacedStory(existing, body, now(), uploaded)));
  })
  .patch("/api/stories/:id", jsonBody<StoryChanges>(), async (c) => {
    const id = storyIdParam(c);
    const body = receivedBody(c.req.valid("json"));
    await assertScriptIsThere(c, body, (await readStory(c.env, id))?.scriptId ?? "");
    const uploaded = await uploadedStoryFiles(c.env, id, mediaIdsIn(body));
    return sendJson(c, await editStory(c.env, id, (existing) => editedStory(existing, body, now(), uploaded)));
  })
  .delete("/api/stories/:id", async (c) => {
    const id = storyIdParam(c);
    await trashStory(c.env, id, now());
    return sendJson(c, { ok: true as const, id });
  })
  .post("/api/stories/:id/restore", async (c) => {
    const id = storyIdParam(c);
    return sendJson(c, await restoreStory(c.env, id));
  })
  // the photo or video of a screen: uploaded as it is (the body is the file), named afterwards by the screen
  .post("/api/stories/:id/files", queryOf<{ name?: string }>(), async (c) => {
    const id = storyIdParam(c);
    if (!(await readStory(c.env, id))) fail(404, MISSING_STORY);
    const media = await storeStoryFile(
      c.env,
      id,
      c.req.query("name") ?? "",
      c.req.raw.body as ReadableStream<Uint8Array> | null,
      Number(c.req.header("content-length")) || 0,
    );
    return sendJson(c, media);
  })
  // a photo or video of the story, whole or by the range the browser asks for (a video seeks with it)
  .get("/api/stories/:id/files/:fileId", queryOf<{ download?: string }>(), async (c) => {
    const id = storyIdParam(c);
    const fileId = c.req.param("fileId") ?? "";
    if (!isStoryFileId(fileId)) fail(404, "No encontrado");
    if (!(await readStory(c.env, id))) fail(404, MISSING_STORY);
    const file = await openStoryFile(c.env, id, fileId);
    if (!file) fail(404, "Ese archivo ya no está guardado: subilo de nuevo desde la historia");
    const headers: Record<string, string> = {
      ...MEDIA_HEADERS,
      "content-type": file.type,
      "content-disposition": contentDispositionOf(file.name, !!c.req.query("download")),
      "accept-ranges": "bytes",
    };
    // a photo never runs as a page
    if (file.type.startsWith("image/")) headers["content-security-policy"] = "default-src 'none'; sandbox";
    const range = parseByteRange(c.req.header("range"), file.size);
    if (range === "unsatisfiable")
      return c.body(null, 416, { ...headers, "content-range": `bytes */${file.size}`, "content-length": "0" });
    if (range) {
      const part = await file.read({ offset: range.start, length: range.end - range.start + 1 });
      if (!part) fail(404, "Ese archivo ya no está guardado: subilo de nuevo desde la historia");
      return c.body(part.body as never, 206, {
        ...headers,
        "content-range": `bytes ${range.start}-${range.end}/${file.size}`,
        "content-length": String(range.end - range.start + 1),
      });
    }
    const whole = await file.read();
    if (!whole) fail(404, "Ese archivo ya no está guardado: subilo de nuevo desde la historia");
    return c.body(whole.body as never, 200, { ...headers, "content-length": String(file.size) });
  });
