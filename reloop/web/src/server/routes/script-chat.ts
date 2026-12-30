/**
 * The conversation with Faro about a script (`/api/preproduction/scripts/:id/chat`), only on the computer and only for
 * the owner. The person writes, takes it back or asks again; Faro reads what waits (`preproduction.py pending-chats`)
 * and answers (`preproduction.py reply`). Nothing here changes the script: other words for a selected fragment are a
 * proposal (`storage/proposals.ts`).
 */
import type { Context } from "hono";
import { Hono } from "hono";
import { chatThread } from "./chat-thread.ts";
import type { AssistantProvider } from "../../comun/assistant-provider.ts";
import { versionStamp } from "../../comun/document-selection.ts";
import { DESCRIPTION_FIELD } from "../../comun/script-review.ts";
import { waitingFor, type ChatMessage, type ChatMessageDraft } from "../../comun/document-chat.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import {
  askedAgain,
  changeScriptChat,
  readScriptChat,
  scriptChatsWaiting,
  withPersonMessage,
  withReply,
  withoutWaiting,
  type ChatReply,
  type TalkedDocument,
} from "../storage/document-chat.ts";
import { readComments } from "../storage/document-comments.ts";
import { isScriptId, type Script } from "../storage/preproduction.ts";
import { answerWithProposal } from "../storage/proposal-answers.ts";
import { contentOf, signatureOf } from "../storage/revisions.ts";
import { savedAt, scriptKey } from "../storage/script-documents.ts";
import { currentProvider, notifyWatch } from "../storage/watch-state.ts";

const MISSING_SCRIPT = "Ese guion no existe o está en la papelera.";

/** The script of the path, which has to exist. */
async function chatScript(c: Context<ReloopEnv>): Promise<Script> {
  const id = c.req.param("id") ?? "";
  const stored = isScriptId(id) ? await c.env.VIDEOS.get(scriptKey(id)) : null;
  return stored ? await stored.json<Script>() : fail(404, MISSING_SCRIPT);
}

const talked = (script: Script): TalkedDocument => ({
  kind: "scripts",
  content: contentOf("scripts", script),
  stamp: versionStamp("scripts", script),
});

/** Changes the conversation and hands it to Faro while something waits for the chosen assistant. */
async function converse(
  c: Context<ReloopEnv>,
  change: (messages: ChatMessage[], document: TalkedDocument) => ChatMessage[],
) {
  const script = await chatScript(c);
  const document = talked(script);
  const messages = await changeScriptChat(c.env, script.id, (current) => change(current, document));
  return conversationResult(c, messages);
}

async function conversationResult(c: Context<ReloopEnv>, messages: ChatMessage[]) {
  const provider = await currentProvider(c.env);
  if (waitingFor(messages, provider).length) await notifyWatch(c.env, null, { kind: "scriptChat", n: 1, title: "" });
  return sendJson(c, { messages });
}

export const scriptChatRoutes = new Hono<ReloopEnv>()
  .use("/api/preproduction/chats", onlyOnTheComputer, requireOwner)
  .use("/api/preproduction/scripts/:id/chat/*", onlyOnTheComputer, requireOwner)
  .get("/api/preproduction/chats", async (c) =>
    sendJson(c, { scripts: await scriptChatsWaiting(c.env, await currentProvider(c.env)) }),
  )
  .get("/api/preproduction/scripts/:id/chat", async (c) =>
    sendJson(c, { messages: await readScriptChat(c.env, (await chatScript(c)).id) }),
  )
  .post("/api/preproduction/scripts/:id/chat", jsonBody<ChatMessageDraft>(), async (c) => {
    const { value } = c.req.valid("json");
    const script = await chatScript(c);
    const { comments } = objectOrEmpty(c.req.valid("json"));
    if (Array.isArray(comments) && comments.length) {
      const notes = await readComments(c.env, "scripts", script.id);
      if (notes.some(({ id, place }) => place.field === DESCRIPTION_FIELD && comments.includes(id)))
        fail(409, "Para cambiar la descripción, abrí el aviso en la lectura.");
    }
    const at = new Date().toISOString();
    const document = talked(script);
    const messages = await changeScriptChat(c.env, script.id, (current) =>
      withPersonMessage(current, value, at, document),
    );
    return conversationResult(c, messages);
  })
  .post("/api/preproduction/scripts/:id/chat/cancel", chatThread, (c) =>
    converse(c, (messages) => withoutWaiting(messages, c.req.valid("query").thread)),
  )
  .post("/api/preproduction/scripts/:id/chat/retry", chatThread, jsonBody<{ provider: AssistantProvider }>(), (c) => {
    const { value } = c.req.valid("json");
    return converse(c, (messages) => askedAgain(messages, value, c.req.valid("query").thread));
  })
  .post("/api/preproduction/scripts/:id/chat/reply", jsonBody<ChatReply>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const script = await chatScript(c);
    const live = { kind: "scripts" as const, document: script, at: savedAt(script) };
    const messages = await answerWithProposal(
      c.env,
      live,
      await readScriptChat(c.env, script.id),
      sent,
      signatureOf(c.req).author,
      (proposal) =>
        changeScriptChat(c.env, script.id, (current) => withReply(current, sent, new Date().toISOString(), proposal)),
    );
    return conversationResult(c, messages);
  });
