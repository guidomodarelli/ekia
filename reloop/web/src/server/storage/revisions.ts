/**
 * Where the history lives (`comun/revisions.ts` says what each thing is).
 *
 * A revision is one object written once (`history/revisions/<kind>/<id>/<number>.json`), so a save that stops half way
 * leaves the whole revision or none. The live document is never needed to read an older one. Before another writer
 * changes the live document, what it replaces is confirmed ({@link trackChange}): nobody's text is lost.
 */
import { newContentId } from "../../comun/content-id.ts";
import { canonical } from "../../comun/document-diff.ts";
import {
  AUTHOR_HEADER,
  type DocumentKind,
  type DraftStamp,
  type Revision,
  type RevisionAuthor,
  type RevisionContent,
  type RevisionOrigin,
  type RevisionSource,
  type RevisionSummary,
} from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { deleteCandidates } from "./candidates.ts";
import { deleteOpeningNotes } from "./opening-notes.ts";
import { deleteComments } from "./document-comments.ts";
import { deletePreferences } from "./preference-store.ts";
import { deleteProtections, refuseWriteOver } from "./protections.ts";
import { deleteMarks } from "./version-marks.ts";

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
    "readingBasis",
    "phraseReviews",
    "creado",
    "editado",
    "borrado",
    "draft",
  ]),
  scenes: new Set(["id", "shown", "draftFile", "times", "previews", "film", "draft", "createdAt", "updatedAt"]),
};

/** A document that can have a history. */
export interface TrackedDocument {
  readingBasis?: Revision["readingBasis"];
  id: string;
  draft?: DraftStamp;
}

/** Who writes, and what they bring when it is not a plain edit. */
export interface Signature {
  author: RevisionAuthor;
  origin?: RevisionOrigin;
  source?: RevisionSource;
  /** The id of the decision, so a retry finds what it already did. */
  draftId?: string;
}

/** Who sends a request: the kit says so, the page does not need to. */
export const signatureOf = (request: { header(name: string): string | undefined }): Signature => ({
  author: request.header(AUTHOR_HEADER) === "claude" ? "claude" : "person",
});

/** Two texts are the same when nothing the person can read or record differs. */
export const sameContent = (first: RevisionContent, second: RevisionContent) => canonical(first) === canonical(second);

/** Changes with the text of the document, not with its state. A document older than the history has none. */
export const versionOf = (document: { draft?: DraftStamp }) => document.draft?.id ?? "";

/** What a revision keeps of a document. A field nobody listed is kept: losing one in silence is worse. */
export function contentOf(kind: DocumentKind, document: object): RevisionContent {
  return Object.fromEntries(
    Object.entries(document).filter(([field, value]) => value !== undefined && !OUTSIDE_THE_TEXT[kind].has(field)),
  );
}

/** A document with the whole text of another moment. What it did not have then is not there either. */
export const withContent = <Document extends object>(
  kind: DocumentKind,
  document: Document,
  content: RevisionContent,
): Document =>
  ({
    ...Object.fromEntries(Object.entries(document).filter(([field]) => OUTSIDE_THE_TEXT[kind].has(field))),
    ...content,
  }) as Document;

const folderOf = (kind: DocumentKind, id: string) => `${REVISIONS}${kind}/${id}/`;
const revisionKey = (kind: DocumentKind, id: string, number: number) =>
  `${folderOf(kind, id)}${String(number).padStart(NUMBER_DIGITS, "0")}.json`;

/** The numbers of the confirmed revisions, newest first. */
async function revisionNumbers(env: Bindings, kind: DocumentKind, id: string): Promise<number[]> {
  const folder = folderOf(kind, id);
  const numbers: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: folder, ...(cursor ? { cursor } : {}) });
    numbers.push(...page.objects.map((object) => Number(object.key.slice(folder.length, -".json".length))));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return numbers.sort((first, second) => second - first);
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
  const [last] = await revisionNumbers(env, kind, id);
  return last === undefined ? null : await readRevision(env, kind, id, last);
}

/** Every confirmed revision, newest first. */
export async function readRevisions(env: Bindings, kind: DocumentKind, id: string): Promise<Revision[]> {
  const numbers = await revisionNumbers(env, kind, id);
  const revisions = await Promise.all(numbers.map((number) => readRevision(env, kind, id, number)));
  return revisions.filter((revision) => revision !== null);
}

/** Every confirmed revision without its text, newest first. */
export const listRevisions = async (env: Bindings, kind: DocumentKind, id: string): Promise<RevisionSummary[]> =>
  (await readRevisions(env, kind, id)).map(
    ({ content: _content, document: _document, readingBasis: _basis, ...summary }) => summary,
  );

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
    const last = numbers[0] ?? 0;
    // a slow retry may arrive when there are newer ones: only those after its base can be its own
    for (const number of numbers.filter((known) => known === last || (draft && known > (draft.base ?? 0)))) {
      const known = await readRevision(env, kind, id, number);
      if (!known) continue;
      if ((draft && known.draftId === draft.id) || (number === last && sameContent(known.content, content)))
        return known;
    }
    const revision: Revision = {
      document: { kind, id },
      ...(kind === "scripts" && document.readingBasis ? { readingBasis: document.readingBasis } : {}),
      number: last + 1,
      draftId: draft?.id ?? null,
      base: draft ? draft.base : last || null,
      author: draft?.author ?? null,
      origin: draft?.origin ?? "edit",
      at: draft?.at ?? savedAt,
      ...(draft?.source ? { source: draft.source } : {}),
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

/** Who changes a document, and when. */
export interface Change extends Signature {
  at: string;
  /** When the stored document was saved, for one older than the history. */
  previousSavedAt: string;
}

/**
 * Gives the next document its draft stamp. When it replaces a text of someone else that is not confirmed yet, that text
 * becomes a revision first. It may run again after a crossed save: confirming twice makes one revision.
 *
 * @throws a 423 when Claude replaces words the person protected.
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
  const { author, at, source, draftId } = change;
  const origin = change.origin ?? "edit";
  // accepting a proposal and going back ask the person on their own (`routes/history.ts`)
  if (previous && author === "claude" && origin === "edit")
    await refuseWriteOver(env, kind, next.id, contentOf(kind, previous), contentOf(kind, next));
  const last = await lastRevision(env, kind, next.id);
  const stamp = (base: number | null): Doc => ({
    ...next,
    draft: { id: draftId ?? newContentId(), author, origin, base, at, ...(source ? { source } : {}) },
  });
  if (!previous) return stamp(last?.number ?? null);
  if (last && sameContent(last.content, contentOf(kind, previous))) return stamp(last.number);
  // only what a person is writing goes on in the same draft: what Claude sent, what was restored and what was accepted
  // are whole versions, even when the confirmation that follows them was cut
  const writing = author === "person" && previous.draft?.author === "person";
  if (writing && origin === "edit" && previous.draft?.origin === "edit") return stamp(previous.draft.base);
  return stamp((await confirmRevision(env, kind, previous, change.previousSavedAt)).number);
}

/** The revision a decision already made, or null. */
export async function revisionOfDraft(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  draftId: string,
): Promise<Revision | null> {
  for (const number of await revisionNumbers(env, kind, id)) {
    const revision = await readRevision(env, kind, id, number);
    if (revision?.draftId === draftId) return revision;
  }
  return null;
}

/** Forgets a document that left the trash for good. */
export async function deleteHistory(env: Bindings, kind: DocumentKind, id: string): Promise<void> {
  for (const number of await revisionNumbers(env, kind, id)) await env.VIDEOS.delete(revisionKey(kind, id, number));
  await deleteCandidates(env, kind, id);
  await deleteProtections(env, kind, id);
  await deleteComments(env, kind, id);
  await deleteMarks(env, kind, id);
  await deletePreferences(env, kind, id);
  if (kind === "scripts") await deleteOpeningNotes(env, id);
}
