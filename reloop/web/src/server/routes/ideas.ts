/**
 * Ideas (`/api/ideas`): the ideas the person keeps for later, written on the page (`/ideas`) or told to Claude, who
 * saves them with `tools/ideas.py`. Only on the computer, only the owner. A wrong body answers 400 with the reason; an
 * idea that is not there, 404.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, sendJson, type ReceivedJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  MISSING_IDEA,
  editedIdea,
  isIdeaId,
  newIdea,
  newestFirst,
  readIdeas,
  writeIdeas,
  type Idea,
  type IdeaChanges,
  type IdeaDraft,
} from "../storage/ideas.ts";

const NOT_JSON = 'Mandá la idea como un objeto JSON: {"title": "…"}.';

/** The body as it came, or a 400 when it was not JSON. */
function receivedBody(received: ReceivedJson): unknown {
  if (received.malformed) fail(400, NOT_JSON);
  return received.value;
}

/** The `:id` of the path, or the 404 of a missing idea (an id with another shape is never one). */
function ideaIdParam(c: Context<ReloopEnv>): string {
  const id = c.req.param("id") ?? "";
  if (!isIdeaId(id)) fail(404, MISSING_IDEA);
  return id;
}

/** The position of the idea in the list, or the 404 of a missing one. */
function indexOfIdea(ideas: Idea[], id: string): number {
  const index = ideas.findIndex((idea) => idea.id === id);
  if (index < 0) fail(404, MISSING_IDEA);
  return index;
}

const now = () => new Date().toISOString();

export const ideasRoutes = new Hono<ReloopEnv>()
  .use("/api/ideas", onlyOnTheComputer, requireOwner)
  .use("/api/ideas/*", onlyOnTheComputer, requireOwner)
  .get("/api/ideas", async (c) => sendJson(c, { ideas: newestFirst(await readIdeas(c.env)) }))
  .post("/api/ideas", jsonBody<IdeaDraft>(), async (c) => {
    const idea = newIdea(receivedBody(c.req.valid("json")), now());
    await writeIdeas(c.env, [...(await readIdeas(c.env)), idea]);
    return sendJson(c, idea);
  })
  .patch("/api/ideas/:id", jsonBody<IdeaChanges>(), async (c) => {
    const id = ideaIdParam(c);
    const ideas = await readIdeas(c.env);
    const index = indexOfIdea(ideas, id);
    const edited = editedIdea(ideas[index]!, receivedBody(c.req.valid("json")), now());
    await writeIdeas(
      c.env,
      ideas.map((idea, position) => (position === index ? edited : idea)),
    );
    return sendJson(c, edited);
  })
  .delete("/api/ideas/:id", async (c) => {
    const id = ideaIdParam(c);
    const ideas = await readIdeas(c.env);
    indexOfIdea(ideas, id);
    await writeIdeas(
      c.env,
      ideas.filter((idea) => idea.id !== id),
    );
    return sendJson(c, { ok: true as const, id });
  });
