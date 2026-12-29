/**
 * What a person confirmed that Faro has to keep in mind when it proposes a change, and how far each one reaches. A
 * preference is never a guess: a repeated correction (`corrections.ts`) is only suggested until the person saves it.
 *
 * Who a document is for is a name (`ana`, or `ana/taller` for one of her projects), the same one the kit uses. What is
 * written about that person stays in the work folder and never gets here.
 */
import type { DocumentKind } from "./revisions.ts";

/** From the narrowest to the widest. */
export const PREFERENCE_SCOPES = ["document", "project", "profile"] as const;
export type PreferenceScope = (typeof PREFERENCE_SCOPES)[number];

/** How far something reaches: the target is `scripts/<id>`, `ana/taller` or `ana`. */
export interface Reach {
  scope: PreferenceScope;
  target: string;
}

/** A document and who it is for. Null while nobody said it. */
export interface OwnedDocument {
  kind: DocumentKind;
  id: string;
  owner: string | null;
}

export interface Preference extends Reach {
  id: string;
  text: string;
  /** What tells it from another one, also when it is written with other marks. */
  key: string;
  at: string;
  /** The corrections it came from. Absent when the person wrote it. */
  from?: { times: number; documents: number };
}

/** One of the times the person corrected the same thing. */
export interface CorrectionExample {
  kind: DocumentKind;
  id: string;
  title: string;
  at: string;
  text: string;
}

/** A repeated correction that is not a preference yet. It changes nothing. */
export interface PreferenceSuggestion extends Reach {
  key: string;
  text: string;
  times: number;
  documents: number;
  /** The newest ones first. */
  examples: CorrectionExample[];
}

/** What applies to a document, and what could. */
export interface DocumentPreferences {
  owner: string | null;
  /** The names other documents already have. */
  owners: string[];
  /** From the narrowest to the widest. */
  preferences: Preference[];
  /** What the person asked to repeat in every request («Lo que Faro recuerda»). It is changed there. */
  everywhere: string[];
  suggestions: PreferenceSuggestion[];
}

/** What `POST /api/preferences/:kind/:id` takes. `owner` says who the document is for when nobody had. */
export interface PreferenceDraft {
  /** The profile and project shown when choosing the scope, before any new assignment. */
  expectedOwner: string | null;
  id: string;
  text: string;
  scope: PreferenceScope;
  /** The suggestion it comes from. */
  key?: string;
  owner?: string;
}

/** `existing` is the one that already said it, so nothing was added. */
export type SavedPreference = DocumentPreferences & {
  existing?: { text: string; scope: PreferenceScope | "everywhere" };
};

export const MAX_PREFERENCE_LENGTH = 200;
export const MAX_PREFERENCES_PER_TARGET = 40;
const MAX_OWNER_LENGTH = 80;
const OWNER = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)?$/;

export const isOwner = (name: unknown): name is string =>
  typeof name === "string" && name.length <= MAX_OWNER_LENGTH && OWNER.test(name);
export const profileOf = (owner: string): string => owner.split("/")[0]!;
/** The project of a name, or "" when it is the whole profile. */
export const projectOf = (owner: string): string => owner.split("/")[1] ?? "";

/** A name as the person writes it («Taller Sur»), as the kit names it (`taller-sur`). */
export const ownerName = (written: string): string =>
  written
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9_]+/g, "-")
    .replaceAll(/^[-_]+|-+$/g, "");

/** Where that scope points from a document, or null when nobody said who it is for. */
export function targetOf({ kind, id, owner }: OwnedDocument, scope: PreferenceScope): string | null {
  if (scope === "document") return `${kind}/${id}`;
  if (!owner) return null;
  if (scope === "profile") return profileOf(owner);
  return projectOf(owner) ? owner : null;
}

export const reaches = ({ scope, target }: Reach, document: OwnedDocument): boolean =>
  targetOf(document, scope) === target;

export const isWiderOrSame = (first: PreferenceScope, second: PreferenceScope): boolean =>
  PREFERENCE_SCOPES.indexOf(first) >= PREFERENCE_SCOPES.indexOf(second);

/** Words that do not change what is asked, without accents. «No», «sin», «más» and «menos» do. */
const FILLER = new Set(
  (
    "a al aca ahi con de del el en es esa esas ese eso esos esta estas este esto estos la las le les lo los me o que " +
    "se su sus te un una unas uno unos y por para favor faro fragmento frase texto parte hace hacela hacelo haceme " +
    "podes podrias puede queda quede queria quiero quisiera sea ser si bien dale gracias hola listo ok perfecto " +
    "nueva nuevo opcion otra otro proba vez version"
  ).split(" "),
);

/** The words that say what is asked, in order and once each. Accents, capitals and signs do not count. */
export function meaningfulWords(text: string): string[] {
  const words =
    text
      .normalize("NFD")
      .replaceAll(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)].filter((word) => !FILLER.has(word));
}

/** What a rule asks for, as a key. */
export const ruleKey = (text: string): string =>
  `rule:${meaningfulWords(text).join(" ") || text.trim().toLowerCase().replaceAll(/\s+/g, " ")}`;

/** Whether two rules are the same one. */
export const sameRule = (
  first: { text: string; key?: string | undefined },
  second: { text: string; key?: string | undefined },
): boolean => (!!first.key && first.key === second.key) || ruleKey(first.text) === ruleKey(second.text);

/** What applies to a document, from the narrowest to the widest. The same rule twice is only the widest one. */
export function preferencesFor(document: OwnedDocument, all: readonly Preference[]): Preference[] {
  const near = all.filter((preference) => reaches(preference, document));
  return PREFERENCE_SCOPES.flatMap((scope) => near.filter((preference) => preference.scope === scope)).filter(
    (preference, index, ordered) => !ordered.slice(index + 1).some((wider) => sameRule(preference, wider)),
  );
}
