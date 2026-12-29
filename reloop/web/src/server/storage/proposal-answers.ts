/**
 * The proposals Faro answers with: other words for a selection, a whole idea written again or several takes on the same
 * request. One about the words a person selected can only change those words.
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
import {
  MAX_APPROACH_LENGTH,
  MAX_OPTIONS_PER_ANSWER,
  setOf,
  type Candidate,
  type RevisionAuthor,
  type RevisionContent,
} from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { allCandidates, decideCandidate, saveCandidate } from "./candidates.ts";
import { answeredBy, cleanMessage, withReply } from "./document-chat.ts";
import { checkedProposal, liveBase, propose, type LiveDocument, type ProposalBase } from "./proposals.ts";
import { contentOf, readRevision, sameContent } from "./revisions.ts";

const NOT_REPLACEMENTS =
  'Mandá cada cambio (replace) con el mensaje que lo pidió y el texto nuevo: [{"message": "…", "text": "…"}].';
const NO_SELECTION = "Ese mensaje no espera respuesta o no eligió un fragmento: no hay qué reemplazar.";
const EMPTY_REPLACEMENT = "Falta el texto que reemplaza al fragmento elegido.";
const OVERLAPPING = "Los fragmentos elegidos se pisan: respondé con un solo reemplazo.";
const NO_VERSION = "Falta el texto del que parte tu cambio (version): lo muestra pending-chats, junto al texto.";
const CHANGED_WHILE_WRITING =
  "El texto cambió mientras preparabas la respuesta. Volvé a mirar pending-chats y mandá el cambio sobre lo que dice ahora.";
const NOT_ALTERNATIVES = `Mandá de 1 a ${MAX_OPTIONS_PER_ANSWER} alternativas, cada una con su enfoque (approach) de hasta ${MAX_APPROACH_LENGTH} caracteres.`;
const ONLY_ALTERNATIVES = "Mandá las alternativas o un solo cambio, no las dos cosas.";
const SAME_ALTERNATIVE = "Hay dos alternativas que dejan el mismo texto. Mandá una que cambie algo más.";
const ONLY_THE_FRAGMENT = "La persona eligió un fragmento: cada alternativa va con replace y cambia solo eso.";
const LOST_WHILE_WRITING =
  "El fragmento cambió mientras lo preparabas. Contestá sin reemplazo y pedile que lo vuelva a elegir.";

const ONLY_BODY =
  "Para explorar otra dirección, mandá solo alternativas del desarrollo. Conservá el comienzo y el cierre.";

const hasDirectChange = (sent: Record<string, unknown>) =>
  ["replace", "title", "body", "tags"].some((field) => Object.hasOwn(sent, field));

const approachOf = ({ approach }: Record<string, unknown>) => (typeof approach === "string" ? approach.trim() : "");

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
  const answered = answeredBy(messages, answer).filter(({ cancelled }) => !cancelled);
  const exploring = answered.filter(({ exploreFrom }) => exploreFrom !== undefined);
  if (exploring.length) {
    if (hasDirectChange(sent)) fail(400, ONLY_BODY);
    if (
      sent.alternatives !== undefined &&
      (new Set(exploring.map((message) => message.exploreFrom)).size > 1 ||
        answered.some(({ place, variantOf }) => place || variantOf))
    )
      fail(409, "Hay pedidos con orígenes distintos. Respondé primero al pedido anterior.");
  }
  const made = sent.alternatives === undefined ? [] : await proposeAlternatives(env, live, answered, sent, author);
  if (!made.length) {
    const candidate =
      (await proposeReplacements(env, live, answered, sent, author)) ??
      (answered.some(({ place }) => place) ? null : await proposeRewrite(env, live, sent, author));
    if (candidate) made.push(candidate);
  }
  try {
    return await write(made[0]?.id);
  } catch (caughtError) {
    for (const { id } of made) await decideCandidate(env, live.kind, live.document.id, id, { result: "discarded", at });
    throw caughtError;
  }
}

/** A proposal the person wants another take on, with what its set has and the text it was written from. */
async function variantBase(env: Bindings, { kind, document }: LiveDocument, answered: readonly ChatMessage[]) {
  const from = answered.find(({ exploreFrom }) => exploreFrom !== undefined)?.exploreFrom;
  if (from !== undefined) {
    const revision =
      (await readRevision(env, kind, document.id, from)) ??
      fail(409, "No encontré esa versión. Volvé a abrir Versiones.");
    return {
      set: undefined,
      base: { content: revision.content, number: () => Promise.resolve(revision.number) },
      known: [],
      exploring: true,
    };
  }
  const asked = answered.flatMap(({ variantOf }) => variantOf ?? []).at(-1);
  const all = asked ? await allCandidates(env, kind, document.id) : [];
  const original = all.find(({ id }) => id === asked);
  const revision = original && (await readRevision(env, kind, document.id, original.base));
  if (!original || !revision) return null;
  const set = setOf(original);
  return {
    set,
    exploring: !!original.exploring,
    base: { content: revision.content, number: () => Promise.resolve(revision.number) } satisfies ProposalBase,
    known: all.filter((one) => setOf(one) === set).map(({ content }) => content),
  };
}

/**
 * Several takes on the same request, each one whole. All of them are checked before any is kept. Another take on one
 * joins its set over the same text, so it leaves no version behind and never touches the ones that were there.
 *
 * @throws a 400 that says which one is wrong, or a 409 when the text is not the one Faro read.
 */
async function proposeAlternatives(
  env: Bindings,
  live: LiveDocument,
  answered: readonly ChatMessage[],
  { alternatives, version, ...rest }: Record<string, unknown>,
  author: RevisionAuthor,
): Promise<Candidate[]> {
  const { kind, document } = live;
  if (hasDirectChange(rest)) fail(400, ONLY_ALTERNATIVES);
  const sent = Array.isArray(alternatives) && alternatives.every(isPlainObject) ? alternatives : [];
  const named = sent.every((one) => approachOf(one) && approachOf(one).length <= MAX_APPROACH_LENGTH);
  if (!sent.length || sent.length > MAX_OPTIONS_PER_ANSWER || !named) fail(400, NOT_ALTERNATIVES);
  const variant = await variantBase(env, live, answered);
  const base = variant?.base ?? liveBase(env, live);
  const selected = answered.some(({ place }) => place);
  const checked: Awaited<ReturnType<typeof checkedProposal>>[] = [];
  for (const { approach: _approach, keeps, breaks, replace, ...text } of sent) {
    if (
      variant?.exploring &&
      (replace !== undefined || Object.keys(text).some((key) => key !== (kind === "scripts" ? "partes" : "body")))
    )
      fail(400, ONLY_BODY);
    if (selected && replace === undefined) fail(400, ONLY_THE_FRAGMENT);
    if (replace === undefined && !variant) {
      if (typeof version !== "string") fail(400, NO_VERSION);
      if (version !== versionStamp(kind, document)) fail(409, CHANGED_WHILE_WRITING);
    }
    const change = replace === undefined ? text : replacedContent(live, answered, replace);
    const one = await checkedProposal(env, live, base.content, { ...change, keeps, breaks }, true);
    if ([...(variant?.known ?? []), ...checked.map(({ content }) => content)].some((k) => sameContent(k, one.content)))
      fail(400, SAME_ALTERNATIVE);
    checked.push(one);
  }
  const ids = checked.map(() => newContentId());
  const number = await base.number();
  const at = new Date().toISOString();
  const made: Candidate[] = [];
  for (const [order, one] of checked.entries()) {
    const option = { set: variant?.set ?? ids[0]!, order, approach: approachOf(sent[order]!) };
    const id = ids[order]!;
    made.push(
      await saveCandidate(env, {
        id,
        document: { kind, id: document.id },
        base: number,
        author,
        at,
        option,
        ...(variant?.exploring ? { exploring: true } : {}),
        ...one,
      }),
    );
  }
  return made;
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
  const { replace, keeps, breaks } = sent;
  if (replace === undefined) return null;
  const changed = replacedContent(live, answered, replace);
  return await propose(env, live, liveBase(env, live), { ...changed, keeps, breaks }, { author, claiming: true });
}

/** The text of now with other words where the messages selected some. */
function replacedContent(
  { kind, document }: LiveDocument,
  answered: readonly ChatMessage[],
  replace: unknown,
): RevisionContent {
  if (!Array.isArray(replace) || !replace.length || !replace.every(isPlainObject)) return fail(400, NOT_REPLACEMENTS);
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
  return [...written].reduce((next, [field, { text }]) => withFieldText(kind, next, field, text), content);
}
