/**
 * The conversation with Faro about a script (`/api/preproduction/scripts/:id/chat`), only on the computer and only for
 * the owner. The person writes, takes it back or asks again; Faro reads what waits (`preproduction.py pending-chats`)
 * and answers (`preproduction.py reply`). Nothing here changes the script or its versions.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { AssistantProvider } from "../../comun/assistant-provider.ts";
import { awaitedProvider, type ChatMessage, type ChatMessageDraft } from "../../comun/document-chat.ts";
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
} from "../storage/document-chat.ts";
import { isScriptId, PRE_SCRIPTS } from "../storage/preproduction.ts";
import { currentProvider, notifyWatch } from "../storage/watch-state.ts";

const MISSING_SCRIPT = "Ese guion no existe o está en la papelera.";

/** The script of the path, which has to exist. */
async function chatScript(c: Context<ReloopEnv>): Promise<string> {
  const id = c.req.param("id") ?? "";
  if (!isScriptId(id) || !(await c.env.VIDEOS.head(`${PRE_SCRIPTS}${id}.json`))) fail(404, MISSING_SCRIPT);
  return id;
}

/** Changes the conversation and hands it to Faro while something waits for the chosen assistant. */
async function converse(c: Context<ReloopEnv>, change: (messages: ChatMessage[]) => ChatMessage[]) {
  const id = await chatScript(c);
  const messages = await changeScriptChat(c.env, id, change);
  const provider = await currentProvider(c.env);
  if (awaitedProvider(messages, provider) === provider)
    await notifyWatch(c.env, null, { kind: "scriptChat", n: 1, title: "" });
  return sendJson(c, { messages });
}

export const scriptChatRoutes = new Hono<ReloopEnv>()
  .use("/api/preproduction/chats", onlyOnTheComputer, requireOwner)
  .use("/api/preproduction/scripts/:id/chat/*", onlyOnTheComputer, requireOwner)
  .get("/api/preproduction/chats", async (c) =>
    sendJson(c, { scripts: await scriptChatsWaiting(c.env, await currentProvider(c.env)) }),
  )
  .get("/api/preproduction/scripts/:id/chat", async (c) =>
    sendJson(c, { messages: await readScriptChat(c.env, await chatScript(c)) }),
  )
  .post("/api/preproduction/scripts/:id/chat", jsonBody<ChatMessageDraft>(), (c) => {
    const { value } = c.req.valid("json");
    return converse(c, (messages) => withPersonMessage(messages, value, new Date().toISOString()));
  })
  .post("/api/preproduction/scripts/:id/chat/cancel", (c) => converse(c, withoutWaiting))
  .post("/api/preproduction/scripts/:id/chat/retry", jsonBody<{ provider: AssistantProvider }>(), (c) => {
    const { value } = c.req.valid("json");
    return converse(c, (messages) => askedAgain(messages, value));
  })
  .post("/api/preproduction/scripts/:id/chat/reply", jsonBody<{ answers: string; message: string }>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const id = await chatScript(c);
    const messages = await changeScriptChat(c.env, id, (current) => withReply(current, sent, new Date().toISOString()));
    return sendJson(c, { messages });
  });
