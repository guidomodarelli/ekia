/**
 * How ideas relate (Claude decides it when it organizes or saves one, `tools/ideas.py`): an idea can be related to
 * others (same topic or audience) or be a variant of one (another format, audience or angle of that idea, its mother).
 * Each link is kept once, on the idea that declared it (the variant points to its mother; the newer one to the one it
 * relates to); the readers (the page, `ideas.py`) show it on both ideas. Deleting an idea drops the links to it.
 *
 * When the new idea is the same as an existing one with something more, Claude merges it: the existing idea takes what
 * is new and keeps, in `merges`, what the person said and a note of what was added, so nothing the person said is lost.
 */
import { fail, isPlainObject } from "../http.ts";

/** The kinds of link: related (same topic or audience), variant (another version of that idea, its mother). */
export const LINK_KINDS = ["related", "variant"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** A link to another idea, kept on the idea that declared it. */
export interface IdeaLink {
  id: string;
  kind: LinkKind;
}

/** What Claude merged into an idea: what the person said (from the page or the chat), what was added, and when. */
export interface IdeaMerge {
  /** Keep the capture receipt if a client retries after its raw idea has already been merged. */
  captureId?: string;
  said: string;
  note: string;
  at: string;
}

/** What `POST /api/ideas/:id/merge` takes: the raw idea to merge (`from`) or what was said in the chat (`said`). */
export interface IdeaMergeDraft {
  from?: string;
  said?: string;
  note: string;
  title?: string;
  body?: string;
  tags?: string[];
}

export const MAX_LINKS = 12;
export const MAX_NOTE_LENGTH = 300;
const NOT_LINKS = 'Los vínculos (links) van como una lista: [{"id": "…", "kind": "related"}].';
const SELF_LINK = "Una idea no se puede vincular consigo misma.";
const TWO_MOTHERS = "Una idea es variante de una sola: elegí cuál es su idea madre.";
export const NOT_LINKED = "Esas dos ideas no están vinculadas.";
export const MISSING_NOTE =
  "Falta la nota (note): qué le sumaste a la idea, en una oración, para que la persona lo vea.";
export const FROM_OR_SAID =
  "Mandá from (el id de la idea sin ordenar) o said (lo que dijo la persona en el chat), uno de los dos.";
export const SELF_MERGE = "Una idea no se puede fusionar consigo misma.";
export const MERGE_ORGANIZED =
  "Esa idea ya está ordenada: solo se fusiona una idea sin ordenar (vinculala con related o variant).";

/** The 404 of a link to an idea that is not there. */
export const missingLinkTarget = (id: string) =>
  `La idea que querés vincular (${id.slice(0, 40)}) no existe: mirá las que hay con ideas.py list.`;
/** The 404 of a merge from an idea that is not there. */
export const missingMergeSource = (id: string) =>
  `La idea que querés fusionar (${id.slice(0, 40)}) no existe: mirá las sin ordenar con ideas.py list --unorganized.`;

/**
 * The links that came, checked against the ideas there are.
 *
 * @param sent what came in `links` (nothing → none).
 * @param selfId the id of the idea that gets them.
 * @param existingIds the ids of every idea.
 * @returns the links, in the order they came.
 * @throws an ApiFailure 400 for a wrong list, kind, a link to itself, two mothers or a repeated idea; 404 for an idea
 *   that is not there.
 */
export function cleanLinks(sent: unknown, selfId: string, existingIds: ReadonlySet<string>): IdeaLink[] {
  if (sent === undefined || sent === null) return [];
  if (!Array.isArray(sent) || sent.some((link) => !isPlainObject(link))) fail(400, NOT_LINKS);
  if (sent.length > MAX_LINKS) fail(400, `La idea tiene ${sent.length} vínculos y van hasta ${MAX_LINKS}.`);
  const links = (sent as Record<string, unknown>[]).map((link) => {
    const id = typeof link.id === "string" ? link.id : "";
    if (!LINK_KINDS.includes(link.kind as LinkKind))
      fail(
        400,
        `El vínculo «${String(link.kind).slice(0, 40)}» no existe: usá related (relacionada) o variant (variante de esa idea).`,
      );
    if (id === selfId) fail(400, SELF_LINK);
    if (!existingIds.has(id)) fail(404, missingLinkTarget(id));
    return { id, kind: link.kind as LinkKind };
  });
  const repeated = links.find((link, index) => links.findIndex((other) => other.id === link.id) !== index);
  if (repeated) fail(400, `La idea ${repeated.id} está dos veces en los vínculos: dejala una sola vez.`);
  if (links.filter((link) => link.kind === "variant").length > 1) fail(400, TWO_MOTHERS);
  return links;
}

/** The note of a merge, on one line. */
export function cleanNote(sent: unknown): string {
  const note = typeof sent === "string" ? sent.replace(/\s+/g, " ").trim() : "";
  if (!note) fail(400, MISSING_NOTE);
  if (note.length > MAX_NOTE_LENGTH)
    fail(400, `La nota tiene ${note.length} caracteres y van hasta ${MAX_NOTE_LENGTH}: dejala en una oración.`);
  return note;
}

/** True when `first` has a link to `second` (either kind). */
export const linksTo = (first: { links: IdeaLink[] }, secondId: string) =>
  first.links.some((link) => link.id === secondId);

/** The links of an idea without the ones to `id`. */
export const withoutLinksTo = (links: IdeaLink[], id: string) => links.filter((link) => link.id !== id);
