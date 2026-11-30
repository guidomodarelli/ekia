/**
 * Ideas: what the person tells Claude (content, videos, audience) or writes on the page, to keep for later. All of them
 * live in one document of the bucket ({@link IDEAS_KEY}), newest first when listed. Texts are plain text (the page shows
 * them as text, never as HTML). Instants in ISO UTC with `Z`.
 */
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";

/** The document with every idea. */
export const IDEAS_KEY = "ideas/ideas.json";
/** Where an idea is: new, being worked on, done or set aside. */
export const IDEA_STATUSES = ["new", "doing", "done", "discarded"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];
export const MAX_TITLE_LENGTH = 160;
export const MAX_BODY_LENGTH = 20_000;
export const MAX_TAGS = 12;
export const MAX_TAG_LENGTH = 40;
const IDEA_ID = /^[a-f0-9]{12}$/;

/** An idea, as it is saved and as the API answers it. */
export interface Idea {
  id: string;
  title: string;
  body: string;
  tags: string[];
  status: IdeaStatus;
  createdAt: string;
  updatedAt: string;
}

/** What `POST /api/ideas` takes: only the title is required. */
export interface IdeaDraft {
  title: string;
  body?: string;
  tags?: string[];
  status?: IdeaStatus;
}

/** What `PATCH /api/ideas/:id` takes: at least one field. */
export type IdeaChanges = Partial<IdeaDraft>;

export const MISSING_IDEA = "Esa idea no existe (¿la borraste?)";
const MISSING_TITLE = "A la idea le falta el título (title): una frase corta que la nombre.";
const NOT_AN_OBJECT = 'Mandá la idea como un objeto JSON: {"title": "…"}.';
const NOTHING_TO_CHANGE = "No mandaste nada para cambiar: van title, body, tags o status.";
const TAGS_NOT_A_LIST = 'Las etiquetas (tags) van como una lista de textos: ["público", "reels"].';

/** True for an idea id (12 hex). */
export const isIdeaId = (id: string) => IDEA_ID.test(id);

/** A new idea id: 12 random hex characters. */
export const newIdeaId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

function cleanTitle(sent: unknown): string {
  const title = typeof sent === "string" ? sent.replace(/\s+/g, " ").trim() : "";
  if (!title) fail(400, MISSING_TITLE);
  if (title.length > MAX_TITLE_LENGTH)
    fail(
      400,
      `El título tiene ${title.length} caracteres y van hasta ${MAX_TITLE_LENGTH}: lo demás ponelo en el texto (body).`,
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
 * A new idea from what came.
 *
 * @param body what the page or `ideas.py` sent.
 * @param now the instant, in ISO UTC.
 * @returns the idea, with its id and its defaults (no text, no tags, `new`).
 * @throws an ApiFailure 400 that says what is wrong.
 */
export function newIdea(body: unknown, now: string): Idea {
  const sent = sentObject(body);
  return {
    id: newIdeaId(),
    title: cleanTitle(sent.title),
    body: cleanBody(sent.body),
    tags: cleanTags(sent.tags),
    status: cleanStatus(sent.status),
    createdAt: now,
    updatedAt: now,
  };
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
    updatedAt: now,
  };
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
  const stored = await env.VIDEOS.get(IDEAS_KEY);
  if (!stored) return [];
  const document = await stored.json<unknown>();
  if (!isPlainObject(document) || !Array.isArray(document.ideas))
    throw new Error(`ideas:readIdeas ${IDEAS_KEY} no tiene la forma {"ideas": [...]}: revisalo antes de guardar otra`);
  return document.ideas as Idea[];
}

/** Saves every idea in {@link IDEAS_KEY}. */
export async function writeIdeas(env: Bindings, ideas: Idea[]): Promise<void> {
  await env.VIDEOS.put(IDEAS_KEY, JSON.stringify({ ideas }), { httpMetadata: { contentType: "application/json" } });
}
