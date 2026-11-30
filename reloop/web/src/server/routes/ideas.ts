/**
 * Ideas (`/api/ideas`): the ideas the person keeps for later, written or dictated on the page (`/ideas`) or told to
 * Claude, who saves them with `tools/ideas.py`. Only on the computer, only the owner. A wrong body answers 400 with the
 * reason; an idea that is not there, 404.
 *
 * What the page saves is raw (`raw`): it goes to Claude atento as an «Ordenar ideas» change (with the switch on; the ones
 * left raw are handed when it is turned on, `watchPendingJobs`), and Claude organizes it with `ideas.py organize`
 * (`POST /api/ideas/:id/organize`, 409 when it was already organized).
 *
 * «Editar con Claude»: the person talks with Claude about an organized idea (`POST /api/ideas/:id/messages`, 409 for a
 * raw one). Each message goes to Claude atento as an «Editar ideas» change, and Claude answers with `ideas.py reply`
 * (`POST /api/ideas/:id/reply`: the idea's new fields and its message in one step, 409 when nothing waits).
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, sendJson, type ReceivedJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  MISSING_IDEA,
  NOT_A_MESSAGE,
  awaitsClaude,
  editedIdea,
  isIdeaId,
  isRawIdea,
  newIdea,
  newestFirst,
  organizedIdea,
  readIdeas,
  writeIdeas,
  type Idea,
  type ClaudeReply,
  type IdeaChanges,
  type IdeaDraft,
  type IdeaOrganization,
  type PersonMessageDraft,
  type RawIdeaDraft,
  withClaudeReply,
  withPersonMessage,
} from "../storage/ideas.ts";
import { notifyWatch } from "../storage/watch-state.ts";

const NOT_JSON = 'Mandá la idea como un objeto JSON: {"title": "…"}.';

/** The body as it came, or a 400 when it was not JSON (`notJson` says what to send). */
function receivedBody(received: ReceivedJson, notJson = NOT_JSON): unknown {
  if (received.malformed) fail(400, notJson);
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

/**
 * Changes the idea of the path's `:id` and saves the list.
 *
 * @param change the idea → the changed one (it throws the 400 or 409 of a wrong change).
 * @returns the changed idea.
 * @throws the 404 of a missing idea.
 */
async function replaceIdea(c: Context<ReloopEnv>, change: (idea: Idea) => Idea): Promise<Idea> {
  const id = ideaIdParam(c);
  const ideas = await readIdeas(c.env);
  const index = indexOfIdea(ideas, id);
  const changed = change(ideas[index]!);
  await writeIdeas(
    c.env,
    ideas.map((idea, position) => (position === index ? changed : idea)),
  );
  return changed;
}

export const ideasRoutes = new Hono<ReloopEnv>()
  .use("/api/ideas", onlyOnTheComputer, requireOwner)
  .use("/api/ideas/*", onlyOnTheComputer, requireOwner)
  .get("/api/ideas", async (c) => sendJson(c, { ideas: newestFirst(await readIdeas(c.env)) }))
  .post("/api/ideas", jsonBody<IdeaDraft | RawIdeaDraft>(), async (c) => {
    const idea = newIdea(receivedBody(c.req.valid("json")), now());
    await writeIdeas(c.env, [...(await readIdeas(c.env)), idea]);
    // with the switch off nothing is recorded: turning it on hands the ones still raw
    if (isRawIdea(idea)) await notifyWatch(c.env, null, { kind: "idea", n: 1, title: idea.raw });
    return sendJson(c, idea);
  })
  .patch("/api/ideas/:id", jsonBody<IdeaChanges>(), async (c) =>
    sendJson(c, await replaceIdea(c, (idea) => editedIdea(idea, receivedBody(c.req.valid("json")), now()))),
  )
  .post("/api/ideas/:id/organize", jsonBody<IdeaOrganization>(), async (c) =>
    sendJson(c, await replaceIdea(c, (idea) => organizedIdea(idea, receivedBody(c.req.valid("json")), now()))),
  )
  .post("/api/ideas/:id/messages", jsonBody<PersonMessageDraft>(), async (c) => {
    const idea = await replaceIdea(c, (current) =>
      withPersonMessage(current, receivedBody(c.req.valid("json"), NOT_A_MESSAGE), now()),
    );
    // with the switch off nothing is recorded: turning it on hands the conversations still waiting
    if (awaitsClaude(idea)) await notifyWatch(c.env, null, { kind: "chat", n: 1, title: idea.title });
    return sendJson(c, idea);
  })
  .post("/api/ideas/:id/reply", jsonBody<ClaudeReply>(), async (c) =>
    sendJson(c, await replaceIdea(c, (idea) => withClaudeReply(idea, receivedBody(c.req.valid("json")), now()))),
  )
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
