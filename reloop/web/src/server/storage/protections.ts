/**
 * What a person protected in an idea or a script (`history/protections/<kind>/<id>.json`), and the refusal of a change
 * that would lose it. The person unlocks: whoever writes for them can only propose.
 */
import { isContentId } from "../../comun/content-id.ts";
import { MAX_QUOTE_LENGTH } from "../../comun/document-chat.ts";
import {
  MAX_CONDITION_LENGTH,
  MAX_PROTECTIONS,
  partOf,
  PROTECTION_MODES,
  protectedText,
  timesThere,
  wordsLost,
  type Protection,
} from "../../comun/protections.ts";
import { readingOf, readWords, syntaxOf, textFields } from "../../comun/document-selection.ts";
import type { DocumentKind, RevisionContent } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";

const PROTECTIONS = "history/protections/";
const WRITE_ATTEMPTS = 12;
/** The document is not broken nor outdated: something in it is locked. */
const LOCKED = 423;

const NOT_A_PROTECTION = "Elegí en el texto lo que querés proteger.";
const NO_CONDITION = "Escribí qué tiene que seguir diciendo el texto.";
const LONG_CONDITION = `Contalo en hasta ${MAX_CONDITION_LENGTH} caracteres.`;
const LOST_WORDS = "Ese fragmento cambió o ya no está. Volvé a elegirlo en el texto.";
const PART_OF_A_WORD = "Elegí palabras enteras para protegerlas.";
const TOO_MANY = `Van hasta ${MAX_PROTECTIONS} protecciones por documento. Quitá alguna que ya no haga falta.`;
const MISSING_PROTECTION = "Esa protección ya no está.";

const keyOf = (kind: DocumentKind, id: string) => `${PROTECTIONS}${kind}/${id}.json`;

async function snapshot(env: Bindings, kind: DocumentKind, id: string) {
  const stored = await env.VIDEOS.get(keyOf(kind, id));
  const protections = stored ? (await stored.json<{ protections: Protection[] }>()).protections : [];
  return { protections, etag: stored?.etag };
}

export const readProtections = async (env: Bindings, kind: DocumentKind, id: string): Promise<Protection[]> =>
  (await snapshot(env, kind, id)).protections;

/** Changes the list over the newest one. `change` returns the same list to leave it as it is. */
async function changeProtections(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  change: (protections: Protection[]) => Protection[],
): Promise<Protection[]> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const { protections, etag } = await snapshot(env, kind, id);
    const next = change(protections);
    if (next === protections) return protections;
    const written = await env.VIDEOS.put(keyOf(kind, id), JSON.stringify({ protections: next }), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return next;
  }
  throw new Error(
    `changeProtections: no se pudo guardar ${keyOf(kind, id)} después de ${WRITE_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/** The protection as it was sent, checked against the text of now. */
function checkedProtection(kind: DocumentKind, content: RevisionContent, sent: unknown): Protection {
  if (!isPlainObject(sent)) return fail(400, NOT_A_PROTECTION);
  const mode = PROTECTION_MODES.find((known) => known === sent.mode);
  const quote = typeof sent.quote === "string" ? sent.quote.trim() : "";
  const field = textFields(kind, content).find(({ id }) => id === sent.field || partOf(id) === sent.field);
  if (typeof sent.id !== "string" || !isContentId(sent.id) || !mode || !quote || quote.length > MAX_QUOTE_LENGTH)
    return fail(400, NOT_A_PROTECTION);
  if (!field) return fail(409, LOST_WORDS);
  const protection: Protection = { id: sent.id, mode, part: partOf(field.id), quote, at: new Date().toISOString() };
  if (!timesThere(kind, content, protection)) {
    const cut = textFields(kind, content).some(
      ({ id, text }) =>
        partOf(id) === protection.part && readingOf(syntaxOf(kind, id), text).text.includes(readWords(quote)),
    );
    return cut ? fail(400, PART_OF_A_WORD) : fail(409, LOST_WORDS);
  }
  if (mode === "words") return protection;
  const condition = typeof sent.condition === "string" ? sent.condition.replace(/\s+/g, " ").trim() : "";
  if (!condition) return fail(400, NO_CONDITION);
  if (condition.length > MAX_CONDITION_LENGTH) return fail(400, LONG_CONDITION);
  return { ...protection, condition };
}

/** Protects a part of the document. Protecting the same again leaves the one that is there. */
export async function addProtection(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  content: RevisionContent,
  sent: unknown,
): Promise<Protection[]> {
  const added = checkedProtection(kind, content, sent);
  const same = ({ mode, part, quote, condition }: Protection) =>
    mode === added.mode && part === added.part && quote === added.quote && condition === added.condition;
  return await changeProtections(env, kind, id, (protections) => {
    if (protections.some((known) => known.id === added.id || same(known))) return protections;
    if (protections.length >= MAX_PROTECTIONS) return fail(409, TOO_MANY);
    return [...protections, added];
  });
}

/** @throws a 404 when none of them is there. */
export const removeProtection = (env: Bindings, kind: DocumentKind, id: string, protection: string) =>
  changeProtections(env, kind, id, (protections) => {
    const left = protections.filter((known) => known.id !== protection);
    return left.length < protections.length ? left : fail(404, MISSING_PROTECTION);
  });

/** Takes off what the person unlocked to accept a change. One that is not there any more was already taken off. */
export async function unlock(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  unlocked: readonly string[],
): Promise<void> {
  if (!unlocked.length) return;
  await changeProtections(env, kind, id, (protections) => {
    const left = protections.filter((known) => !unlocked.includes(known.id));
    return left.length < protections.length ? left : protections;
  });
}

export const deleteProtections = (env: Bindings, kind: DocumentKind, id: string) => env.VIDEOS.delete(keyOf(kind, id));

const listed = (protections: readonly Protection[]) =>
  protections.map((protection) => `${protectedText(protection)} (${protection.id})`).join(", ");

/** Stops what the person did not unlock. @throws a 423 with what is protected. */
export function refuseLocked(broken: readonly Protection[], unlocked: readonly string[], message: string): void {
  const locked = broken.filter(({ id }) => !unlocked.includes(id));
  if (locked.length) fail(LOCKED, `${message} ${listed(locked)}`, { protections: locked });
}

const PROTECTED_WRITE = "La persona protegió esto y solo ella lo desbloquea. Proponé el cambio en la conversación:";

/** Keeps the protected words out of a whole version that Claude writes on its own. @throws a 423. */
export async function refuseWriteOver(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  before: RevisionContent,
  after: RevisionContent,
): Promise<void> {
  const protections = await readProtections(env, kind, id);
  refuseLocked(wordsLost(kind, protections, before, after), [], PROTECTED_WRITE);
}

/** What Faro says about the protections when it proposes a change. */
export interface ProtectionClaims {
  /** How each meaning is still met, by the id of its protection. */
  keeps?: Record<string, string>;
  /** The protections the change does not respect, because the person asked for something that contradicts them. */
  breaks?: string[];
}

const BREAKS_WORDS =
  "Tu cambio toca palabras protegidas. Dejalas como están, o si el pedido las contradice explicalo y repetí con --breaks <id>:";
const NEEDS_CLAIM = "Decí cómo se mantiene cada condición con --keeps <id> «…», o pasá --breaks <id> si se pierde:";

/**
 * Checks a proposal against what is protected, before anything is kept.
 *
 * @param claiming whoever proposes has to say what happens with each meaning.
 * @returns what was said, to keep it with the proposal.
 * @throws a 423 when it loses protected words without saying it, or a 400 when a meaning was left without an answer.
 */
export function checkedClaims(
  kind: DocumentKind,
  protections: readonly Protection[],
  before: RevisionContent,
  after: RevisionContent,
  sent: Record<string, unknown>,
  claiming: boolean,
): ProtectionClaims {
  const known = new Map(protections.map((protection) => [protection.id, protection]));
  const breaks = (Array.isArray(sent.breaks) ? sent.breaks : []).filter((id): id is string => known.has(String(id)));
  const keeps = Object.fromEntries(
    Object.entries(isPlainObject(sent.keeps) ? sent.keeps : {}).flatMap(([id, said]) => {
      const text = typeof said === "string" ? said.replace(/\s+/g, " ").trim().slice(0, MAX_CONDITION_LENGTH) : "";
      return text && known.get(id)?.mode === "meaning" && !breaks.includes(id) ? [[id, text] as const] : [];
    }),
  );
  refuseLocked(wordsLost(kind, protections, before, after), breaks, BREAKS_WORDS);
  const silent = protections.filter(({ id, mode }) => mode === "meaning" && !keeps[id] && !breaks.includes(id));
  if (claiming && silent.length) fail(400, `${NEEDS_CLAIM} ${listed(silent)}`, { protections: silent });
  return {
    ...(Object.keys(keeps).length ? { keeps } : {}),
    ...(breaks.length ? { breaks } : {}),
  };
}
