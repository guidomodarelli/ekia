/**
 * How a proposal is made: over a confirmed revision, checked as if it were saved, and waiting for a decision
 * (`candidates.ts`). `proposal-answers.ts` makes the ones Faro answers with and `proposal-options.ts` joins several.
 */
import { newContentId } from "../../comun/content-id.ts";
import type { AddressedComments } from "../../comun/document-comments.ts";
import type { Candidate, DocumentKind, RevisionAuthor, RevisionContent } from "../../comun/revisions.ts";
import type { SceneBoard } from "../../comun/scenes.ts";
import type { Bindings } from "../env.ts";
import { ApiFailure, fail } from "../http.ts";
import { ideaWithContent } from "./apply-content.ts";
import { saveCandidate } from "./candidates.ts";
import { editedIdea, type Idea } from "./ideas.ts";
import { newScript, type Script } from "./preproduction.ts";
import { checkedClaims, readProtections, type ProtectionClaims } from "./protections.ts";
import { confirmRevision, contentOf, sameContent } from "./revisions.ts";
import { cleanDirection } from "./scenes.ts";

/** What can have proposals. */
export type LiveText = Idea | Script | SceneBoard;

const NOTHING_CHANGES = "La propuesta deja el texto igual. Indicá qué cambia.";

/** An open document, with when it was saved. */
export interface LiveDocument {
  kind: DocumentKind;
  document: LiveText;
  at: string;
}

/** The text a proposal would leave, checked as if it were saved. */
function proposedContent(
  kind: DocumentKind,
  document: LiveText,
  base: RevisionContent,
  sent: Record<string, unknown>,
): RevisionContent {
  if (kind === "scenes") return { ...cleanDirection({ ...base, ...sent }) };
  if (kind === "ideas") {
    const { status: _status, ...change } = sent;
    const idea = document as Idea;
    return contentOf(kind, editedIdea(ideaWithContent(idea, base, idea.updatedAt), change, idea.updatedAt));
  }
  try {
    return contentOf(kind, newScript({ ...base, ...sent, estado: undefined }, document.id, document as Script));
  } catch (caughtError) {
    if (caughtError instanceof ApiFailure) throw caughtError;
    return fail(400, caughtError instanceof Error ? caughtError.message : String(caughtError));
  }
}

/**
 * Checks what a part of a proposal leaves together with the text of now, as if it were saved: both can be right and not
 * go together. A text that already had something to fix is not held back for it.
 *
 * @throws a 400 that says what the combination breaks.
 */
export function checkCombined(
  kind: DocumentKind,
  document: LiveText,
  current: RevisionContent,
  combined: RevisionContent,
): void {
  try {
    proposedContent(kind, document, current, combined);
  } catch (caughtError) {
    if (!(caughtError instanceof ApiFailure)) throw caughtError;
    if (isSavable(kind, document, current)) throw caughtError;
  }
}

function isSavable(kind: DocumentKind, document: LiveText, content: RevisionContent): boolean {
  try {
    proposedContent(kind, document, content, content);
    return true;
  } catch (caughtError) {
    if (caughtError instanceof ApiFailure) return false;
    throw caughtError;
  }
}

/** The text a proposal starts from. */
export interface ProposalBase {
  content: RevisionContent;
  /** Its revision, asked for last: a proposal that is refused leaves no version behind. */
  number: () => Promise<number>;
}

/** The text of now, which becomes a version when a proposal starts from it. */
export const liveBase = (env: Bindings, { kind, document, at }: LiveDocument): ProposalBase => ({
  content: contentOf(kind, document),
  number: async () => (await confirmRevision(env, kind, document, at)).number,
});

/**
 * Keeps a proposal over a revision.
 *
 * @param sent the text it proposes and what it says about what is protected (`ProtectionClaims`).
 * @param options `addresses` says which comments its text answers, and `claiming` when it has to say what happens with each protected meaning.
 * @throws a 400 when it leaves the text as it was, or what `checkedClaims` throws.
 */
export async function propose(
  env: Bindings,
  { kind, document }: LiveDocument,
  base: ProposalBase,
  sent: Record<string, unknown>,
  options: {
    id?: string | undefined;
    author: RevisionAuthor;
    claiming?: boolean;
    addresses?: (content: RevisionContent) => AddressedComments[];
  },
): Promise<Candidate> {
  const { id = newContentId(), author, claiming = false, addresses } = options;
  const checked = await checkedProposal(env, { kind, document }, base.content, sent, claiming);
  return await saveCandidate(env, {
    id,
    document: { kind, id: document.id },
    base: await base.number(),
    author,
    at: new Date().toISOString(),
    ...checked,
    ...(addresses ? { addresses: addresses(checked.content) } : {}),
  });
}

/** The text of a proposal and what it says about what is protected. It keeps nothing. */
export async function checkedProposal(
  env: Bindings,
  { kind, document }: Omit<LiveDocument, "at">,
  base: RevisionContent,
  sent: Record<string, unknown>,
  claiming: boolean,
): Promise<{ content: RevisionContent } & ProtectionClaims> {
  const { keeps, breaks, ...text } = sent;
  const content = proposedContent(kind, document, base, text);
  if (sameContent(content, base)) fail(400, NOTHING_CHANGES);
  const protections = await readProtections(env, kind, document.id);
  const claims = checkedClaims(kind, protections, base, content, { keeps, breaks }, claiming);
  return { content, ...claims };
}
