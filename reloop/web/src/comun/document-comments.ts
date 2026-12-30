/**
 * What a person (or Faro) notes about some words of an idea or a script. A comment belongs to the version it was written
 * on and keeps the words around its own, so another phrase never takes it: when its words are gone, it stays with that
 * version. Only what gets into the text resolves it, or the person by hand.
 */
import { MAX_QUOTE_LENGTH, type ChatPlace } from "./document-chat.ts";
import { piecesOf, type Pick as PiecePick, type PieceList } from "./document-pieces.ts";
import { findPlace, readingOf, syntaxOf, wordRanges, wordPlaces, type FoundPlace } from "./document-selection.ts";
import { partOf, timesThere, type Protection } from "./protections.ts";
import type { DocumentKind, RevisionAuthor, RevisionContent } from "./revisions.ts";
import { DESCRIPTION_FIELD } from "./script-review.ts";

export interface CommentReply {
  id: string;
  author: RevisionAuthor;
  text: string;
  at: string;
}

/** The words a proposal takes away and puts for some comments, with how many times each is left in that part. */
export interface CommentChange {
  /** When even the whole replacement repeats, only the selected occurrence answers this comment. */
  unit?: { list: PieceList; from: number };
  part: string;
  from: string;
  to: string;
  /** How many times `from` is still there once the change is in. */
  left: number;
  /** How many times `to` is there once the change is in. */
  there: number;
}

/** In a proposal, the comments one of its changes answers. */
export interface AddressedComments {
  comments: string[];
  change: CommentChange;
}

export interface DocumentComment {
  id: string;
  author: RevisionAuthor;
  text: string;
  at: string;
  /** The words it is about, as they were. */
  quote: string;
  place: ChatPlace;
  /** The version it was written on. */
  revision: number;
  replies: CommentReply[];
  /** What a reading said, when this answers it. It stays as it was: an answer never lifts an error. */
  observation?: { id: string; reason: string };
  /** By hand, or by the change that went into a version. */
  resolved?: { at: string; revision?: number; change?: CommentChange };
}

/** A comment next to the text of now. */
export interface LocatedComment extends DocumentComment {
  /** The field its words are in now. Null when they changed or are not there any more. */
  field: string | null;
  /** Other open comments about some of the same words: they may ask for different things. */
  overlaps: string[];
  /** What the person protected in those words. */
  protections: string[];
}

export interface CommentDraft {
  id: string;
  text: string;
  quote: string;
  place: Omit<ChatPlace, "name">;
  /** The id of what a reading found, when it is an answer to it. */
  observation?: string;
}

/** The citation of an observation of the description. Its position is the description on that version, not a text selection. */
export function descriptionReply(quote: string, version: string): Pick<CommentDraft, "quote" | "place"> {
  return {
    quote: quote.trim().slice(0, MAX_QUOTE_LENGTH).trimEnd(),
    place: { field: DESCRIPTION_FIELD, before: "", after: "", version, alone: false },
  };
}

/** What `PUT /api/history/:kind/:id/comments/:comment` changes. */
export type CommentEdit = { text: string } | { resolved: boolean };

export const MAX_COMMENT_LENGTH = 2000;
export const MAX_COMMENTS = 200;
/** How many go to Faro at once. */
export const MAX_COMMENTS_PER_REQUEST = 20;

/** Whether the change is in that text. A part of it is not enough. */
export function isChangeIn(
  kind: DocumentKind,
  content: RevisionContent,
  change: CommentChange,
  picks?: readonly PiecePick[],
): boolean {
  const { part, from, to, left, there, unit } = change;
  if (unit) {
    if (picks) {
      if (!picks.some((pick) => "from" in pick && pick.list === unit.list && pick.from === unit.from)) return false;
    } else {
      // Restoring one of two identical passages must reopen only its own comment.
      const piece = piecesOf(kind, content).lists[unit.list]?.[unit.from];
      if (!piece || !wordRanges(readingOf(syntaxOf(kind, part), piece.text), to).length) return false;
    }
  }
  return (
    timesThere(kind, content, { part, quote: from }) <= left && timesThere(kind, content, { part, quote: to }) >= there
  );
}

/** Around some words, how many letters say which phrase it is. */
const ENOUGH_AROUND = 6;

/**
 * Where the words of a comment are now. Rewriting what is next to them does not move them, so one of their sides is
 * enough; without any, the same words may belong to another phrase and they are not taken.
 */
export function commentPlace(
  kind: DocumentKind,
  content: RevisionContent,
  { quote, place }: Pick<DocumentComment, "quote" | "place">,
  stamp: string,
): FoundPlace | null {
  // Answers about the description belong to their reading, outside the proposal flow for spoken phrases.
  if (place.field === DESCRIPTION_FIELD) return null;
  const same = findPlace(kind, content, quote, place, stamp);
  if (same || !place.alone) return same;
  const beside = wordPlaces(kind, content, quote).filter(
    ({ before, after }) =>
      (place.before.length >= ENOUGH_AROUND && before === place.before) ||
      (place.after.length >= ENOUGH_AROUND && after === place.after),
  );
  return beside.length === 1 ? beside[0]! : null;
}

/** Each comment with where its words are now and what else is about them. Resolved ones are nobody's conflict. */
export function locatedComments(
  kind: DocumentKind,
  content: RevisionContent,
  stamp: string,
  comments: readonly DocumentComment[],
  protections: readonly Protection[],
): LocatedComment[] {
  const placed = comments.map((comment) => ({
    comment,
    found: commentPlace(kind, content, comment, stamp),
  }));
  return placed.map(({ comment, found }) => {
    const overlaps = placed.flatMap((other) =>
      other.comment.id !== comment.id &&
      !other.comment.resolved &&
      !comment.resolved &&
      found &&
      other.found &&
      found.field.id === other.found.field.id &&
      found.from < other.found.to &&
      other.found.from < found.to
        ? [other.comment.id]
        : [],
    );
    return {
      ...comment,
      field: found?.field.id ?? null,
      overlaps,
      protections: found
        ? protections
            .filter(({ part, quote }) => part === partOf(found.field.id) && shareWords(comment.quote, quote))
            .map(({ id }) => id)
        : [],
    };
  });
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** One of the two is inside the other. */
function shareWords(first: string, second: string): boolean {
  const [one, other] = [` ${plain(first)} `, ` ${plain(second)} `];
  return one.includes(other) || other.includes(one);
}

export const openComments = <Comment extends DocumentComment>(comments: readonly Comment[]) =>
  comments.filter(({ resolved }) => !resolved);
