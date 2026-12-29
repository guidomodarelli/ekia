/**
 * Ideas (`/api/ideas`): the ideas the person keeps for later, written or dictated on the page (`/ideas`) or told to
 * Claude, who saves them with `tools/ideas.py`. Only on the computer, only the owner. A wrong body answers 400 with the
 * reason; an idea that is not there, 404.
 *
 * What the page saves is raw (`raw`): it goes to Claude atento as an «Ordenar ideas» change (with the switch on; the ones
 * left raw are handed when it is turned on, `watchPendingJobs`), and Claude organizes it with `ideas.py organize`
 * (`POST /api/ideas/:id/organize`, 409 when it was already organized).
 *
 * «Editar con Faro»: the person talks with Claude about an organized idea (`POST /api/ideas/:id/messages`, 409 for a
 * raw one), takes it back (`…/messages/cancel`) or asks again (`…/messages/retry`). Each message goes to Claude atento as
 * an «Editar ideas» change, and Claude answers with `ideas.py reply` (`POST /api/ideas/:id/reply`: its message and, when
 * it changes the idea, the new fields with the `version` they start from). What it changes waits as a proposal; 409 when
 * nothing waits or the idea changed meanwhile.
 *
 * Relations (`storage/idea-links.ts`): `links` on `POST /api/ideas` and on organize (404 for an idea that is not there),
 * `DELETE /api/ideas/:id/links/:other` removes one by hand, and `POST /api/ideas/:id/merge` merges a raw idea (`from`)
 * or what was said in the chat (`said`) into an existing one, keeping it in `merges`.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import { chatThread } from "./chat-thread.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, isPlainObject, jsonBody, objectOrEmpty, sendJson, type ReceivedJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  MISSING_IDEA,
  editedIdea,
  mergeSource,
  mergedIdea,
  isIdeaId,
  isRawIdea,
  newIdea,
  newestFirst,
  organizedIdea,
  readIdeas,
  changeIdeas,
  type Idea,
  type ClaudeReply,
  type IdeaChanges,
  type IdeaDraft,
  type IdeaOrganization,
  type RawIdeaDraft,
  withClaudeReply,
  withConversation,
} from "../storage/ideas.ts";
import { answerWithProposal } from "../storage/proposal-answers.ts";
import { contentOf, signatureOf, confirmRevision, deleteHistory, versionOf } from "../storage/revisions.ts";
import { NOT_LINKED, linksTo, withoutLinksTo, type IdeaMergeDraft } from "../storage/idea-links.ts";
import type { AssistantProvider } from "../../comun/assistant-provider.ts";
import { versionStamp } from "../../comun/document-selection.ts";
import { waitingFor, type ChatMessage, type ChatMessageDraft } from "../../comun/document-chat.ts";
import {
  NOT_A_MESSAGE,
  askedAgain,
  chatFor,
  withPersonMessage,
  withoutWaiting,
  type TalkedDocument,
} from "../storage/document-chat.ts";
import { currentProvider, notifyWatch } from "../storage/watch-state.ts";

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

const CHANGED_MEANWHILE =
  "La idea cambió mientras la editabas. Lo que tenía quedó en Versiones y lo que escribiste sigue acá.";
const MISSING_VERSION = "Falta indicar qué texto estabas editando. Volvé a abrir la idea.";

/** Whether the text of the idea is not the one the person was editing. Claude does not say: each text of its own is a version. */
function isOutdated(c: Context<ReloopEnv>, sent: unknown, idea: Idea): boolean {
  if (!isPlainObject(sent) || signatureOf(c.req).author === "claude") return false;
  if (!["title", "body", "tags"].some((field) => sent[field] !== undefined)) return false;
  if (typeof sent.version !== "string") fail(400, MISSING_VERSION);
  return sent.version !== versionOf(idea);
}

const now = () => new Date().toISOString();
const idsOf = (ideas: Idea[]) => new Set(ideas.map((idea) => idea.id));

/**
 * Changes the idea of the path's `:id` and saves the list.
 *
 * @param change the idea → the changed one (it throws the 400 or 409 of a wrong change).
 * @returns the changed idea.
 * @throws the 404 of a missing idea.
 */
async function replaceIdea(
  c: Context<ReloopEnv>,
  change: (idea: Idea, existingIds: ReadonlySet<string>) => Idea,
): Promise<Idea> {
  const id = ideaIdParam(c);
  const { ideas: saved } = await changeIdeas(
    c.env,
    (ideas) => {
      const index = indexOfIdea(ideas, id);
      const changed = change(ideas[index]!, idsOf(ideas));
      return { ideas: ideas.map((idea, position) => (position === index ? changed : idea)), result: undefined };
    },
    signatureOf(c.req),
  );
  return savedIdea(c, saved, id);
}

const talked = (idea: Idea): TalkedDocument => ({
  kind: "ideas",
  content: contentOf("ideas", idea),
  stamp: versionStamp("ideas", idea),
});

/** Changes the conversation about the idea and hands it to Faro while something waits for the chosen assistant. */
async function converse(
  c: Context<ReloopEnv>,
  change: (messages: ChatMessage[], at: string, document: TalkedDocument) => ChatMessage[],
) {
  const at = now();
  const idea = await replaceIdea(c, (current) =>
    withConversation(current, (messages) => change(messages, at, talked(current)), at),
  );
  return conversationResult(c, idea);
}

async function conversationResult(c: Context<ReloopEnv>, idea: Idea) {
  // with the switch off nothing is recorded: turning it on hands the conversations still waiting
  const provider = await currentProvider(c.env);
  if (waitingFor(idea.messages, provider).length)
    await notifyWatch(c.env, null, { kind: "chat", n: 1, title: idea.title });
  return sendJson(c, idea);
}

/** The idea as it was stored. What Claude writes is a whole version, so it is confirmed. */
async function savedIdea(c: Context<ReloopEnv>, ideas: Idea[], id: string): Promise<Idea> {
  const idea = ideas[indexOfIdea(ideas, id)]!;
  if (signatureOf(c.req).author === "claude") await confirmRevision(c.env, "ideas", idea, idea.updatedAt);
  return idea;
}

export const ideasRoutes = new Hono<ReloopEnv>()
  .use("/api/ideas", onlyOnTheComputer, requireOwner)
  .use("/api/ideas/*", onlyOnTheComputer, requireOwner)
  .get("/api/ideas", async (c) => sendJson(c, { ideas: newestFirst(await readIdeas(c.env)) }))
  .post("/api/ideas", jsonBody<IdeaDraft | RawIdeaDraft>(), async (c) => {
    const sent = receivedBody(c.req.valid("json"));
    const { result, ideas: stored } = await changeIdeas<{ id: string; created: boolean }>(
      c.env,
      (ideas) => {
        const candidate = newIdea(sent, now(), idsOf(ideas));
        for (const existing of ideas) {
          const captured =
            existing.id === candidate.id
              ? existing.raw
              : existing.merges.find((merge) => merge.captureId === candidate.id)?.said;
          if (captured === undefined) continue;
          if (!candidate.raw || captured !== candidate.raw)
            fail(409, "Ya se guardó una idea diferente con este identificador. Volvé a abrir el borrador.");
          return { ideas, result: { id: existing.id, created: false } };
        }
        return { ideas: [...ideas, candidate], result: { id: candidate.id, created: true } };
      },
      signatureOf(c.req),
    );
    const idea = await savedIdea(c, stored, result.id);
    // with the switch off nothing is recorded: turning it on hands the ones still raw
    if (result.created && isRawIdea(idea)) await notifyWatch(c.env, null, { kind: "idea", n: 1, title: idea.raw });
    return sendJson(c, idea);
  })
  .patch("/api/ideas/:id", jsonBody<IdeaChanges>(), async (c) => {
    const sent = receivedBody(c.req.valid("json"));
    const unseen: Idea[] = [];
    try {
      return sendJson(
        c,
        await replaceIdea(c, (idea) => {
          const edited = editedIdea(idea, sent, now());
          if (!isOutdated(c, sent, idea)) return edited;
          unseen.push(idea);
          return fail(409, CHANGED_MEANWHILE);
        }),
      );
    } catch (caughtError) {
      // the text the person did not see stays in the history, so saving again after the notice does not lose it
      for (const idea of unseen) await confirmRevision(c.env, "ideas", idea, idea.updatedAt);
      throw caughtError;
    }
  })
  .post("/api/ideas/:id/organize", jsonBody<IdeaOrganization>(), async (c) =>
    sendJson(
      c,
      await replaceIdea(c, (idea, existingIds) =>
        organizedIdea(idea, receivedBody(c.req.valid("json")), now(), existingIds),
      ),
    ),
  )
  // the conversations that wait for the chosen assistant, for `ideas.py pending-chats`
  .get("/api/ideas/pending-chats", async (c) => {
    const provider = await currentProvider(c.env);
    const ideas = await readIdeas(c.env);
    return sendJson(c, {
      ideas: ideas.flatMap((idea) => {
        const chat = chatFor(idea.messages, provider);
        return chat ? [{ ...idea, ...chat, version: versionStamp("ideas", idea) }] : [];
      }),
    });
  })
  .post("/api/ideas/:id/messages", jsonBody<ChatMessageDraft>(), (c) => {
    const sent = receivedBody(c.req.valid("json"), NOT_A_MESSAGE);
    return converse(c, (messages, at, document) => withPersonMessage(messages, sent, at, document));
  })
  .post("/api/ideas/:id/messages/cancel", chatThread, (c) =>
    converse(c, (messages) => withoutWaiting(messages, c.req.valid("query").thread)),
  )
  .post("/api/ideas/:id/messages/retry", chatThread, jsonBody<{ provider: AssistantProvider }>(), (c) => {
    const sent = receivedBody(c.req.valid("json"));
    return converse(c, (messages) => askedAgain(messages, sent, c.req.valid("query").thread));
  })
  .post("/api/ideas/:id/reply", jsonBody<ClaudeReply>(), async (c) => {
    const received = c.req.valid("json");
    const sent = receivedBody(received);
    const ideas = await readIdeas(c.env);
    const idea = ideas[indexOfIdea(ideas, ideaIdParam(c))]!;
    const live = { kind: "ideas" as const, document: idea, at: idea.updatedAt };
    const author = signatureOf(c.req).author;
    return conversationResult(
      c,
      await answerWithProposal(c.env, live, idea.messages, objectOrEmpty(received), author, (proposal) =>
        replaceIdea(c, (current) => withClaudeReply(current, sent, now(), proposal)),
      ),
    );
  })
  .post("/api/ideas/:id/merge", jsonBody<IdeaMergeDraft>(), async (c) => {
    const id = ideaIdParam(c);
    const sent = receivedBody(c.req.valid("json"));
    const { result: mergedId, ideas: stored } = await changeIdeas(
      c.env,
      (ideas) => {
        const target = ideas[indexOfIdea(ideas, id)]!;
        const source = mergeSource(sent, target, ideas);
        const combined = mergedIdea(target, sent, now(), source);
        // The source's words remain in the target's merge history.
        return {
          ideas: ideas
            .filter((idea) => idea.id !== source?.id)
            .map((idea) =>
              idea.id === id ? combined : { ...idea, links: withoutLinksTo(idea.links, source?.id ?? "") },
            ),
          result: source?.id,
        };
      },
      signatureOf(c.req),
    );
    if (mergedId) await deleteHistory(c.env, "ideas", mergedId);
    return sendJson(c, await savedIdea(c, stored, id));
  })
  .delete("/api/ideas/:id/links/:other", async (c) => {
    const id = ideaIdParam(c);
    const other = c.req.param("other") ?? "";
    const { ideas: unlinked } = await changeIdeas(
      c.env,
      (ideas) => {
        indexOfIdea(ideas, id);
        if (!ideas.some((idea) => (idea.id === id && linksTo(idea, other)) || (idea.id === other && linksTo(idea, id))))
          fail(404, NOT_LINKED);
        const updated = ideas.map((idea) =>
          idea.id === id
            ? { ...idea, links: withoutLinksTo(idea.links, other) }
            : idea.id === other
              ? { ...idea, links: withoutLinksTo(idea.links, id) }
              : idea,
        );
        return { ideas: updated, result: undefined };
      },
      signatureOf(c.req),
    );
    return sendJson(c, { ideas: newestFirst(unlinked) });
  })
  .delete("/api/ideas/:id", async (c) => {
    const id = ideaIdParam(c);
    await changeIdeas(
      c.env,
      (ideas) => {
        indexOfIdea(ideas, id);
        return {
          ideas: ideas
            .filter((idea) => idea.id !== id)
            .map((idea) => ({ ...idea, links: withoutLinksTo(idea.links, id) })),
          result: undefined,
        };
      },
      signatureOf(c.req),
    );
    await deleteHistory(c.env, "ideas", id);
    return sendJson(c, { ok: true as const, id });
  });
