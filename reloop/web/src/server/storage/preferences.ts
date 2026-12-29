/**
 * The preferences of an open document: what applies to it, what the person repeats across the documents of the same
 * profile, and saving, ignoring or taking off. What is saved lives in `preference-store.ts`.
 */
import { isContentId } from "../../comun/content-id.ts";
import { suggestionsFor, type CorrectedDocument } from "../../comun/corrections.ts";
import {
  isOwner,
  isWiderOrSame,
  MAX_PREFERENCE_LENGTH,
  MAX_PREFERENCES_PER_TARGET,
  preferencesFor,
  PREFERENCE_SCOPES,
  profileOf,
  reaches,
  ruleKey,
  sameRule,
  targetOf,
  type DocumentPreferences,
  type OwnedDocument,
  type Preference,
  type SavedPreference,
} from "../../comun/preferences.ts";
import type { DocumentKind, RevisionAuthor } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { workspaceOf } from "../production/workspace.ts";
import { readScriptChat } from "./document-chat.ts";
import { readComments } from "./document-comments.ts";
import { visibleText } from "./document-text.ts";
import { readIdeas, type Idea } from "./ideas.ts";
import { changeStored, keyOf, owned, readStored, type Ignored, type StoredPreferences } from "./preference-store.ts";
import { PRE_SCRIPTS, type Script } from "./preproduction.ts";
import { contentOf, readRevisions } from "./revisions.ts";

/** How many documents of a profile are read to find what is repeated: the ones that got their name last. */
export const MAX_READ_DOCUMENTS = 60;

const NOT_A_PREFERENCE = "Escribí qué tiene que tener en cuenta Faro.";
const LONG_PREFERENCE = `Contalo en hasta ${MAX_PREFERENCE_LENGTH} caracteres.`;
const NOT_A_SCOPE = "Elegí hasta dónde vale: este texto, el proyecto o el perfil.";
const NOT_AN_OWNER = "Escribí de quién es con letras, números y guiones. Por ejemplo, ana o ana/taller.";
const OWNER_CHANGED =
  "Cambió de quién es este texto. Revisá el proyecto y elegí de nuevo dónde guardar la preferencia.";
const NO_OWNER = "Falta decir de quién es este texto.";
const NO_PROJECT = "Este texto no tiene un proyecto. Decí de cuál es.";
const TOO_MANY = `Van hasta ${MAX_PREFERENCES_PER_TARGET} preferencias en cada lugar. Quitá alguna que ya no uses.`;
const MISSING_PREFERENCE = "Esa preferencia ya no está.";
const MISSING_SUGGESTION = "Esa sugerencia ya no está. Volvé a abrir las preferencias.";

/** The document of the request, as it is now. */
export interface PreferredDocument {
  kind: DocumentKind;
  document: Idea | Script;
  at: string;
}

const everywhereOf = async (env: Bindings) => (await workspaceOf(env)).preferences.map(({ text }) => text);

/** What the person corrected in a document: what they wrote over each version and what they asked for. */
async function correctedDocument(
  env: Bindings,
  { kind, document, at }: PreferredDocument,
  owner: string | null,
): Promise<CorrectedDocument> {
  const { id, draft } = document;
  const [revisions, comments, messages] = await Promise.all([
    readRevisions(env, kind, id),
    readComments(env, kind, id),
    "messages" in document ? document.messages : readScriptChat(env, id),
  ]);
  const contents = new Map(revisions.map(({ number, content }) => [number, content]));
  const live = { base: draft?.base ?? null, author: draft?.author ?? null, origin: draft?.origin ?? "edit" };
  // oxlint-disable-next-line unicorn/no-array-reverse -- a copy; toReversed needs the ES2023 lib (tsconfig: ES2022)
  const oldestFirst = [...revisions].reverse();
  const written = [
    ...oldestFirst,
    // what is on the page may not be a version yet
    ...(revisions.some(({ draftId }) => draftId === draft?.id)
      ? []
      : [{ ...live, at: draft?.at ?? at, content: contentOf(kind, document) }]),
  ];
  return {
    kind,
    id,
    owner,
    title: visibleText("titulo" in document ? document.titulo : document.title),
    edits: written.flatMap(({ base, author, origin, at: when, content }) => {
      const before = base === null ? undefined : contents.get(base);
      return before && author === "person" && origin === "edit" ? [{ before, after: content, at: when }] : [];
    }),
    asked: [
      // what goes with comments or asks for another take has no words of its own
      ...messages.filter(
        (message) => message.author === "person" && !message.cancelled && !message.comments && !message.variantOf,
      ),
      ...comments.filter(({ author }) => author === "person"),
    ].map(({ text, at: when }) => ({ text, at: when })),
  };
}

/** The open document and the other ones of its profile. Without a name, only the open one: nobody guesses whose it is. */
async function correctedAround(
  env: Bindings,
  stored: StoredPreferences,
  open: PreferredDocument,
): Promise<CorrectedDocument[]> {
  const here = owned(stored, open.kind, open.document.id);
  const profile = here.owner && profileOf(here.owner);
  const others = Object.entries(stored.owners)
    .filter(([key, { name }]) => profileOf(name) === profile && key !== keyOf(here.kind, here.id))
    .sort(([, first], [, second]) => second.at.localeCompare(first.at))
    .slice(0, MAX_READ_DOCUMENTS - 1);
  const ideas = others.some(([key]) => key.startsWith("ideas/")) ? await readIdeas(env) : [];
  const read = others.map(async ([key, { name }]) => {
    const id = key.slice(key.indexOf("/") + 1);
    const idea = key.startsWith("ideas/") ? ideas.find((known) => known.id === id) : undefined;
    if (idea) return await correctedDocument(env, { kind: "ideas", document: idea, at: idea.updatedAt }, name);
    // one in the trash says nothing until it comes back
    const script = key.startsWith("scripts/") && (await env.VIDEOS.get(`${PRE_SCRIPTS}${id}.json`));
    if (!script) return null;
    const document = await script.json<Script>();
    const at = new Date(1000 * (document.editado ?? document.creado)).toISOString();
    return await correctedDocument(env, { kind: "scripts", document, at }, name);
  });
  const around = await Promise.all([correctedDocument(env, open, here.owner), ...read]);
  return around.filter((document) => document !== null);
}

const suggested = (
  here: OwnedDocument,
  documents: CorrectedDocument[],
  stored: StoredPreferences,
  everywhere: string[],
) =>
  suggestionsFor(
    here,
    documents,
    [...preferencesFor(here, stored.preferences), ...everywhere.map((text) => ({ text }))],
    stored.ignored,
  );

/** What applies to a document and what the person could save. */
export async function documentPreferences(env: Bindings, open: PreferredDocument): Promise<DocumentPreferences> {
  const [stored, everywhere] = await Promise.all([readStored(env), everywhereOf(env)]);
  const here = owned(stored, open.kind, open.document.id);
  return {
    owner: here.owner,
    owners: [...new Set(Object.values(stored.owners).map(({ name }) => name))].sort(),
    preferences: preferencesFor(here, stored.preferences),
    everywhere,
    suggestions: suggested(here, await correctedAround(env, stored, open), stored, everywhere),
  };
}

/** What applies to a text that is not written yet. @throws a 400 when it is not a name. */
export async function preferencesOfOwner(env: Bindings, owner: string | undefined) {
  if (!isOwner(owner)) return fail(400, NOT_AN_OWNER);
  const { preferences } = await readStored(env);
  const next: OwnedDocument = { kind: "scripts", id: "", owner };
  return { owner, preferences: preferencesFor(next, preferences), everywhere: await everywhereOf(env) };
}

const withOwner = (stored: StoredPreferences, key: string, name: string, by: RevisionAuthor): StoredPreferences => ({
  ...stored,
  owners: { ...stored.owners, [key]: { name, by, at: new Date().toISOString() } },
});

/** Says who a document is for. What the person said stays over what the kit says when it saves again. */
export async function nameOwner(
  env: Bindings,
  kind: DocumentKind,
  id: string,
  sent: unknown,
  by: RevisionAuthor,
): Promise<{ owner: string }> {
  if (!isOwner(sent)) return fail(400, NOT_AN_OWNER);
  const key = keyOf(kind, id);
  const saved = await changeStored(env, (stored) => {
    const known = stored.owners[key];
    return known?.name === sent || (by === "claude" && known?.by === "person")
      ? stored
      : withOwner(stored, key, sent, by);
  });
  return { owner: saved.owners[key]!.name };
}

/** Keeps a preference with the reach the person chose. What already applies as far, or further, is not said twice. */
export async function savePreference(
  env: Bindings,
  open: PreferredDocument,
  sent: Record<string, unknown>,
): Promise<SavedPreference> {
  const { kind, document } = open;
  const text = typeof sent.text === "string" ? sent.text.replace(/\s+/g, " ").trim() : "";
  const scope = PREFERENCE_SCOPES.find((known) => known === sent.scope) ?? fail(400, NOT_A_SCOPE);
  const { id, owner, expectedOwner } = sent;
  if (typeof id !== "string" || !isContentId(id) || !text) return fail(400, NOT_A_PREFERENCE);
  if (text.length > MAX_PREFERENCE_LENGTH) return fail(400, LONG_PREFERENCE);
  if ((owner !== undefined && !isOwner(owner)) || (expectedOwner !== null && !isOwner(expectedOwner)))
    return fail(400, NOT_AN_OWNER);
  const { suggestions, everywhere } = await documentPreferences(env, open);
  const origin = suggestions.find(({ key }) => key === sent.key);
  const rule = { text, key: origin?.key ?? ruleKey(text) };
  let existing: SavedPreference["existing"];
  await changeStored(env, (stored) => {
    existing = undefined;
    if (stored.preferences.some((known) => known.id === id)) return stored;
    // Check on each write attempt, including undo, before assigning an owner or deriving a target.
    if (owned(stored, kind, document.id).owner !== expectedOwner) return fail(409, OWNER_CHANGED);
    const next = owner ? withOwner(stored, keyOf(kind, document.id), owner, "person") : stored;
    const here = owned(next, kind, document.id);
    const target = targetOf(here, scope) ?? fail(400, here.owner ? NO_PROJECT : NO_OWNER);
    const same = next.preferences.find(
      (known) => reaches(known, here) && isWiderOrSame(known.scope, scope) && sameRule(known, rule),
    );
    const always = everywhere.find((known) => sameRule({ text: known }, rule));
    if (always || same) {
      existing = always ? { text: always, scope: "everywhere" } : { text: same!.text, scope: same!.scope };
      return next;
    }
    if (next.preferences.filter((known) => known.target === target).length >= MAX_PREFERENCES_PER_TARGET)
      return fail(409, TOO_MANY);
    const from = origin ? { from: { times: origin.times, documents: origin.documents } } : {};
    const added: Preference = { id, ...rule, scope, target, at: new Date().toISOString(), ...from };
    return { ...next, preferences: [...next.preferences, added] };
  });
  return { ...(await documentPreferences(env, open)), ...(existing ? { existing } : {}) };
}

/** Takes off one that applies to this document, wherever it reaches. @throws a 404 when it is not there. */
export async function removePreference(
  env: Bindings,
  open: PreferredDocument,
  id: string,
): Promise<DocumentPreferences> {
  await changeStored(env, (stored) => {
    const here = owned(stored, open.kind, open.document.id);
    const left = stored.preferences.filter((known) => known.id !== id || !reaches(known, here));
    return left.length < stored.preferences.length ? { ...stored, preferences: left } : fail(404, MISSING_PREFERENCE);
  });
  return await documentPreferences(env, open);
}

/** Says no to a suggestion, or takes it back. It adds no rule. @throws a 404 when it is not suggested. */
export async function ignoreSuggestion(
  env: Bindings,
  open: PreferredDocument,
  { key, ignored }: Record<string, unknown>,
): Promise<DocumentPreferences> {
  if (typeof key !== "string" || typeof ignored !== "boolean") return fail(400, MISSING_SUGGESTION);
  const { suggestions } = ignored ? await documentPreferences(env, open) : { suggestions: [] };
  const suggestion = suggestions.find((known) => known.key === key);
  await changeStored(env, (stored) => {
    const here = owned(stored, open.kind, open.document.id);
    const isThis = (known: Ignored) => known.key === key && reaches(known, here);
    if (!ignored) return { ...stored, ignored: stored.ignored.filter((known) => !isThis(known)) };
    if (stored.ignored.some(isThis)) return stored;
    const { scope, target } = suggestion ?? fail(404, MISSING_SUGGESTION);
    return { ...stored, ignored: [...stored.ignored, { key, scope, target }] };
  });
  return await documentPreferences(env, open);
}
