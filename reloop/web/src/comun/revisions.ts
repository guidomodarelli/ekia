/**
 * The history of an idea or a script. Three things that never mix:
 *
 * - The **draft** is the live document. The page saves it by itself, so it is not a version yet.
 * - A **candidate** is a whole proposal that starts from a revision and waits for a decision. It changes nothing.
 * - A **revision** is confirmed: numbered, with its base, and never written again.
 */
export const DOCUMENT_KINDS = ["ideas", "scripts"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const REVISION_AUTHORS = ["person", "claude"] as const;
export type RevisionAuthor = (typeof REVISION_AUTHORS)[number];
/** The kit names itself in this header. Any other writer is the page, so the person. */
export const AUTHOR_HEADER = "x-reloop-author";

/** Where a text came from: written, a proposal that was accepted, or an older revision brought back. */
export const REVISION_ORIGINS = ["edit", "proposal", "restore"] as const;
export type RevisionOrigin = (typeof REVISION_ORIGINS)[number];

/** Who left the live document as it is. A document without it was saved before the history existed. */
export interface DraftStamp {
  /** Changes with every change of the text: a retried confirmation finds the revision it already made. */
  id: string;
  author: RevisionAuthor;
  origin: RevisionOrigin;
  /** The revision it started from, or null when there was none. */
  base: number | null;
  at: string;
}

/** What a list of revisions shows. */
export interface RevisionSummary {
  number: number;
  /** The draft it confirmed, or null for a document older than the history. */
  draftId: string | null;
  base: number | null;
  /** Null when nobody knows: the document is older than the history. */
  author: RevisionAuthor | null;
  origin: RevisionOrigin;
  at: string;
}

/** The text and everything that belongs to it: links, cards, camera directions. */
export type RevisionContent = Record<string, unknown>;

export interface Revision extends RevisionSummary {
  document: { kind: DocumentKind; id: string };
  content: RevisionContent;
}

/** A proposal over a revision. */
export interface Candidate {
  id: string;
  document: { kind: DocumentKind; id: string };
  base: number;
  author: RevisionAuthor;
  at: string;
  content: RevisionContent;
}

/** What `GET /api/history/:kind/:id` answers. */
export interface DocumentHistory {
  document: { kind: DocumentKind; id: string };
  /** The live text while it differs from the last revision. */
  draft: (Omit<DraftStamp, "id" | "author"> & { author: RevisionAuthor | null; content: RevisionContent }) | null;
  /** Newest first. */
  revisions: RevisionSummary[];
}
