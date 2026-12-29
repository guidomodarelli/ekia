/**
 * Ideas: what the person tells Claude (content, videos, audience) or writes on the page, to keep for later. All of them
 * live in one document of the bucket ({@link IDEAS_KEY}), newest first when listed. Texts are plain text (the page shows
 * them as text, never as HTML). Instants in ISO UTC with `Z`.
 *
 * An idea is born in one of two ways: organized (a title, from Claude with `ideas.py add`), or raw (what the person
 * wrote or dictated on the page, in `raw`, with no title yet and `organizedAt` null). Claude atento organizes the raw
 * ones (`ideas.py organize`: title, detail and tags); `raw` stays as the person said it.
 */
import { isContentId as isIdeaId, newContentId as newIdeaId } from "../../comun/content-id.ts";
import type { DraftStamp } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { trackChange, type Signature } from "./revisions.ts";
import { fail, isPlainObject } from "../http.ts";
import {
  FROM_OR_SAID,
  MERGE_ORGANIZED,
  SELF_MERGE,
  cleanLinks,
  cleanNote,
  missingMergeSource,
  type IdeaLink,
  type IdeaMerge,
} from "./idea-links.ts";

/** The document with every idea. */
export const IDEAS_KEY = "ideas/ideas.json";
/** Where an idea is: new, being worked on, done or set aside. */
export const IDEA_STATUSES = ["new", "doing", "done", "discarded"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];
export const MAX_TITLE_LENGTH = 160;
export const MAX_BODY_LENGTH = 20_000;
export const MAX_TAGS = 12;
export const MAX_TAG_LENGTH = 40;
/** What the person says of an idea before Claude organizes it, at most (the same as the text). */
export const MAX_RAW_LENGTH = MAX_BODY_LENGTH;

/** An idea, as it is saved and as the API answers it. */
export interface Idea {
  id: string;
  title: string;
  body: string;
  tags: string[];
  status: IdeaStatus;
  /** What the person wrote or dictated on the page, as they said it ("" when it came organized). */
  raw: string;
  /** When it got its title (by Claude or by hand); null while it is raw, waiting for Claude atento. */
  organizedAt: string | null;
  /**
   * The conversation with Claude about the idea («Editar con Claude»), oldest first. While the last message is the
   * person's, the idea waits for Claude atento ({@link awaitsClaude}).
   */
  messages: IdeaMessage[];
  /** Its relations, kept on the idea that declared them (see `idea-links.ts`): the page shows them on both ideas. */
  links: IdeaLink[];
  /** What Claude merged into it (ideas the person said that were the same with something more), oldest first. */
  merges: IdeaMerge[];
  /** Who left the text as it is, for its history. */
  draft?: DraftStamp;
  createdAt: string;
  updatedAt: string;
}

/** Who wrote a message of the conversation. */
export const MESSAGE_AUTHORS = ["person", "claude"] as const;
export type MessageAuthor = (typeof MESSAGE_AUTHORS)[number];

/** One message of the conversation about an idea: plain text from the person, plain text from Claude. */
export interface IdeaMessage {
  id: string;
  author: MessageAuthor;
  text: string;
  /** When it was written, ISO UTC. */
  at: string;
}

/** What `POST /api/ideas/:id/messages` takes (the page): what the person says about the idea. */
export interface PersonMessageDraft {
  text: string;
}

/**
 * What `POST /api/ideas/:id/reply` takes (Claude with `ideas.py reply`): its answer for the person and, optionally, the
 * idea's new title, detail and tags, applied in the same step.
 */
export interface ClaudeReply extends Partial<Omit<IdeaDraft, "status">> {
  message: string;
}

/** An organized idea for `POST /api/ideas` (Claude with `ideas.py add`): only the title is required. */
export interface IdeaDraft {
  title: string;
  body?: string;
  tags?: string[];
  status?: IdeaStatus;
  links?: IdeaLink[];
}

/** A raw idea for `POST /api/ideas` (the page): what the person said, for Claude atento to organize. */
export interface RawIdeaDraft {
  /** Optional native id reserved by a capture form until it gets confirmation. */
  captureId?: string;
  raw: string;
}

/** What `PATCH /api/ideas/:id` takes: at least one field. A title on a raw idea organizes it. */
export type IdeaChanges = Partial<Omit<IdeaDraft, "links">> & {
  /** Which text the person was looking at (the `draft.id` of the idea, "" without one). The page says it with any text. */
  version?: string;
};

/** What `POST /api/ideas/:id/organize` takes (Claude with `ideas.py organize`). */
export type IdeaOrganization = Omit<IdeaDraft, "status">;

export const MISSING_IDEA = "Esa idea no existe (¿la borraste?)";
const MISSING_TITLE = "A la idea le falta el título (title): una frase corta que la nombre.";
const NOT_AN_OBJECT = 'Mandá la idea como un objeto JSON: {"title": "…"}.';
const NOTHING_TO_CHANGE = "No mandaste nada para cambiar: van title, body, tags o status.";
const EMPTY_RAW = "La idea está vacía: escribí o dictá lo que se te ocurrió (raw).";
const RAW_OR_TITLE =
  "Mandá title (una idea ya ordenada) o raw (lo que dijo la persona, para que Claude la ordene), no los dos.";
export const ALREADY_ORGANIZED = "Esa idea ya está ordenada: cambiala con ideas.py edit.";
const TAGS_NOT_A_LIST = 'Las etiquetas (tags) van como una lista de textos: ["público", "reels"].';
/** What a message of the person (or Claude's answer) has, at most. */
export const MAX_MESSAGE_LENGTH = 4000;
const EMPTY_MESSAGE = "El mensaje está vacío: escribí o dictá qué querés cambiar de la idea (text).";
const EMPTY_REPLY = "A la respuesta le falta el mensaje para la persona (message): qué cambiaste o qué le preguntás.";
export const NOT_A_MESSAGE = 'Mandá el mensaje como un objeto JSON: {"text": "…"}.';
const STILL_RAW = "Esa idea todavía no está ordenada: Faro la ordena primero y después le podés pedir cambios.";
export const ALREADY_ANSWERED =
  "Esa conversación ya está respondida: no hay mensajes de la persona esperando a Claude.";

export { isIdeaId, newIdeaId };

function cleanTitle(sent: unknown): string {
  const title = typeof sent === "string" ? sent.replace(/\s+/g, " ").trim() : "";
  if (!title) fail(400, MISSING_TITLE);
  if (title.length > MAX_TITLE_LENGTH)
    fail(
      400,
      `El título tiene ${title.length} caracteres y van hasta ${MAX_TITLE_LENGTH}: lo demás ponelo en el texto.`,
    );
  return title;
}

function cleanBody(sent: unknown): string {
  if (sent === undefined || sent === null) return "";
  if (typeof sent !== "string") fail(400, "El texto de la idea (body) tiene que ser un texto.");
  const body = sent.replace(/\r\n/g, "\n").trim();
  if (body.length > MAX_BODY_LENGTH)
    fail(400, `El texto tiene ${body.length} caracteres y van hasta ${MAX_BODY_LENGTH}: partilo en dos ideas.`);
  return body;
}

function cleanRaw(sent: unknown): string {
  const raw = typeof sent === "string" ? sent.replace(/\r\n/g, "\n").trim() : "";
  if (!raw) fail(400, EMPTY_RAW);
  if (raw.length > MAX_RAW_LENGTH)
    fail(400, `La idea tiene ${raw.length} caracteres y van hasta ${MAX_RAW_LENGTH}: partila en dos.`);
  return raw;
}

function cleanTags(sent: unknown): string[] {
  if (sent === undefined || sent === null) return [];
  if (!Array.isArray(sent) || sent.some((tag) => typeof tag !== "string")) fail(400, TAGS_NOT_A_LIST);
  const tags = [...new Set((sent as string[]).map((tag) => tag.replace(/\s+/g, " ").trim()).filter(Boolean))];
  if (tags.length > MAX_TAGS) fail(400, `La idea tiene ${tags.length} etiquetas y van hasta ${MAX_TAGS}.`);
  const tooLong = tags.find((tag) => tag.length > MAX_TAG_LENGTH);
  if (tooLong) fail(400, `La etiqueta «${tooLong.slice(0, 50)}» es muy larga: van hasta ${MAX_TAG_LENGTH} caracteres.`);
  return tags;
}

function cleanStatus(sent: unknown): IdeaStatus {
  if (sent === undefined || sent === null) return "new";
  if (!IDEA_STATUSES.includes(sent as IdeaStatus))
    fail(400, `El estado «${String(sent).slice(0, 40)}» no existe: usá new, doing, done o discarded.`);
  return sent as IdeaStatus;
}

function sentObject(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) fail(400, NOT_AN_OBJECT);
  return body;
}

/**
 * A new idea from what came: raw (`raw`, from the page) or organized (`title`, from `ideas.py add`).
 *
 * @param body what the page or `ideas.py` sent.
 * @param now the instant, in ISO UTC.
 * @returns the idea, with its id and its defaults (no text, no tags, `new`); a raw one has no title and `organizedAt`
 *   null.
 * @throws an ApiFailure 400 that says what is wrong.
 */
export function newIdea(body: unknown, now: string, existingIds: ReadonlySet<string>): Idea {
  const sent = sentObject(body);
  const id = newIdeaId();
  const base = {
    id,
    status: cleanStatus(sent.status),
    messages: [] as IdeaMessage[],
    merges: [] as IdeaMerge[],
    createdAt: now,
    updatedAt: now,
  };
  if (Object.hasOwn(sent, "raw")) {
    if (Object.hasOwn(sent, "title")) fail(400, RAW_OR_TITLE);
    if (sent.captureId !== undefined && (typeof sent.captureId !== "string" || !isIdeaId(sent.captureId)))
      fail(400, "Revisá el identificador del borrador de la idea.");
    return {
      ...base,
      id: sent.captureId ?? id,
      title: "",
      body: "",
      tags: [],
      raw: cleanRaw(sent.raw),
      organizedAt: null,
      links: [],
    };
  }
  return {
    ...base,
    title: cleanTitle(sent.title),
    body: cleanBody(sent.body),
    tags: cleanTags(sent.tags),
    raw: "",
    organizedAt: now,
    links: cleanLinks(sent.links, id, existingIds),
  };
}

/** True while the idea waits for Claude atento to organize it. */
export const isRawIdea = (idea: Idea) => idea.organizedAt === null;

/**
 * The raw idea with the title, detail, tags and relations Claude wrote.
 *
 * @param existingIds the ids of every idea (a link to one that is not there is a 404).
 * @throws an ApiFailure 409 when it was already organized (another run of Claude, or the person by hand), 400 for a
 *   wrong field.
 */
export function organizedIdea(idea: Idea, body: unknown, now: string, existingIds: ReadonlySet<string>): Idea {
  const sent = sentObject(body);
  if (!isRawIdea(idea)) fail(409, ALREADY_ORGANIZED);
  return {
    ...idea,
    title: cleanTitle(sent.title),
    body: cleanBody(sent.body),
    tags: cleanTags(sent.tags),
    links: cleanLinks(sent.links, idea.id, existingIds),
    organizedAt: now,
    updatedAt: now,
  };
}

/**
 * The idea with what Claude merged into it: the title, detail and tags that came (the others stay) and, in `merges`,
 * what the person said and the note of what was added.
 *
 * @param source the raw idea merged (null when what was said came from the chat, in `said`).
 * @throws an ApiFailure 400 for a missing note, neither or both of `from` and `said`, or a wrong field.
 */
export function mergedIdea(target: Idea, body: unknown, now: string, source: Idea | null): Idea {
  const sent = sentObject(body);
  const note = cleanNote(sent.note);
  const said = source ? source.raw : cleanMessage(sent.said, FROM_OR_SAID);
  return {
    ...target,
    ...(Object.hasOwn(sent, "title") ? { title: cleanTitle(sent.title) } : {}),
    ...(Object.hasOwn(sent, "body") ? { body: cleanBody(sent.body) } : {}),
    ...(Object.hasOwn(sent, "tags") ? { tags: cleanTags(sent.tags) } : {}),
    merges: [
      ...target.merges,
      ...(source?.merges ?? []),
      { said, note, at: now, ...(source ? { captureId: source.id } : {}) },
    ],
    updatedAt: now,
  };
}

/**
 * The raw idea a merge takes (`from`), or null when what was said comes from the chat (`said`).
 *
 * @throws an ApiFailure 400 when both or neither came, or it is the target itself; 404 when it is not there; 409 when
 *   it is already organized.
 */
export function mergeSource(body: unknown, target: Idea, ideas: Idea[]): Idea | null {
  const sent = sentObject(body);
  const hasFrom = Object.hasOwn(sent, "from");
  if (hasFrom === Object.hasOwn(sent, "said")) {
    cleanNote(sent.note); // the note is said first: it is what the person reads
    fail(400, FROM_OR_SAID);
  }
  if (!hasFrom) return null;
  const from = String(sent.from);
  if (from === target.id) fail(400, SELF_MERGE);
  const source = ideas.find((idea) => idea.id === from);
  if (!source) fail(404, missingMergeSource(from));
  if (!isRawIdea(source)) fail(409, MERGE_ORGANIZED);
  return source;
}

/**
 * The idea with the fields that came changed (the others stay).
 *
 * @throws an ApiFailure 400 when nothing came to change or a field is wrong.
 */
export function editedIdea(idea: Idea, body: unknown, now: string): Idea {
  const sent = sentObject(body);
  const fields = ["title", "body", "tags", "status"].filter((field) => Object.hasOwn(sent, field));
  if (!fields.length) fail(400, NOTHING_TO_CHANGE);
  return {
    ...idea,
    ...(Object.hasOwn(sent, "title") ? { title: cleanTitle(sent.title) } : {}),
    ...(Object.hasOwn(sent, "body") ? { body: cleanBody(sent.body) } : {}),
    ...(Object.hasOwn(sent, "tags") ? { tags: cleanTags(sent.tags) } : {}),
    ...(Object.hasOwn(sent, "status") ? { status: cleanStatus(sent.status) } : {}),
    // a title given by hand organizes a raw idea (Claude atento leaves it alone)
    ...(Object.hasOwn(sent, "title") && isRawIdea(idea) ? { organizedAt: now } : {}),
    updatedAt: now,
  };
}

/** True while the last message of the conversation is the person's: Claude atento has to answer it. */
export const awaitsClaude = (idea: Idea) => idea.messages[idea.messages.length - 1]?.author === "person";

function cleanMessage(sent: unknown, empty: string): string {
  const text = typeof sent === "string" ? sent.replace(/\r\n/g, "\n").trim() : "";
  if (!text) fail(400, empty);
  if (text.length > MAX_MESSAGE_LENGTH)
    fail(400, `El mensaje tiene ${text.length} caracteres y van hasta ${MAX_MESSAGE_LENGTH}: mandalo en dos.`);
  return text;
}

const messageOf = (author: MessageAuthor, text: string, at: string): IdeaMessage => ({
  id: newIdeaId(),
  author,
  text,
  at,
});

/**
 * The idea with a new message of the person at the end of its conversation: it waits for Claude atento. The idea itself
 * does not change until Claude answers.
 *
 * @throws an ApiFailure 409 for a raw idea (Claude atento organizes it first), 400 for an empty or long message.
 */
export function withPersonMessage(idea: Idea, body: unknown, now: string): Idea {
  if (!isPlainObject(body)) fail(400, NOT_A_MESSAGE);
  if (isRawIdea(idea)) fail(409, STILL_RAW);
  const text = cleanMessage(body.text, EMPTY_MESSAGE);
  return { ...idea, messages: [...idea.messages, messageOf("person", text, now)], updatedAt: now };
}

/**
 * The idea with Claude's answer: the title, detail and tags that came (the others stay) and its message for the person
 * at the end of the conversation, in one step.
 *
 * @throws an ApiFailure 409 when no message of the person waits (another run of Claude already answered), 400 for a
 *   missing message or a wrong field (nothing changes).
 */
export function withClaudeReply(idea: Idea, body: unknown, now: string): Idea {
  const sent = sentObject(body);
  if (!awaitsClaude(idea)) fail(409, ALREADY_ANSWERED);
  const message = cleanMessage(sent.message, EMPTY_REPLY);
  return {
    ...idea,
    ...(Object.hasOwn(sent, "title") ? { title: cleanTitle(sent.title) } : {}),
    ...(Object.hasOwn(sent, "body") ? { body: cleanBody(sent.body) } : {}),
    ...(Object.hasOwn(sent, "tags") ? { tags: cleanTags(sent.tags) } : {}),
    messages: [...idea.messages, messageOf("claude", message, now)],
    updatedAt: now,
  };
}

/** The 404 of a script that says it comes from an idea that is not there. */
export const missingScriptIdea = (id: string) =>
  `La idea de la que sale el guion (idea_id ${id.slice(0, 40)}) no existe: sacá idea_id o mirá las ideas con ideas.py list.`;

/**
 * A script was made from this idea («Crear guion»): a new idea goes «doing» (one in progress, done or set aside stays).
 *
 * @throws an ApiFailure 404 when the idea is not there (the script is not saved).
 */
export async function startIdeaForScript(env: Bindings, ideaId: string, now: string): Promise<void> {
  // only the status changes: the text keeps its author
  await changeIdeas(
    env,
    (ideas) => {
      const source = ideas.find((idea) => idea.id === ideaId);
      if (!source) fail(404, missingScriptIdea(ideaId));
      if (source.status !== "new") return { ideas, result: undefined };
      return {
        ideas: ideas.map((idea) => (idea.id === ideaId ? { ...idea, status: "doing" as const, updatedAt: now } : idea)),
        result: undefined,
      };
    },
    { author: "person" },
  );
}

/** Newest first (ISO UTC strings sort as the instants). */
export const newestFirst = (ideas: Idea[]) =>
  [...ideas].sort((first, second) => second.createdAt.localeCompare(first.createdAt));

/**
 * Every saved idea, in the order they were added (none when the document does not exist yet).
 *
 * @throws an Error when the document is there but is not a list of ideas (it is never replaced by an empty one).
 */
export async function readIdeas(env: Bindings): Promise<Idea[]> {
  return (await snapshot(env)).ideas;
}

async function snapshot(env: Bindings) {
  const stored = await env.VIDEOS.get(IDEAS_KEY);
  if (!stored) return { ideas: [] as Idea[], etag: undefined };
  const document = await stored.json<unknown>();
  if (!isPlainObject(document) || !Array.isArray(document.ideas))
    throw new Error(`ideas:readIdeas ${IDEAS_KEY} no tiene la forma {"ideas": [...]}: revisalo antes de guardar otra`);
  // the ideas saved before «Editar con Claude» have no conversation yet: an absent one is an empty one
  // the ideas saved before the conversation and the relations do not have those lists yet: an absent one is empty
  const ideas = (document.ideas as Idea[]).map((idea) => ({
    ...idea,
    messages: Array.isArray(idea.messages) ? idea.messages : [],
    links: Array.isArray(idea.links) ? idea.links : [],
    merges: Array.isArray(idea.merges) ? idea.merges : [],
  }));
  return { ideas, etag: stored.etag };
}

/** The ideas that changed, with the stamp of who changed their text. */
function trackIdeas(env: Bindings, before: Idea[], after: Idea[], signature: Signature): Promise<Idea[]> {
  const previous = new Map(before.map((idea) => [idea.id, idea]));
  const at = new Date().toISOString();
  return Promise.all(
    after.map((idea) => {
      const known = previous.get(idea.id) ?? null;
      return known === idea
        ? idea
        : trackChange(env, "ideas", known, idea, { ...signature, at, previousSavedAt: known?.updatedAt ?? at });
    }),
  );
}

const WRITE_ATTEMPTS = 5;
/**
 * Reapply each operation to the latest document when the other device saved in parallel.
 * @param env - Local store bindings.
 * @param change - A pure transformation. Return the original array to acknowledge a replay without writing it again.
 * @param signature - Who writes: what someone else left unconfirmed becomes a revision before it is replaced.
 * @returns The result of the change that won the conditional write and the ideas as they were stored.
 */
export async function changeIdeas<Result>(
  env: Bindings,
  change: (ideas: Idea[]) => { ideas: Idea[]; result: Result },
  signature: Signature,
): Promise<{ result: Result; ideas: Idea[] }> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const { ideas, etag } = await snapshot(env);
    const next = change(ideas);
    if (ideas === next.ideas) return { result: next.result, ideas };
    const saved = await trackIdeas(env, ideas, next.ideas, signature);
    const written = await env.VIDEOS.put(IDEAS_KEY, JSON.stringify({ ideas: saved }), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return { result: next.result, ideas: saved };
  }
  fail(409, "Hay cambios de ideas en otro dispositivo. Actualizá la lista y volvé a intentar.");
}
