/**
 * Finds what a person corrects again and again in what they wrote and asked for. It counts, with no model: the same
 * words changed for the same ones, or the same request. It only suggests (`preferences.ts`).
 */
import { compareContents, type WordRun } from "./document-diff.ts";
import {
  meaningfulWords,
  reaches,
  ruleKey,
  sameRule,
  targetOf,
  type CorrectionExample,
  type OwnedDocument,
  type PreferenceScope,
  type PreferenceSuggestion,
  type Reach,
} from "./preferences.ts";
import type { RevisionContent } from "./revisions.ts";

/** Once or twice may be only about that text. */
export const REPEATED_FROM = 3;
export const MAX_EXAMPLES = 5;
const MAX_CHANGED_WORDS = 4;
const MAX_ASKED_LENGTH = 200;
const MAX_EXAMPLE_LENGTH = 140;

/** What a person did in one document. */
export interface CorrectedDocument extends OwnedDocument {
  title: string;
  /** What they wrote by hand, oldest first: the text it started from and how they left it. */
  edits: { before: RevisionContent; after: RevisionContent; at: string }[];
  /** What they asked for in the conversation and in the comments. */
  asked: { text: string; at: string }[];
}

/**
 * What the ready-made requests over a selection say about how the person likes the texts. Null for the ones that ask
 * for options or an opinion, which correct nothing.
 */
export const RULE_OF_REQUEST: Readonly<Record<string, string | null>> = {
  "Mejorá este fragmento.": null,
  "Acortá este fragmento sin perder la idea.": "Escribí frases más cortas.",
  "Dame tres alternativas para este fragmento, para elegir una.": null,
  "Hacé más atrapante este fragmento.": "Escribí frases más atrapantes.",
  "Decí este fragmento de forma más simple.": "Escribí de forma más simple.",
  "Hacé que este fragmento suene más natural al decirlo.": "Escribí frases que suenen naturales al decirlas.",
  "Hacé más provocador este fragmento.": "Escribí de forma más provocadora.",
  "Hacé más concreto este fragmento, sin inventar datos.": "Escribí más concreto, sin inventar datos.",
  "Criticá este fragmento: qué funciona, qué no y por qué. Todavía no lo cambies.": null,
};
const READY_MADE = Object.keys(RULE_OF_REQUEST);
/** Alone they do not say what to do. */
const EMPTY_ASKS = new Set(["no", "sin", "mas", "menos"]);
const QUESTION = /[?¿]|^\s*(?:qué|cómo|cuál|cuáles|cuándo|cuánto|dónde|quién|por qué)\s/iu;

interface Found {
  key: string;
  text: string;
  /** The key that undoes it. */
  undone?: string;
  example: CorrectionExample;
}

const plain = (value: unknown): unknown => {
  if (typeof value === "string") return value.replaceAll(/<[^>]*>/g, "");
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([field, inside]) => [field, plain(inside)]));
  return value;
};

const cut = (text: string): string => {
  const line = text.replaceAll(/\s+/g, " ").trim();
  return line.length > MAX_EXAMPLE_LENGTH ? `${line.slice(0, MAX_EXAMPLE_LENGTH - 1).trimEnd()}…` : line;
};

/** The words of a run without the signs around them. */
const wordsOf = (text: string): string[] => text.toLocaleLowerCase("es").match(/[\p{L}\p{N}]+/gu) ?? [];

/** The words that left and the ones that came in their place. The spaces between two changes do not split them. */
function exchanges(runs: readonly WordRun[]): { from: string; to: string }[] {
  const found: { from: string; to: string }[] = [];
  let [from, to, space] = ["", "", ""];
  const flush = () => {
    if (from || to) found.push({ from: wordsOf(from).join(" "), to: wordsOf(to).join(" ") });
    [from, to, space] = ["", "", ""];
  };
  for (const { kind, text } of runs) {
    if (kind === "same" && text.trim()) flush();
    else if (kind === "same") space = from || to ? text : "";
    else {
      if (space) [from, to, space] = [from + space, to + space, ""];
      if (kind === "removed") from += text;
      else to += text;
    }
  }
  flush();
  return found.filter((exchange) => exchange.from !== exchange.to);
}

const exchangeKey = (from: string, to: string) => `words:${from}>${to}`;

/** Whether the change says something about how the person writes, and not about the topic or the grammar. */
function isTelling({ from, to }: { from: string; to: string }): boolean {
  const sizes = [from, to].map((words) => words.split(" ").length);
  return !!meaningfulWords(from).length && Math.max(...sizes) <= MAX_CHANGED_WORDS && !/\p{N}/u.test(from + to);
}

function editsOf({ kind, id, title, edits }: CorrectedDocument): Found[] {
  let found: Found[] = [];
  for (const { before, after, at } of edits) {
    const diff = compareContents(kind, plain(before) as RevisionContent, plain(after) as RevisionContent);
    const passages = [
      ...diff.fields.filter(({ field }) => field === "title" || field === "titulo").map(({ words }) => words ?? []),
      ...diff.lists.flatMap(({ passages: all }) =>
        all.filter((passage) => passage.kind === "changed" || passage.kind === "moved").map(({ words }) => words),
      ),
    ];
    // the same change all over a text is one decision
    const inEdit = new Map<string, Found>();
    for (const words of passages) {
      const sentence = (kept: "added" | "removed") =>
        cut(words.flatMap((run) => (run.kind === "same" || run.kind === kept ? [run.text] : [])).join(""));
      for (const exchange of exchanges(words)) {
        const { from, to } = exchange;
        const undone = exchangeKey(to, from);
        found = found.filter(({ key }) => key !== undone);
        inEdit.delete(undone);
        if (!isTelling(exchange)) continue;
        const text = to ? `Usá «${to}» en lugar de «${from}».` : `No uses «${from}».`;
        const example = { kind, id, title, at, text: sentence(to ? "added" : "removed") };
        inEdit.set(exchangeKey(from, to), { key: exchangeKey(from, to), text, undone, example });
      }
    }
    found.push(...inEdit.values());
  }
  return found;
}

function asksOf({ kind, id, title, asked }: CorrectedDocument): Found[] {
  return asked.flatMap(({ text: said, at }) => {
    const text = said.replaceAll(/\s+/g, " ").trim();
    const ready = READY_MADE.find((request) => text.startsWith(request));
    const rule = ready ? RULE_OF_REQUEST[ready] : text;
    if (!rule || (!ready && (rule.length > MAX_ASKED_LENGTH || QUESTION.test(rule)))) return [];
    if (meaningfulWords(rule).every((word) => EMPTY_ASKS.has(word))) return [];
    return [{ key: ruleKey(rule), text: rule, example: { kind, id, title, at, text: cut(text) } }];
  });
}

/**
 * What to suggest in a document. Each one has the narrowest reach that explains it: what was only corrected in another
 * project is not suggested here.
 *
 * @param documents the ones of the same profile, or only the open one when nobody said who it is for.
 * @param known the rules that already apply here.
 * @param ignored what the person said no to.
 */
export function suggestionsFor(
  open: OwnedDocument,
  documents: readonly CorrectedDocument[],
  known: readonly { text: string; key?: string }[],
  ignored: readonly (Reach & { key: string })[],
): PreferenceSuggestion[] {
  const all = documents.flatMap((document) =>
    [...editsOf(document), ...asksOf(document)].map((found) => ({ ...found, document })),
  );
  const groups = new Map<string, typeof all>();
  for (const one of all) groups.set(one.key, [...(groups.get(one.key) ?? []), one]);
  const away = ignored.filter((reach) => reaches(reach, open));
  const isKnown = (rule: { text: string; key: string }) =>
    known.some((one) => sameRule(one, rule)) || away.some(({ key }) => key === rule.key);

  return [...groups].flatMap(([key, group]): PreferenceSuggestion[] => {
    const within = (scope: PreferenceScope) => {
      const target = targetOf(open, scope);
      return target ? group.filter(({ document }) => targetOf(document, scope) === target) : [];
    };
    const [here, project, profile] = [within("document"), within("project"), within("profile")];
    const suggest = (scope: PreferenceScope, seen: typeof group): PreferenceSuggestion[] => {
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
      const newest = [...seen].sort((first, second) => second.example.at.localeCompare(first.example.at));
      const rule = { key, text: newest[0]!.text };
      if (isKnown(rule)) return [];
      return [
        {
          ...rule,
          scope,
          target: targetOf(open, scope)!,
          times: seen.length,
          documents: new Set(seen.map(({ document }) => targetOf(document, "document"))).size,
          examples: newest.slice(0, MAX_EXAMPLES).map(({ example }) => example),
        },
      ];
    };
    const many = (seen: typeof group) => seen.length >= REPEATED_FROM;
    if (many(here) && here.length === Math.max(project.length, profile.length, here.length))
      return suggest("document", here);
    if (many(project) && project.length === profile.length) return suggest("project", project);
    // all of it in another project is about that project
    const owners = new Set(profile.map(({ document }) => document.owner));
    if (many(profile) && (owners.size > 1 || owners.has(open.owner))) return suggest("profile", profile);
    return [];
  });
}
