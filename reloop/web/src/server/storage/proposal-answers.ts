/**
 * The proposals Faro answers with: other words for a selection, a whole idea written again or several takes on the same
 * request. One about the words a person selected can only change those words.
 */
import { canBring, CHAT_MODES } from "../../comun/chat-modes.ts";
import { piecesOf, type PieceList } from "../../comun/document-pieces.ts";
import { newContentId } from "../../comun/content-id.ts";
import type { ChatMessage } from "../../comun/document-chat.ts";
import {
  findPlace,
  replacedText,
  textFields,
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
  type DocumentKind,
  type RevisionContent,
} from "../../comun/revisions.ts";
import { commentPlace, openComments, type CommentReply } from "../../comun/document-comments.ts";
import { partOf, timesThere } from "../../comun/protections.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { allCandidates, decideCandidate, saveCandidate } from "./candidates.ts";
import { answeredBy, cleanMessage, withReply } from "./document-chat.ts";
import { verdictsOf } from "./script-verdicts.ts";
import { visibleText } from "./document-text.ts";
import { readComments, replyToComments } from "./document-comments.ts";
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
  ["replace", "resolve", "title", "body", "tags"].some((field) => Object.hasOwn(sent, field));

const NOT_RESOLUTIONS =
  'Mandá cada cambio (resolve) con sus comentarios y el texto nuevo: [{"comments": ["…"], "text": "…"}], y los que quedan (leave) con el motivo: [{"comment": "…", "reason": "…"}].';
const NOT_ASKED = "Ese comentario no está entre los que pidió resolver:";
const UNANSWERED = "Falta decir qué pasa con cada comentario. Resolvelo (resolve) o dejalo con su motivo (leave):";
const TWICE = "Cada comentario va una sola vez, resuelto o pendiente:";
const APART = "Esos comentarios son sobre palabras distintas: mandá un cambio para cada uno.";
const ONLY_COMMENTS = "Mandá los cambios de los comentarios solos, sin otro reemplazo, texto entero ni alternativas.";
const MOVED_ON = "Cambiaste esa frase mientras lo preparaba y no la toqué. Mirá si todavía hace falta.";

const CLARIFY_ALONE =
  "Si pedís una precisión (clarify), mandá solo la pregunta. El cambio va cuando la persona conteste.";
const readOnly = (label: string) =>
  `La persona eligió ${label}: contestá sin propuesta. Si conviene un cambio, contalo y que ella elija Editar.`;
const ONLY_OPTIONS =
  "La persona eligió Explorar: mandá alternativas (alternatives), así el original queda para comparar.";

const approachOf = ({ approach }: Record<string, unknown>) => (typeof approach === "string" ? approach.trim() : "");

/** The messages whose words these changes replace. */
const replacedBy = (replace: unknown): unknown[] =>
  Array.isArray(replace) ? replace.filter(isPlainObject).map(({ message }) => message) : [];

/**
 * An answer brings only what the person wanted back. The messages it names decide, and without names any of the ones it
 * answers can be the one that asked for it.
 *
 * @throws a 400 that says how to answer.
 */
function checkModes(answered: readonly ChatMessage[], sent: Record<string, unknown>): void {
  const brought = ["replace", "resolve", "alternatives", "title", "body", "tags"].filter(
    (field) => sent[field] !== undefined,
  );
  if (!brought.length) return;
  if (sent.clarify) fail(400, CLARIFY_ALONE);
  const what = brought.every((field) => field === "alternatives") ? "options" : "changes";
  const options = Array.isArray(sent.alternatives) ? sent.alternatives.filter(isPlainObject) : [];
  const names = new Set([sent.replace, ...options.map(({ replace }) => replace)].flatMap(replacedBy));
  const live = answered.filter(({ cancelled }) => !cancelled);
  const named = live.filter(({ id, comments }) => names.has(id) || (sent.resolve !== undefined && comments));
  const allowed = named.length
    ? named.every((message) => canBring(message, what))
    : live.some((message) => canBring(message, what));
  if (allowed) return;
  const refusing = (named.length ? named : live).find((message) => !canBring(message, what))!;
  const { label, brings } = CHAT_MODES[refusing.mode!];
  fail(400, brings === "options" ? ONLY_OPTIONS : readOnly(label));
}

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
  checkModes(answered, sent);
  const review = answered.filter(({ mode }) => mode === "review").at(-1);
  if (
    review &&
    live.kind === "scripts" &&
    "ganchos" in live.document &&
    (hasDirectChange(sent) || sent.alternatives !== undefined)
  ) {
    const { versions } = await verdictsOf(env, live.document);
    const reading = versions[0]?.verdict;
    if (
      !reading?.blind ||
      reading.decision === "pending" ||
      reading.readAt < review.at ||
      versions.some(({ verdict }) => verdict?.id !== reading.id)
    ) {
      fail(
        409,
        "Primero guardá la lectura independiente de este pedido sobre el guion actual. Si sigue pendiente, respondé sin propuesta.",
      );
    }
  }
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
  const comments = await answeredComments(env, live, answered, sent, at, author);
  const made = sent.alternatives === undefined ? [] : await proposeAlternatives(env, live, answered, sent, author);
  if (!made.length) {
    const candidate =
      (comments.changes.length ? await proposeForComments(env, live, comments.changes, sent, author) : null) ??
      (await proposeReplacements(env, live, answered, sent, author)) ??
      (answered.some(({ place }) => place) ? null : await proposeRewrite(env, live, sent, author));
    if (candidate) made.push(candidate);
  }
  try {
    const written = await write(made[0]?.id);
    await replyToComments(env, live.kind, live.document.id, comments.left);
    return written;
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
  const changes = replace.map((change): PlacedText => {
    const message = answered.find(({ id }) => id === change.message);
    if (!message?.place || !message.quote) return fail(400, NO_SELECTION);
    const text = cleanMessage(change.text, EMPTY_REPLACEMENT);
    const place = findPlace(kind, content, message.quote, message.place, versionStamp(kind, document));
    return { place: place ?? fail(409, LOST_WHILE_WRITING), text };
  });
  return withTexts(kind, content, changes);
}

interface PlacedText {
  place: FoundPlace;
  text: string;
}

/** The content with those texts in their places. @throws a 400 when two of them are about the same words. */
function withTexts(kind: DocumentKind, content: RevisionContent, changes: readonly PlacedText[]): RevisionContent {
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

interface CommentAnswer {
  changes: (PlacedText & { comments: string[]; quote: string })[];
  /** What to say in the ones that stay open. */
  left: ReadonlyMap<string, CommentReply>;
}

/**
 * What an answer does with each comment the person asked about: other words for what it is about, or a reason to leave
 * it. One whose phrase changed meanwhile is left alone and the others go on.
 *
 * @throws a 400 when one has no answer or two, or a 409 when every phrase changed.
 */
async function answeredComments(
  env: Bindings,
  { kind, document }: LiveDocument,
  answered: readonly ChatMessage[],
  sent: Record<string, unknown>,
  at: string,
  author: RevisionAuthor,
): Promise<CommentAnswer> {
  const { resolve = [], leave = [] } = sent;
  const wanted = answered.flatMap(({ comments = [] }) => comments);
  const nothing = { changes: [], left: new Map<string, CommentReply>() };
  if (!wanted.length && sent.resolve === undefined && sent.leave === undefined) return nothing;
  if (!Array.isArray(resolve) || !Array.isArray(leave) || ![...resolve, ...leave].every(isPlainObject))
    return fail(400, NOT_RESOLUTIONS);
  if (["replace", "alternatives", "title", "body", "tags"].some((field) => sent[field] !== undefined))
    return fail(400, ONLY_COMMENTS);
  const asked = new Map(
    openComments(await readComments(env, kind, document.id)).flatMap((one) =>
      wanted.includes(one.id) ? [[one.id, one] as const] : [],
    ),
  );
  const groups = (resolve as Record<string, unknown>[]).map(({ comments, text }) => {
    if (!Array.isArray(comments) || !comments.length) return fail(400, NOT_RESOLUTIONS);
    return { ids: comments.map(String), text: cleanMessage(text, EMPTY_REPLACEMENT) };
  });
  const kept = (leave as Record<string, unknown>[]).map(({ comment, reason }) => ({
    id: String(comment),
    reason: cleanMessage(reason, NOT_RESOLUTIONS),
  }));
  const named = [...groups.flatMap(({ ids }) => ids), ...kept.map(({ id }) => id)];
  // one that was resolved or deleted meanwhile needs no answer
  const strange = named.find((id) => !wanted.includes(id));
  if (strange !== undefined) return fail(400, `${NOT_ASKED} ${strange}`);
  const twice = named.find((id, index) => named.indexOf(id) !== index);
  if (twice !== undefined) return fail(400, `${TWICE} ${twice}`);
  const missing = [...asked.keys()].filter((id) => !named.includes(id));
  if (missing.length) return fail(400, `${UNANSWERED} ${missing.join(", ")}`);

  const content = contentOf(kind, document);
  const reply = (text: string): CommentReply => ({ id: newContentId(), author, text, at });
  const left = new Map(kept.flatMap(({ id, reason }) => (asked.has(id) ? [[id, reply(reason)] as const] : [])));
  const changes: CommentAnswer["changes"] = [];
  for (const { ids, text } of groups) {
    const placed = ids.flatMap((id) => {
      const comment = asked.get(id);
      const place = comment && commentPlace(kind, content, comment, versionStamp(kind, document));
      if (comment && !place) left.set(id, reply(MOVED_ON));
      return place ? [{ id, place }] : [];
    });
    if (placed.length)
      changes.push({ comments: placed.map(({ id }) => id), text, ...joined(placed.map((one) => one.place)) });
  }
  return groups.length && asked.size && !changes.length && !kept.length
    ? fail(409, LOST_WHILE_WRITING)
    : { changes, left };
}

/** The words of several comments that share some, as one place. @throws a 400 when they are apart. */
function joined(places: readonly FoundPlace[]): { place: FoundPlace; quote: string } {
  // oxlint-disable-next-line unicorn/no-array-sort -- a copy of its own; ES2022 has no toSorted
  const [first, ...others] = [...places].sort((one, other) => one.from - other.from);
  const place = { ...first! };
  for (const { field, from, to } of others) {
    if (field.id !== place.field.id || from >= place.to) return fail(400, APART);
    place.to = Math.max(place.to, to);
  }
  return { place, quote: place.field.text.slice(place.from, place.to) };
}

/** Scripts are picked one field at a time. In the body of an idea each sentence can be picked separately. */
function passageOf(kind: DocumentKind, place: FoundPlace) {
  const { field, from, to } = place;
  if (kind === "ideas" && field.id === "body") {
    let start = 0;
    for (const [index, sentence] of (piecesOf(kind, { body: field.text }).lists.body ?? []).entries()) {
      const end = start + sentence.text.length;
      if (start <= from && to <= end) return { start, end, unit: { list: "body" as const, from: index } };
      start = end;
    }
  }
  const [part, number = "1"] = field.id.split("-");
  const list: PieceList = part === "hook" ? "openings" : part === "body" ? "lines" : "closings";
  const unit = kind === "scripts" ? ({ list, from: Number(number) - 1 } as const) : undefined;
  return { start: 0, end: field.text.length, unit };
}

/** One proposal with what answers the comments. Each change keeps which ones it is for. */
async function proposeForComments(
  env: Bindings,
  live: LiveDocument,
  changes: CommentAnswer["changes"],
  { keeps, breaks }: Record<string, unknown>,
  author: RevisionAuthor,
): Promise<Candidate> {
  const { kind, document } = live;
  const base = contentOf(kind, document);
  const changed = withTexts(kind, base, changes);
  const addresses = (content: RevisionContent) =>
    changes.map(({ comments, place, quote, text }) => {
      const { field } = place;
      const part = partOf(field.id);
      const { start, end, unit } = passageOf(kind, place);
      const together = changes.filter(
        ({ place: other }) => other.field.id === field.id && start <= other.from && other.to <= end,
      );
      const alone = together.length === changes.length ? content : withTexts(kind, base, together);
      const count = (words: string, inText = alone) => timesThere(kind, inText, { part, quote: words });
      // Another passage may add the same words, or take away the ones this change adds.
      // In that case use the surrounding phrase to tell which replacement went in.
      let from = quote;
      let to = text;
      if (alone !== content && (count(text) !== count(text, content) || count(quote) < count(quote, content))) {
        const written = textFields(kind, alone).find((item) => item.id === field.id)!.text;
        const phrase = (value: string) => {
          const words = value.slice(start, end + value.length - field.text.length).trim();
          return kind === "scripts" ? visibleText(words) : words;
        };
        from = phrase(field.text);
        to = phrase(written);
      }
      const there = count(to);
      const repeated = unit && alone !== content && count(to, content) > there;
      return { comments, change: { part, from, to, left: count(from), there, ...(repeated ? { unit } : {}) } };
    });
  return await propose(
    env,
    live,
    liveBase(env, live),
    { ...changed, keeps, breaks },
    { author, claiming: true, addresses },
  );
}
