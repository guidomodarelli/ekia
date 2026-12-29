/**
 * Where the history lives (`comun/revisions.ts` says what each thing is).
 *
 * A revision is one object written once (`history/revisions/<kind>/<id>/<number>.json`), so a save that stops half way
 * leaves the whole revision or none. The live document is never needed to read an older one. Before another writer
 * changes the live document, what it replaces is confirmed ({@link trackChange}): nobody's text is lost.
 */
import { newContentId } from "../../comun/content-id.ts";
import {
  AUTHOR_HEADER,
  type DocumentKind,
  type DraftStamp,
  type Revision,
  type RevisionAuthor,
  type RevisionContent,
  type RevisionOrigin,
  type RevisionSummary,
} from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";

const REVISIONS = "history/revisions/";
const NUMBER_DIGITS = 6;
const CONFIRM_ATTEMPTS = 12;
const jsonHeaders = { httpMetadata: { contentType: "application/json" } };

/** What changes around a text without being part of it: the state, the recording and the review of each phrase. */
const OUTSIDE_THE_TEXT: Record<DocumentKind, ReadonlySet<string>> = {
  ideas: new Set(["id", "status", "messages", "organizedAt", "createdAt", "updatedAt", "draft"]),
  scripts: new Set([
    "id",
    "estado",
    "recording",
    "reviewTerms",
    "phraseReviews",
    "creado",
    "editado",
    "borrado",
    "draft",
  ]),
};

/** A document that can have a history. */
export interface TrackedDocument {
  id: string;
  draft?: DraftStamp;
}

/** Who sends a request: the kit says so, the page does not need to. */
export const authorOf = (request: { header(name: string): string | undefined }): RevisionAuthor =>
  request.header(AUTHOR_HEADER) === "claude" ? "claude" : "person";

/** Same value, same text, whatever the order of its keys. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([first], [second]) => (first < second ? -1 : 1)))
      : entry,
  );
}

/** Two texts are the same when nothing the person can read or record differs. */
export const sameContent = (first: RevisionContent, second: RevisionContent) => canonical(first) === canonical(second);

/** What a revision keeps of a document. A field nobody listed is kept: losing one in silence is worse. */
export function contentOf(kind: DocumentKind, document: object): RevisionContent {
  return Object.fromEntries(
    Object.entries(document).filter(([field, value]) => value !== undefined && !OUTSIDE_THE_TEXT[kind].has(field)),
  );
}

const folderOf = (kind: DocumentKind, id: string) => `${REVISIONS}${kind}/${id}/`;
const revisionKey = (kind: DocumentKind, id: string, number: number) =>
  `${folderOf(kind, id)}${String(number).padStart(NUMBER_DIGITS, "0")}.json`;

/** The numbers of the confirmed revisions, oldest first. */
async function revisionNumbers(env: Bindings, kind: DocumentKind, id: string): Promise<number[]> {
  const folder = folderOf(kind, id);
  const numbers: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: folder, ...(cursor ? { cursor } : {}) });
    numbers.push(...page.objects.map((object) => Number(object.key.slice(folder.length, -".json".length))));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return numbers.sort((first, second) => first - second);
}

/** A confirmed revision, or null when there is none with that number. */
export async function readRevision(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  number: number,
): Promise<Revision | null> {
  const stored = await env.VIDEOS.get(revisionKey(kind, id, number));
  return stored ? await stored.json<Revision>() : null;
}

/** The last confirmed revision, or null. */
export async function lastRevision(env: Bindings, kind: DocumentKind, id: string): Promise<Revision | null> {
  const last = (await revisionNumbers(env, kind, id)).at(-1);
  return last === undefined ? null : await readRevision(env, kind, id, last);
}

/** Every confirmed revision without its text, newest first. */
export async function listRevisions(env: Bindings, kind: DocumentKind, id: string): Promise<RevisionSummary[]> {
  const revisions: RevisionSummary[] = [];
  for (const number of await revisionNumbers(env, kind, id)) {
    const revision = await readRevision(env, kind, id, number);
    if (!revision) continue;
    const { content: _content, document: _document, ...summary } = revision;
    revisions.unshift(summary);
  }
  return revisions;
}

/**
 * Turns the live document into a revision. Repeating it gives the revision that is already there.
 *
 * @param savedAt when the document was saved, for one older than the history.
 * @throws an Error after {@link CONFIRM_ATTEMPTS} crossed confirmations.
 */
export async function confirmRevision(
  env: Bindings,
  kind: DocumentKind,
  document: TrackedDocument,
  savedAt: string,
): Promise<Revision> {
  const { id, draft } = document;
  const content = contentOf(kind, document);
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
    const numbers = await revisionNumbers(env, kind, id);
    const last = numbers.at(-1) ?? 0;
    // a slow retry may arrive when there are newer ones: only those after its base can be its own
    for (const number of numbers.filter((known) => known === last || (draft && known > (draft.base ?? 0))).reverse()) {
      const known = await readRevision(env, kind, id, number);
      if (!known) continue;
      if ((draft && known.draftId === draft.id) || (number === last && sameContent(known.content, content)))
        return known;
    }
    const revision: Revision = {
      document: { kind, id },
      number: last + 1,
      draftId: draft?.id ?? null,
      base: draft ? draft.base : last || null,
      author: draft?.author ?? null,
      origin: draft?.origin ?? "edit",
      at: draft?.at ?? savedAt,
      content,
    };
    const written = await env.VIDEOS.put(revisionKey(kind, id, revision.number), JSON.stringify(revision), {
      ...jsonHeaders,
      onlyIf: { etagDoesNotMatch: "*" },
    });
    if (written) return revision;
  }
  throw new Error(
    `confirmRevision: no se pudo confirmar ${kind}/${id} después de ${CONFIRM_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/** Who changes a document, and from what. */
export interface Change {
  author: RevisionAuthor;
  origin?: RevisionOrigin;
  at: string;
  /** When the stored document was saved, for one older than the history. */
  previousSavedAt: string;
}

/**
 * Gives the next document its draft stamp. When it replaces a text of someone else that is not confirmed yet, that text
 * becomes a revision first. It may run again after a crossed save: confirming twice makes one revision.
 */
export async function trackChange<Doc extends TrackedDocument>(
  env: Bindings,
  kind: DocumentKind,
  previous: TrackedDocument | null,
  next: Doc,
  change: Change,
): Promise<Doc> {
  if (previous && sameContent(contentOf(kind, previous), contentOf(kind, next))) {
    const same = { ...next };
    if (previous.draft) same.draft = previous.draft;
    else delete same.draft;
    return same;
  }
  const { author, at } = change;
  const origin = change.origin ?? "edit";
  const last = await lastRevision(env, kind, next.id);
  const stamp = (base: number | null): Doc => ({ ...next, draft: { id: newContentId(), author, origin, base, at } });
  if (!previous) return stamp(last?.number ?? null);
  if (last && sameContent(last.content, contentOf(kind, previous))) return stamp(last.number);
  if (origin === "edit" && previous.draft?.author === author) return stamp(previous.draft.base);
  return stamp((await confirmRevision(env, kind, previous, change.previousSavedAt)).number);
}

/** Forgets a document that left the trash for good. */
export async function deleteHistory(env: Bindings, kind: DocumentKind, id: string): Promise<void> {
  for (const number of await revisionNumbers(env, kind, id)) await env.VIDEOS.delete(revisionKey(kind, id, number));
}
