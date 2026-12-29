/**
 * What is saved about preferences (`preferences/confirmed.json`): the ones the person confirmed, what they said no to
 * and who each document is for. Only names: what the work folder says about a person never gets here. What is
 * suggested is worked out in `preferences.ts`. This file imports nothing of a document, so its history can use it.
 */
import { preferencesFor, type OwnedDocument, type Preference, type Reach } from "../../comun/preferences.ts";
import type { DocumentKind, RevisionAuthor } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { changeJson, readJson } from "./stored-json.ts";

const KEY = "preferences/confirmed.json";

export interface Owner {
  name: string;
  by: RevisionAuthor;
  at: string;
}
export type Ignored = Reach & { key: string };
export interface StoredPreferences {
  /** By `kind/id`. */
  owners: Record<string, Owner>;
  preferences: Preference[];
  ignored: Ignored[];
}
const NONE: StoredPreferences = { owners: {}, preferences: [], ignored: [] };

export const keyOf = (kind: DocumentKind, id: string) => `${kind}/${id}`;
export const owned = (stored: StoredPreferences, kind: DocumentKind, id: string): OwnedDocument => ({
  kind,
  id,
  owner: stored.owners[keyOf(kind, id)]?.name ?? null,
});
export const readStored = (env: Bindings) => readJson(env, KEY, NONE);
/** Changes what is saved. Answering with the same value saves nothing. */
export const changeStored = (env: Bindings, change: (stored: StoredPreferences) => StoredPreferences) =>
  changeJson(env, KEY, NONE, change);

/** The words of what applies to a document, for who works on it from somewhere else. */
export async function rulesFor(env: Bindings, kind: DocumentKind, id: string): Promise<string[]> {
  const stored = await readStored(env);
  return preferencesFor(owned(stored, kind, id), stored.preferences).map(({ text }) => text);
}

/** Forgets what was only about a document that is gone. */
export async function deletePreferences(env: Bindings, kind: DocumentKind, id: string): Promise<void> {
  const target = keyOf(kind, id);
  await changeStored(env, (stored) => {
    const { [target]: owner, ...owners } = stored.owners;
    const [preferences, ignored] = [
      stored.preferences.filter((known) => known.target !== target),
      stored.ignored.filter((known) => known.target !== target),
    ];
    const same = preferences.length === stored.preferences.length && ignored.length === stored.ignored.length;
    return same && !owner ? stored : { owners, preferences, ignored };
  });
}
