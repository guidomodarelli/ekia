/**
 * How a proposal is made: over a confirmed revision, checked as if it were saved, and waiting for a decision
 * (`candidates.ts`). One about the words a person selected can only change those words.
 */
import { newContentId } from "../../comun/content-id.ts";
import type { ChatMessage } from "../../comun/document-chat.ts";
import {
  findPlace,
  replacedText,
  versionStamp,
  withFieldText,
  type FoundPlace,
} from "../../comun/document-selection.ts";
import type { Candidate, DocumentKind, RevisionAuthor, RevisionContent } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { ApiFailure, fail, isPlainObject } from "../http.ts";
import { ideaWithContent } from "./apply-content.ts";
import { decideCandidate, saveCandidate } from "./candidates.ts";
import { answeredBy, cleanMessage, withReply } from "./document-chat.ts";
import { editedIdea, type Idea } from "./ideas.ts";
import { newScript, type Script } from "./preproduction.ts";
import { confirmRevision, contentOf, sameContent } from "./revisions.ts";

/** An open document, with when it was saved. */
export interface LiveDocument {
  kind: DocumentKind;
  document: Idea | Script;
  at: string;
}

const NOT_REPLACEMENTS =
  'Mandá cada cambio (replace) con el mensaje que lo pidió y el texto nuevo: [{"message": "…", "text": "…"}].';
const NO_SELECTION = "Ese mensaje no espera respuesta o no eligió un fragmento: no hay qué reemplazar.";
const EMPTY_REPLACEMENT = "Falta el texto que reemplaza al fragmento elegido.";
const OVERLAPPING = "Los fragmentos elegidos se pisan: respondé con un solo reemplazo.";
const LOST_WHILE_WRITING =
  "El fragmento cambió mientras lo preparabas. Contestá sin reemplazo y pedile que lo vuelva a elegir.";

/**
 * Answers a conversation, with the proposal the answer brings. The proposal exists before the answer that shows it, and
 * goes away when that answer is refused.
 *
 * @param write saves the answer over the conversation of now.
 */
export async function answerWithProposal<Answer>(
  env: Bindings,
  live: LiveDocument,
  messages: ChatMessage[],
  sent: Record<string, unknown>,
  author: RevisionAuthor,
  write: (proposal: string | undefined) => Promise<Answer>,
): Promise<Answer> {
  const at = new Date().toISOString();
  const answer = withReply(messages, sent, at).at(-1)!;
  const candidate = await proposeReplacements(env, live, answeredBy(messages, answer), sent.replace, author);
  try {
    return await write(candidate?.id);
  } catch (caughtError) {
    if (candidate) await decideCandidate(env, live.kind, live.document.id, candidate.id, { result: "discarded", at });
    throw caughtError;
  }
}

/** The text a proposal would leave, checked as if it were saved. */
function proposedContent(
  kind: DocumentKind,
  document: Idea | Script,
  base: RevisionContent,
  sent: Record<string, unknown>,
): RevisionContent {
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

/** Keeps a proposal over a revision. @throws a 400 when it leaves the text as it was. */
export async function propose(
  env: Bindings,
  { kind, document }: LiveDocument,
  base: { number: number; content: RevisionContent },
  sent: Record<string, unknown>,
  { id = newContentId(), author }: { id?: string | undefined; author: RevisionAuthor },
): Promise<Candidate> {
  const content = proposedContent(kind, document, base.content, sent);
  if (sameContent(content, base.content)) fail(400, "La propuesta deja el texto igual. Indicá qué cambia.");
  return await saveCandidate(env, {
    id,
    document: { kind, id: document.id },
    base: base.number,
    author,
    at: new Date().toISOString(),
    content,
  });
}

/**
 * The proposal that comes with an answer: other words for the ones that were selected, and nothing else.
 *
 * @param answered the messages the answer settles.
 * @returns the proposal, or null when the answer brings none.
 * @throws a 400 for a replacement nobody asked for, or a 409 when the selected words are not there any more.
 */
async function proposeReplacements(
  env: Bindings,
  live: LiveDocument,
  answered: readonly ChatMessage[],
  replace: unknown,
  author: RevisionAuthor,
): Promise<Candidate | null> {
  if (replace === undefined) return null;
  if (!Array.isArray(replace) || !replace.length || !replace.every(isPlainObject)) return fail(400, NOT_REPLACEMENTS);
  const { kind, document, at } = live;
  const content = contentOf(kind, document);
  const changes = replace.map((change): { place: FoundPlace; text: string } => {
    const message = answered.find(({ id }) => id === change.message);
    if (!message?.place || !message.quote) return fail(400, NO_SELECTION);
    const text = cleanMessage(change.text, EMPTY_REPLACEMENT);
    const place = findPlace(kind, content, message.quote, message.place, versionStamp(kind, document));
    return { place: place ?? fail(409, LOST_WHILE_WRITING), text };
  });
  // from the end of each text, so no place moves while the others are written
  // oxlint-disable-next-line unicorn/no-array-sort -- a copy of its own; ES2022 has no toSorted
  const fromTheEnd = [...changes].sort((first, second) => second.place.from - first.place.from);
  const written = new Map<string, { text: string; from: number }>();
  for (const { place, text } of fromTheEnd) {
    const done = written.get(place.field.id);
    if (done && place.to > done.from) fail(400, OVERLAPPING);
    const field = { ...place.field, text: done?.text ?? place.field.text };
    written.set(field.id, { text: replacedText(kind, { ...place, field }, text), from: place.from });
  }
  const changed = [...written].reduce((next, [field, { text }]) => withFieldText(kind, next, field, text), content);
  const base = await confirmRevision(env, kind, document, at);
  return await propose(env, live, base, changed, { author });
}
