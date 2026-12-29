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
import type { SceneBoard } from "../../comun/scenes.ts";
import type { Bindings } from "../env.ts";
import { ApiFailure, fail, isPlainObject } from "../http.ts";
import { ideaWithContent } from "./apply-content.ts";
import { decideCandidate, saveCandidate } from "./candidates.ts";
import { answeredBy, cleanMessage, withReply } from "./document-chat.ts";
import { editedIdea, type Idea } from "./ideas.ts";
import { newScript, type Script } from "./preproduction.ts";
import { checkedClaims, readProtections } from "./protections.ts";
import { confirmRevision, contentOf, sameContent } from "./revisions.ts";
import { cleanDirection } from "./scenes.ts";

/** What can have proposals. */
export type LiveText = Idea | Script | SceneBoard;

/** An open document, with when it was saved. */
export interface LiveDocument {
  kind: DocumentKind;
  document: LiveText;
  at: string;
}

const NOT_REPLACEMENTS =
  'Mandá cada cambio (replace) con el mensaje que lo pidió y el texto nuevo: [{"message": "…", "text": "…"}].';
const NO_SELECTION = "Ese mensaje no espera respuesta o no eligió un fragmento: no hay qué reemplazar.";
const EMPTY_REPLACEMENT = "Falta el texto que reemplaza al fragmento elegido.";
const OVERLAPPING = "Los fragmentos elegidos se pisan: respondé con un solo reemplazo.";
const NOTHING_CHANGES = "La propuesta deja el texto igual. Indicá qué cambia.";
const NO_VERSION = "Falta el texto del que parte tu cambio (version): lo muestra pending-chats, junto a la idea.";
const CHANGED_WHILE_WRITING =
  "La idea cambió mientras preparabas la respuesta. Volvé a mirar pending-chats y mandá el cambio sobre lo que dice ahora.";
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
  const answered = answeredBy(messages, answer);
  const candidate =
    (await proposeReplacements(env, live, answered, sent, author)) ??
    (answered.some(({ place }) => place) ? null : await proposeRewrite(env, live, sent, author));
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
 * @param options `claiming` when it has to say what happens with each protected meaning.
 * @throws a 400 when it leaves the text as it was, or what `checkedClaims` throws.
 */
export async function propose(
  env: Bindings,
  { kind, document }: LiveDocument,
  base: ProposalBase,
  sent: Record<string, unknown>,
  options: { id?: string | undefined; author: RevisionAuthor; claiming?: boolean },
): Promise<Candidate> {
  const { id = newContentId(), author, claiming = false } = options;
  const { keeps, breaks, ...text } = sent;
  const content = proposedContent(kind, document, base.content, text);
  if (sameContent(content, base.content)) fail(400, NOTHING_CHANGES);
  const protections = await readProtections(env, kind, document.id);
  const claims = checkedClaims(kind, protections, base.content, content, { keeps, breaks }, claiming);
  return await saveCandidate(env, {
    id,
    document: { kind, id: document.id },
    base: await base.number(),
    author,
    at: new Date().toISOString(),
    content,
    ...claims,
  });
}

/**
 * The proposal that comes with an answer about a whole idea: its title, its text or its tags.
 *
 * @returns the proposal, or null when the answer only talks.
 * @throws a 409 when the idea is not the one Faro read, so what the person wrote meanwhile is never taken back.
 */
async function proposeRewrite(
  env: Bindings,
  live: LiveDocument,
  sent: Record<string, unknown>,
  author: RevisionAuthor,
): Promise<Candidate | null> {
  const { kind, document } = live;
  const change = Object.fromEntries(
    ["title", "body", "tags"].flatMap((field) => (Object.hasOwn(sent, field) ? [[field, sent[field]]] : [])),
  );
  if (kind !== "ideas" || !Object.keys(change).length) return null;
  if (typeof sent.version !== "string") return fail(400, NO_VERSION);
  if (sent.version !== versionStamp(kind, document)) fail(409, CHANGED_WHILE_WRITING);
  const { keeps, breaks } = sent;
  return await propose(env, live, liveBase(env, live), { ...change, keeps, breaks }, { author, claiming: true });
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
  sent: Record<string, unknown>,
  author: RevisionAuthor,
): Promise<Candidate | null> {
  const { replace } = sent;
  if (replace === undefined) return null;
  if (!Array.isArray(replace) || !replace.length || !replace.every(isPlainObject)) return fail(400, NOT_REPLACEMENTS);
  const { kind, document } = live;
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
  const { keeps, breaks } = sent;
  return await propose(env, live, liveBase(env, live), { ...changed, keeps, breaks }, { author, claiming: true });
}
