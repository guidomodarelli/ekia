/** The comments about the words of a document (`history/comments/<kind>/<id>.json`), apart from its text. */
import { DESCRIPTION_FIELD } from "../../comun/script-review.ts";
import { readingOf, readWords, textFields, uniqueQuoteStart } from "../../comun/document-selection.ts";
import { fieldAt, type FoundObservation } from "../../comun/script-verdicts.ts";
import type { Pick } from "../../comun/document-pieces.ts";
import { isContentId } from "../../comun/content-id.ts";
import { MAX_QUOTE_LENGTH } from "../../comun/document-chat.ts";
import {
  descriptionReply,
  isChangeIn,
  MAX_COMMENT_LENGTH,
  MAX_COMMENTS,
  type AddressedComments,
  type CommentReply,
  type DocumentComment,
} from "../../comun/document-comments.ts";
import type { DocumentKind, Revision, RevisionAuthor, RevisionContent } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { isShortText } from "./short-text.ts";
import { settledPlace, type TalkedDocument } from "./document-chat.ts";
import { changeJson, readJson } from "./stored-json.ts";

const COMMENTS = "history/comments/";
const WRONG_OBSERVATION = "La respuesta no corresponde a esa frase. Volvé a abrir la observación.";
const NOT_A_COMMENT = "Elegí en el texto lo que querés comentar.";
const EMPTY_COMMENT = "Escribí el comentario antes de guardarlo.";
const LONG_COMMENT = `El comentario puede tener hasta ${MAX_COMMENT_LENGTH} caracteres.`;
const LONG_QUOTE = `Elegí un fragmento de hasta ${MAX_QUOTE_LENGTH} caracteres para comentarlo.`;
const TOO_MANY = `Van hasta ${MAX_COMMENTS} comentarios por documento. Borrá alguno que ya no haga falta.`;
const MISSING_COMMENT = "Ese comentario ya no está. Actualizá la página.";
const NOT_AN_EDIT = "Mandá el texto del comentario (text) o si está resuelto (resolved).";

const keyOf = (kind: DocumentKind, id: string) => `${COMMENTS}${kind}/${id}.json`;

interface Stored {
  comments: DocumentComment[];
  settledRequests?: string[];
}
const NONE: Stored = { comments: [] };

export const readComments = async (env: Bindings, kind: DocumentKind, id: string): Promise<DocumentComment[]> =>
  (await readJson(env, keyOf(kind, id), NONE)).comments;

/** Changes the list over the newest one. `change` returns the same list to leave it as it is. */
async function changeComments(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  change: (comments: DocumentComment[]) => DocumentComment[],
): Promise<DocumentComment[]> {
  const saved = await changeJson(env, keyOf(kind, id), NONE, (stored) => {
    const comments = change(stored.comments);
    return comments === stored.comments ? stored : { ...stored, comments };
  });
  return saved.comments;
}

function checkedText(sent: unknown): string {
  const text = typeof sent === "string" ? sent.replaceAll("\r\n", "\n").trim() : "";
  if (!text) return fail(400, EMPTY_COMMENT);
  return text.length > MAX_COMMENT_LENGTH ? fail(400, LONG_COMMENT) : text;
}

const checkedId = (sent: unknown): string =>
  typeof sent === "string" && isContentId(sent) ? sent : fail(400, NOT_A_COMMENT);

/**
 * Adds a comment about some words of the text of now. The same one sent twice stays once.
 *
 * @param observation what a reading found, when the comment answers it.
 * @param version gives the version with that text. It is asked for last: a refused comment leaves none behind.
 * @throws a 409 when the words are not there any more.
 */
export async function addComment(
  env: Bindings,
  document: TalkedDocument & { id: string },
  sent: Record<string, unknown>,
  author: RevisionAuthor,
  observation: FoundObservation | undefined,
  version: () => Promise<number>,
): Promise<DocumentComment[]> {
  const { kind, id: documentId } = document;
  const id = checkedId(sent.id);
  const known = await readComments(env, kind, documentId);
  if (known.some((comment) => comment.id === id)) return known;
  if (known.length >= MAX_COMMENTS) return fail(409, TOO_MANY);
  const text = checkedText(sent.text);
  const quote = typeof sent.quote === "string" ? sent.quote.trim() : "";
  if (!quote) return fail(400, NOT_A_COMMENT);
  if (quote.length > MAX_QUOTE_LENGTH) return fail(400, LONG_QUOTE);
  const field = observation && fieldAt(observation);
  const place =
    field === DESCRIPTION_FIELD && observation
      ? descriptionReplyPlace(document, sent.place, quote, observation)
      : settledPlace(document, quote, sent.place);
  const at = new Date().toISOString();
  if (observation && field !== DESCRIPTION_FIELD) {
    const target = textFields(kind, document.content).find((candidate) => candidate.id === field);
    const passage = readingOf("script", target?.text ?? "").text;
    const words = observation.field === "text" ? readWords(observation.quote) : "";
    const expected = uniqueQuoteStart(passage, words) >= 0 ? words : passage;
    if (place.field !== target?.id || readWords(quote) !== expected) return fail(409, WRONG_OBSERVATION);
  }
  const about = observation ? { observation: { id: observation.id, reason: observation.reason } } : {};
  const comment = { id, author, text, at, quote, place, revision: await version(), replies: [], ...about };
  return await changeComments(env, kind, documentId, (comments) =>
    comments.some((one) => one.id === id) ? comments : [...comments, comment],
  );
}

/** A description reply belongs to that reading's citation and exact version, even when the words repeat. */
function descriptionReplyPlace(document: TalkedDocument, sent: unknown, quote: string, observation: FoundObservation) {
  const expected = descriptionReply(observation.quote, document.stamp);
  if (
    document.kind !== "scripts" ||
    !isShortText(typeof document.content.forma === "string" ? document.content.forma : undefined) ||
    !isPlainObject(sent) ||
    sent.field !== DESCRIPTION_FIELD ||
    sent.version !== document.stamp ||
    quote !== expected.quote
  )
    return fail(409, WRONG_OBSERVATION);
  return { ...expected.place, name: "Descripción" };
}

/** Changes one comment. @throws a 404 when it is not there. */
const changeComment = (
  env: Bindings,
  kind: DocumentKind,
  id: string,
  commentId: string,
  change: (comment: DocumentComment) => DocumentComment,
) =>
  changeComments(env, kind, id, (comments) => {
    const known = comments.find((comment) => comment.id === commentId) ?? fail(404, MISSING_COMMENT);
    const next = change(known);
    return next === known ? comments : comments.map((comment) => (comment === known ? next : comment));
  });

export function replyToComment(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  commentId: string,
  sent: Record<string, unknown>,
  author: RevisionAuthor,
): Promise<DocumentComment[]> {
  const reply: CommentReply = {
    id: checkedId(sent.id),
    author,
    text: checkedText(sent.text),
    at: new Date().toISOString(),
  };
  return changeComment(env, kind, id, commentId, (comment) =>
    comment.replies.some((known) => known.id === reply.id)
      ? comment
      : { ...comment, replies: [...comment.replies, reply] },
  );
}

/** Writes it again, or resolves or opens it by hand. */
export function editComment(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  commentId: string,
  sent: Record<string, unknown>,
): Promise<DocumentComment[]> {
  if (typeof sent.resolved === "boolean") {
    const { resolved } = sent;
    return changeComment(env, kind, id, commentId, (comment) => {
      if (!!comment.resolved === resolved) return comment;
      const { resolved: _resolved, ...open } = comment;
      return resolved ? { ...open, resolved: { at: new Date().toISOString() } } : open;
    });
  }
  if (sent.text === undefined) return fail(400, NOT_AN_EDIT);
  const text = checkedText(sent.text);
  return changeComment(env, kind, id, commentId, (comment) => (comment.text === text ? comment : { ...comment, text }));
}

/** @throws a 404 when it is not there. */
export const removeComment = (env: Bindings, kind: DocumentKind, id: string, commentId: string) =>
  changeComments(env, kind, id, (comments) => {
    const left = comments.filter((comment) => comment.id !== commentId);
    return left.length < comments.length ? left : fail(404, MISSING_COMMENT);
  });

/** What Faro says in the comments it leaves open. They stay open. */
export async function replyToComments(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  replies: ReadonlyMap<string, CommentReply>,
): Promise<void> {
  if (!replies.size) return;
  await changeComments(env, kind, id, (comments) =>
    comments.map((comment) => {
      const reply = replies.get(comment.id);
      return !reply || comment.replies.some((known) => known.id === reply.id)
        ? comment
        : { ...comment, replies: [...comment.replies, reply] };
    }),
  );
}

/** What a new version did with the comments. */
export interface SettledComments {
  resolved: number;
  /** The ones the proposal answered with a change that stayed out. */
  left: number;
}

/**
 * Resolves the comments whose change went into a version. Bringing back a version from before opens again the ones whose
 * change goes out with it. Saves the request receipt together with the comment changes.
 *
 * @param settled `addresses` of the accepted proposal, or the number of the version that was `restored`.
 * `current` is the text to check if a later edit followed the revision being settled.
 */
export async function settleComments(
  env: Bindings,
  { document: { kind, id }, content, number }: Revision,
  {
    request,
    current,
    picks,
    addresses = [],
    restored = null,
  }: {
    request: string;
    current?: RevisionContent | undefined;
    picks?: readonly Pick[] | undefined;
    addresses?: readonly AddressedComments[] | undefined;
    restored?: number | null;
  },
): Promise<SettledComments> {
  if (!addresses.length && restored === null) return { resolved: 0, left: 0 };
  const changes = addresses.map(({ comments, change }) => ({
    comments,
    change,
    done: isChangeIn(kind, content, change, picks) && (!current || isChangeIn(kind, current, change)),
  }));
  const doneFor = new Map(
    changes.flatMap(({ comments, change, done }) => (done ? comments.map((one) => [one, change] as const) : [])),
  );
  const left = new Set(changes.flatMap(({ comments }) => comments).filter((one) => !doneFor.has(one)));
  const settled = await changeJson(env, keyOf(kind, id), NONE, (stored) => {
    const requests = stored.settledRequests ?? [];
    if (requests.includes(request)) return stored;
    const comments = stored.comments.map((comment) => {
      const { resolved, ...open } = comment;
      const change = doneFor.get(comment.id);
      if (change && !resolved) return { ...open, resolved: { at: new Date().toISOString(), revision: number, change } };
      // An old restoration can be retried after a later version resolved the comment.
      const wentBack =
        restored !== null && !!resolved?.revision && restored < resolved.revision && resolved.revision < number;
      if (!wentBack || !resolved.change || isChangeIn(kind, content, resolved.change)) return comment;
      return current && isChangeIn(kind, current, resolved.change) ? comment : open;
    });
    return { comments, settledRequests: [...requests, request] };
  });
  return {
    resolved: settled.comments.filter((comment) => doneFor.has(comment.id) && comment.resolved).length,
    left: settled.comments.filter((comment) => left.has(comment.id) && !comment.resolved).length,
  };
}

export const deleteComments = (env: Bindings, kind: DocumentKind, id: string) => env.VIDEOS.delete(keyOf(kind, id));
