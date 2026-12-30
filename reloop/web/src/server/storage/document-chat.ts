/**
 * What can happen in the conversation about a document (`comun/document-chat.ts`), as pure changes, and where the ones
 * about a script live: `preproduction/chats/<script>.json`, apart from its text, so talking never makes a version.
 * Those of an idea are inside the idea.
 */
import { isAssistantProvider, type AssistantProvider } from "../../comun/assistant-provider.ts";
import { isChatMode } from "../../comun/chat-modes.ts";
import { isContentId, newContentId } from "../../comun/content-id.ts";
import {
  cancelledMessages,
  MAX_QUOTE_LENGTH,
  requestOf,
  threadMessages,
  unanswered,
  waitingFor,
  waitingMessages,
  type ChatMessage,
  type ChatMessageDraft,
  type ChatPlace,
} from "../../comun/document-chat.ts";
import { MAX_COMMENTS_PER_REQUEST } from "../../comun/document-comments.ts";
import { DESCRIPTION_FIELD } from "../../comun/script-review.ts";
import { AROUND, findPlace, versionStamp, type SelectedPlace } from "../../comun/document-selection.ts";
import type { DocumentKind, RevisionContent } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { PRE_SCRIPTS, type Script } from "./preproduction.ts";

/** What a message of the person (or Faro's answer) has, at most. */
export const MAX_MESSAGE_LENGTH = 4000;
export const NOT_A_MESSAGE = 'Mandá el mensaje como un objeto JSON: {"id": "…", "text": "…", "provider": "claude"}.';
const EMPTY_MESSAGE = "El mensaje está vacío: escribí o dictá qué querés cambiar o preguntar (text).";
const EMPTY_REPLY = "A la respuesta le falta el mensaje para la persona (message): qué cambiaste o qué le preguntás.";
const NO_PROVIDER = "Falta a quién se lo mandás (provider): claude o codex.";
const LONG_QUOTE = `El fragmento elegido puede tener hasta ${MAX_QUOTE_LENGTH} caracteres. Elegí uno más corto.`;
const NOT_A_PLACE = "No se entiende qué fragmento elegiste. Volvé a seleccionarlo en el texto.";
const LOST_PLACE = "Ese fragmento cambió o ya no está. Volvé a seleccionarlo en el texto y mandalo de nuevo.";
const NOT_A_PROPOSAL = "No se entiende de qué opción querés otra. Volvé a abrir las versiones.";
const NOT_COMMENTS = `Elegí de 1 a ${MAX_COMMENTS_PER_REQUEST} comentarios para resolver.`;
const NOT_A_MODE = "No se entiende qué querés de Faro (mode). Volvé a elegir el modo y mandalo de nuevo.";
const NO_ID = "Falta el identificador del mensaje (id).";
const ANOTHER_TEXT = "Ya se mandó otro mensaje con este identificador. Volvé a mandarlo.";
const NOTHING_WAITS = "No hay un mensaje esperando respuesta. Actualizá la conversación.";
const NOTHING_CANCELLED = "No hay un mensaje cancelado para volver a pedir. Actualizá la conversación.";
const NO_ANSWERS =
  "Falta a qué mensaje contestás (answers): el id del último que leíste, como lo muestra pending-chats.";
export const ALREADY_ANSWERED =
  "Esa conversación ya está respondida o la persona canceló el pedido: no cambié nada. Mirá pending-chats.";

export function cleanMessage(sent: unknown, empty: string): string {
  const text = typeof sent === "string" ? sent.replace(/\r\n/g, "\n").trim() : "";
  if (!text) fail(400, empty);
  if (text.length > MAX_MESSAGE_LENGTH)
    fail(400, `El mensaje tiene ${text.length} caracteres y van hasta ${MAX_MESSAGE_LENGTH}: mandalo en dos.`);
  return text;
}

/**
 * Validates the same conversation identifier for sends, cancellation and retries.
 * @param value - The untrusted JSON or query value.
 * @returns The conversation identifier, absent only for the initial conversation.
 * @throws A 400 when the supplied value is not a content id.
 */
export function checkedThread(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" && isContentId(value)
    ? value
    : fail(400, "El identificador de la conversación no es válido (thread).");
}

function sentProvider(sent: Record<string, unknown>): AssistantProvider {
  return isAssistantProvider(sent.provider) ? sent.provider : fail(400, NO_PROVIDER);
}

/** The document a conversation is about, as it is now. */
export interface TalkedDocument {
  kind: DocumentKind;
  content: RevisionContent;
  stamp: string;
}

const isSelectedPlace = (value: unknown): value is SelectedPlace =>
  isPlainObject(value) &&
  [value.field, value.before, value.after, value.version].every((part) => typeof part === "string") &&
  typeof value.alone === "boolean" &&
  [value.before, value.after].every((part) => (part as string).length <= AROUND);

/** The place of the selected words in the text of now. @throws a 409 when they are not there, so nobody edits others. */
export function settledPlace({ kind, content, stamp }: TalkedDocument, quote: string, sent: unknown): ChatPlace {
  if (!isSelectedPlace(sent) || sent.field === DESCRIPTION_FIELD) return fail(400, NOT_A_PLACE);
  const found = findPlace(kind, content, quote, sent, stamp) ?? fail(409, LOST_PLACE);
  const { before, after } = sent;
  return { field: found.field.id, name: found.field.name, before, after, version: stamp, alone: found.alone };
}

/**
 * The person writes. The same message sent twice (its answer was lost) returns the same list.
 *
 * @throws a 400 for an incomplete message, or a 409 when its id already has another text or the words it is
 *   about are not in the document any more.
 */
export function withPersonMessage(
  messages: ChatMessage[],
  body: unknown,
  at: string,
  document: TalkedDocument,
): ChatMessage[] {
  if (!isPlainObject(body)) return fail(400, NOT_A_MESSAGE);
  const text = cleanMessage(body.text, EMPTY_MESSAGE);
  const provider = sentProvider(body);
  const { id, mode } = body;
  const thread = checkedThread(body.thread);
  if (typeof id !== "string" || !isContentId(id)) return fail(400, NO_ID);
  if (mode !== undefined && !isChatMode(mode)) return fail(400, NOT_A_MODE);
  const known = messages.find((message) => message.id === id);
  if (known)
    return known.author === "person" && known.thread === thread && known.text === text && known.mode === mode
      ? messages
      : fail(409, ANOTHER_TEXT);
  const quote = typeof body.quote === "string" ? body.quote.trim() : "";
  if (quote.length > MAX_QUOTE_LENGTH) return fail(400, LONG_QUOTE);
  const place = quote && body.place !== undefined ? { place: settledPlace(document, quote, body.place) } : {};
  const { variantOf } = body;
  if (variantOf !== undefined && !(typeof variantOf === "string" && isContentId(variantOf)))
    return fail(400, NOT_A_PROPOSAL);
  const comments = askedComments(body.comments);
  const { exploreFrom } = body;
  if (
    exploreFrom !== undefined &&
    (typeof exploreFrom !== "number" ||
      !Number.isSafeInteger(exploreFrom) ||
      exploreFrom < 1 ||
      variantOf ||
      quote ||
      comments.length ||
      (mode && mode !== "explore"))
  )
    return fail(400, "Elegí una sola versión para explorar sin seleccionar un fragmento.");
  const about = {
    ...(thread ? { thread } : {}),
    ...(mode ? { mode } : {}),
    ...(exploreFrom ? { exploreFrom } : {}),
    ...(quote ? { quote } : {}),
    ...place,
    ...(variantOf ? { variantOf } : {}),
    ...(comments.length ? { comments } : {}),
  };
  return [...messages, { id, author: "person", text, ...about, at, provider }];
}

/** The comments a message wants resolved, once each. @throws a 400 when they are not comments or are too many. */
function askedComments(sent: unknown): string[] {
  if (sent === undefined) return [];
  if (!Array.isArray(sent) || !sent.length || !sent.every((id) => typeof id === "string" && isContentId(id)))
    return fail(400, NOT_COMMENTS);
  const ids = [...new Set(sent as string[])];
  return ids.length > MAX_COMMENTS_PER_REQUEST ? fail(400, NOT_COMMENTS) : ids;
}

/** The person takes back what still waits. A late answer finds nothing to answer. @throws a 409 when nothing waits. */
export function withoutWaiting(messages: ChatMessage[], thread?: string): ChatMessage[] {
  const waiting = new Set(waitingMessages(threadMessages(messages, thread)).map(({ id }) => id));
  if (!waiting.size) return fail(409, NOTHING_WAITS);
  return messages.map((message) => (waiting.has(message.id) ? { ...message, cancelled: true } : message));
}

/**
 * The person asks again: what was cancelled, or what waits for an assistant that is no longer the chosen one. It is a
 * new request, so an answer already on its way to the previous one is refused. What already waited after it for the same
 * assistant is one too: the answer being written did not read the message that joins it.
 *
 * @throws a 409 when there is nothing to ask again.
 */
export function askedAgain(messages: ChatMessage[], body: unknown, thread?: string): ChatMessage[] {
  const provider = sentProvider(isPlainObject(body) ? body : {});
  const conversation = threadMessages(messages, thread);
  const elsewhere = waitingMessages(conversation).filter((message) => (message.provider ?? provider) !== provider);
  const again = new Set([...elsewhere, ...cancelledMessages(conversation)].map(({ id }) => id));
  if (!again.size) return fail(409, NOTHING_CANCELLED);
  const first = conversation.findIndex(({ id }) => again.has(id));
  const joined = new Set(waitingFor(conversation.slice(first), provider));
  return messages.map((message) => {
    if (!again.has(message.id)) return joined.has(message) ? { ...message, request: newContentId() } : message;
    const { cancelled: _cancelled, ...asked } = message;
    return { ...asked, provider, request: newContentId() };
  });
}

/** What Faro answers. */
export interface ChatReply extends Pick<ChatMessage, "requestedModel" | "requestedEffort"> {
  message: string;
  /** The last message it had read ({@link requestOf}). */
  answers: string;
  /** It only asks what the person meant, so it brings nothing else. */
  clarify?: boolean;
  /** Other words for the ones each of these messages selected. They become one proposal. */
  replace?: { message: string; text: string }[];
  /** Several takes on what was asked, each with its approach and either `replace` or the whole parts it changes. */
  alternatives?: Record<string, unknown>[];
  /** The new words for what some comments are about. They become one proposal. */
  resolve?: { comments: string[]; text: string }[];
  /** The comments that stay open and what the person has to decide. */
  leave?: { comment: string; reason: string }[];
  /** The text the alternatives start from, when they do not replace a selection. */
  version?: string;
}

/** The messages an answer settles. */
export const answeredBy = (messages: readonly ChatMessage[], { answers = [] }: ChatMessage): ChatMessage[] =>
  messages.filter(({ id }) => answers.includes(id));

/**
 * Faro answers up to the last message it read, with the proposal it made for them if there is one. A newer one keeps waiting, and so does one for another assistant.
 *
 * @throws a 409 when that message was already answered or taken back, 400 for an incomplete answer.
 */
export function withReply(
  messages: ChatMessage[],
  sent: Record<string, unknown>,
  at: string,
  proposal?: string,
): ChatMessage[] {
  const waiting = waitingMessages(messages);
  if (!waiting.length) return fail(409, ALREADY_ANSWERED);
  if (typeof sent.answers !== "string" || !sent.answers) return fail(400, NO_ANSWERS);
  const read = waiting.find((message) => requestOf(message) === sent.answers);
  if (!read) return fail(409, ALREADY_ANSWERED);
  const text = cleanMessage(sent.message, EMPTY_REPLY);
  const settled = threadMessages(messages.slice(0, messages.indexOf(read) + 1), read.thread).filter(
    (message) => message.cancelled || (message.provider ?? read.provider) === read.provider,
  );
  const answers = unanswered(messages)
    .filter((message) => settled.includes(message))
    .map(({ id }) => id);
  const answer: ChatMessage = {
    id: newContentId(),
    author: "claude",
    ...(read.thread ? { thread: read.thread } : {}),
    text,
    at,
    answers,
    ...(proposal ? { proposal } : {}),
    ...(sent.clarify === true ? { clarify: true } : {}),
  };
  if (read.provider === "codex" && typeof sent.requestedModel === "string" && sent.requestedModel.trim()) {
    answer.requestedModel = sent.requestedModel.trim();
    if (typeof sent.requestedEffort === "string" && sent.requestedEffort.trim())
      answer.requestedEffort = sent.requestedEffort.trim();
  }
  return [...messages, read.provider ? { ...answer, provider: read.provider } : answer];
}

/**
 * What an assistant gets to answer. What was already talked about comes with it, whoever answered. What another one has
 * not answered, or the person took back from it, is not there.
 */
export interface WaitingChat {
  messages: ChatMessage[];
  /** The ids of the messages to answer. */
  waiting: string[];
  /** What the answer has to name. */
  answers: string;
}

/** The conversation for this assistant, or null when nothing waits for it. */
export function chatFor(messages: readonly ChatMessage[], provider: AssistantProvider): WaitingChat | null {
  const pending = waitingFor(messages, provider);
  const first = pending[0];
  if (!first) return null;
  const waiting = pending.filter(({ thread }) => thread === first.thread);
  const conversation = threadMessages(messages, first.thread);
  const open = unanswered(conversation);
  const elsewhere = conversation.filter(
    (message) =>
      message.author === "person" &&
      (message.provider ?? provider) !== provider &&
      (message.cancelled || open.includes(message)),
  );
  return {
    messages: conversation.filter((message) => !elsewhere.includes(message)),
    waiting: waiting.map(({ id }) => id),
    answers: requestOf(waiting.at(-1)!),
  };
}

const SCRIPT_CHATS = "preproduction/chats/";
const WRITE_ATTEMPTS = 5;
const keyOf = (script: string) => `${SCRIPT_CHATS}${script}.json`;

async function snapshot(env: Bindings, script: string) {
  const stored = await env.VIDEOS.get(keyOf(script));
  return { messages: stored ? (await stored.json<{ messages: ChatMessage[] }>()).messages : [], etag: stored?.etag };
}

export const readScriptChat = async (env: Bindings, script: string): Promise<ChatMessage[]> =>
  (await snapshot(env, script)).messages;

/** Reapplies the change over the newest conversation when another device wrote in between. */
export async function changeScriptChat(
  env: Bindings,
  script: string,
  change: (messages: ChatMessage[]) => ChatMessage[],
): Promise<ChatMessage[]> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const { messages, etag } = await snapshot(env, script);
    const next = change(messages);
    if (next === messages) return messages;
    const written = await env.VIDEOS.put(keyOf(script), JSON.stringify({ messages: next }), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return next;
  }
  return fail(409, "Hay mensajes nuevos desde otro dispositivo. Volvé a intentarlo.");
}

export const deleteScriptChat = (env: Bindings, script: string) => env.VIDEOS.delete(keyOf(script));

/** The scripts whose conversation waits for this assistant, with it. */
export async function scriptChatsWaiting(
  env: Bindings,
  provider: AssistantProvider,
): Promise<({ id: string; version: string } & WaitingChat)[]> {
  const waiting: ({ id: string; version: string } & WaitingChat)[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: SCRIPT_CHATS, ...(cursor ? { cursor } : {}) });
    for (const { key } of page.objects) {
      const id = key.slice(SCRIPT_CHATS.length, -".json".length);
      const chat = chatFor(await readScriptChat(env, id), provider);
      // the conversation of a script in the trash stays, and waits for it to come back
      const script = chat && (await env.VIDEOS.get(`${PRE_SCRIPTS}${id}.json`));
      if (script) waiting.push({ id, version: versionStamp("scripts", await script.json<Script>()), ...chat });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return waiting;
}

export type { ChatMessage, ChatMessageDraft };
