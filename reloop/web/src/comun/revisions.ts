/**
 * The history of an idea, a script or the scenes of a video. Three things that never mix:
 *
 * - The **draft** is the live document. The page saves it by itself, so it is not a version yet.
 * - A **candidate** is a whole proposal that starts from a revision and waits for a decision. It changes nothing.
 * - A **revision** is confirmed: numbered, with its base, and never written again.
 */
import type { AddressedComments, LocatedComment } from "./document-comments.ts";
import type { ReadingBasis, ReadingChange } from "./script-verdicts.ts";
import type { MeaningCheck, Protection } from "./protections.ts";
import type { SceneImpact } from "./scenes.ts";
import type { VersionMark } from "./version-marks.ts";
import type { Pick, PieceList } from "./document-pieces.ts";

export const DOCUMENT_KINDS = ["ideas", "scripts", "scenes"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const REVISION_AUTHORS = ["person", "claude"] as const;
export type RevisionAuthor = (typeof REVISION_AUTHORS)[number];
/** The kit names itself in this header. Any other writer is the page, so the person. */
export const AUTHOR_HEADER = "x-reloop-author";

/** Where a text came from: written, a proposal that was accepted, or an older revision brought back. */
export const REVISION_ORIGINS = ["edit", "proposal", "restore"] as const;
export type RevisionOrigin = (typeof REVISION_ORIGINS)[number];

/** What was brought into the document: an older revision or a proposal, whole or only some pieces. */
export interface RevisionSource {
  revision?: number;
  candidate?: string;
  partial: boolean;
}

/** Who left the live document as it is. A document without it was saved before the history existed. */
export interface DraftStamp {
  /** Changes with every change of the text: a retried confirmation finds the revision it already made. */
  id: string;
  author: RevisionAuthor;
  origin: RevisionOrigin;
  /** The revision it started from, or null when there was none. */
  base: number | null;
  at: string;
  /** Only when it was restored or it came from a proposal. */
  source?: RevisionSource;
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
  source?: RevisionSource;
}

/** The text and everything that belongs to it: links, cards, camera directions. */
export type RevisionContent = Record<string, unknown>;

export interface Revision extends RevisionSummary {
  /** Used to place late readings, never copied into the live document on restore. */
  readingBasis?: ReadingBasis & { openings: string[] };
  document: { kind: DocumentKind; id: string };
  content: RevisionContent;
}

/** What was decided about a proposal. The proposal stays as it was sent, also when only a part was accepted. */
export interface CandidateDecision {
  result: "accepted" | "discarded";
  at: string;
  /** The revision with what was accepted. */
  revision?: number;
}

/** Several takes on one request are a set, named after its first one. One alone is the set of itself. */
export interface CandidateOption {
  set: string;
  /** Its place among the ones that came in the same answer. */
  order: number;
  /** What makes it different, in a few words. */
  approach: string;
}

export const MAX_OPTIONS_PER_ANSWER = 5;
export const MAX_APPROACH_LENGTH = 60;

export interface CandidateSummary {
  id: string;
  option?: CandidateOption;
  /** The person wants to find it again. It decides nothing. */
  favorite?: boolean;
  /** The revision it was written from. */
  base: number;
  author: RevisionAuthor;
  at: string;
  decision?: CandidateDecision;
}

/** Its number in its set. Deciding about one or asking for another never moves it. */
export interface NumberedCandidate extends CandidateSummary {
  addresses?: AddressedComments[];
  number: number;
  /** How many there are in its set, also the decided ones. */
  of: number;
}

export const setOf = ({ id, option }: { id: string; option?: CandidateOption }): string => option?.set ?? id;

/** What `POST /api/history/:kind/:id/candidates/combine` takes: which parts of each proposal make a new one. */
export interface CombineRequest {
  id: string;
  parts: { candidate: string; picks: Pick[] }[];
}

/** A proposal over a revision. */
export interface Candidate extends CandidateSummary {
  /** Keep the opening and closing fixed when another take joins the set. */
  exploring?: boolean;
  /** Exact pieces in the immutable source options, even after they are discarded. */
  origins?: (CombineRequest["parts"][number] & { number: number; approach?: string })[];
  document: { kind: DocumentKind; id: string };
  content: RevisionContent;
  /** How each protected meaning is still met, by the id of its protection, as whoever proposed it says. */
  keeps?: Record<string, string>;
  /** The protections it does not respect. The person unlocks them to accept it. */
  breaks?: string[];
  /** The comments each of its changes answers. They are resolved with the ones that go in. */
  addresses?: AddressedComments[];
  /** The request that is writing it in the document. Meanwhile nobody can discard it. */
  applying?: { request: string; at: string };
}

/** What `GET /api/history/:kind/:id` answers. */
export interface DocumentHistory {
  document: { kind: DocumentKind; id: string };
  /** Changes with the live text. Whoever applies something says which one was on screen. */
  version: string;
  /** The live text while it differs from the last revision. */
  draft: (Omit<DraftStamp, "id" | "author"> & { author: RevisionAuthor | null; content: RevisionContent }) | null;
  /** Newest first, with what the person wrote about each one. */
  revisions: (RevisionSummary & { mark?: VersionMark })[];
  /** Newest first, only the ones waiting for a decision. */
  candidates: NumberedCandidate[];
  /** What the person does not want to lose, oldest first. */
  protections: Protection[];
  /** What was noted about its words, oldest first. */
  comments: LocatedComment[];
}

/** What `POST /api/history/:kind/:id/apply` takes: bring back a revision or accept a proposal, whole or some pieces. */
export interface ApplyRequest {
  /** One per decision, repeated on a retry: the same request never makes two versions. */
  request: string;
  /** The `version` that was on screen. */
  expected: string;
  source: { revision: number } | { candidate: string };
  /** Without them the whole text is replaced. */
  picks?: Pick[];
  /** The protections the person takes off to let this change in. */
  unlock?: string[];
  /** Answers what would happen and changes nothing. */
  preview?: boolean;
}

/** A piece whose place in the open document cannot be told: the person chooses it. */
export interface PendingPlace {
  list: PieceList;
  from: number;
}

export interface ApplyPreview {
  content: RevisionContent;
  /** What the older text named and is not there any more. It is left out. */
  lost: string[];
}

/** What a preview says about what is protected. */
export interface ProtectedPreview extends ApplyPreview {
  /** Only when reviewing a direction, after merging the chosen fields. */
  impact?: SceneImpact[];
  /** What this change would lose. It does not go in until the person unlocks each one. */
  broken: Protection[];
  /** The conditions Reloop cannot check by itself. */
  meanings: MeaningCheck[];
  /** The openings that go back to a draft because their last reading was about another text. */
  unread: { opening: number; changed: ReadingChange[] }[];
}
