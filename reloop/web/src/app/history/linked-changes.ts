/**
 * The changes of a proposal that were written together. Bringing only one of them says something twice, loses it, leaves
 * two values for the same thing or the script asking for a word nobody hears, so the person is told before it is saved. It only warns: which part
 * goes in is still their decision.
 */
import type { DocumentDiff, PassageChange, WordRun } from "../../comun/document-diff.ts";
import { excerpt, fieldName, passageKey } from "./history-model.ts";

/** A change with what it takes from the text and what it puts in it. */
interface ReviewedChange {
  key: string;
  name: string;
  taken: readonly string[];
  put: readonly string[];
  /** The stretch without an unchanged phrase in between. */
  stretch: string;
  kind: PassageChange["kind"];
}

/** Two changes that go together, by their keys, with how each one is called. */
export interface LinkedChanges {
  keys: readonly [string, string];
  names: readonly [string, string];
}

/** Shorter words are in any phrase: they do not say that something moved. */
const MEANINGFUL_LENGTH = 4;
/** How many words have to go from one change to the other, and how much of what was taken they are. */
const MOVED_WORDS = 2;
const MOVED_SHARE = 0.5;

const wordsOf = (text: string) =>
  (
    text
      .normalize("NFD")
      .replaceAll(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => word.length >= MEANINGFUL_LENGTH || /\d/.test(word));
const textOf = ({ words }: PassageChange, kept: "added" | "removed") =>
  words
    .filter(({ kind }) => kind === kept)
    .map(({ text }) => text)
    .join(" ");

/** The name of a phrase: what it would say, or what it said when it goes away. */
export const nameOf = ({ kind, words }: PassageChange) =>
  `«${excerpt(
    words
      .filter((run) => kind === "removed" || run.kind !== "removed")
      .map(({ text }) => text)
      .join(""),
  )}»`;

function reviewed({ lists }: DocumentDiff): ReviewedChange[] {
  return lists.flatMap(({ list, passages }) => {
    let stretch = 0;
    return passages.flatMap((change): ReviewedChange[] => {
      if (change.kind === "same") {
        stretch++;
        return [];
      }
      // a phrase that only changed its place takes nothing with it
      const whole = change.words.map(({ text }) => text).join("");
      return [
        {
          key: passageKey(list, change),
          name: nameOf(change),
          taken: wordsOf(
            change.kind === "removed" ? whole : change.kind === "changed" ? textOf(change, "removed") : "",
          ),
          put: wordsOf(change.kind === "added" ? whole : change.kind === "changed" ? textOf(change, "added") : ""),
          stretch: `${list}:${stretch}`,
          kind: change.kind,
        },
      ];
    });
  });
}

/** Whether what one change takes away is what the other one puts. */
function movesTo(from: ReviewedChange, to: ReviewedChange): boolean {
  const moved = from.taken.filter((word) => to.put.includes(word)).length;
  return moved >= MOVED_WORDS && moved >= from.taken.length * MOVED_SHARE;
}

/** One takes the place of the other: a phrase that leaves right where a new one comes in. */
const replaces = (first: ReviewedChange, second: ReviewedChange) =>
  first.stretch === second.stretch && first.kind === "removed" && second.kind === "added";

const keywordOf = (request: unknown) =>
  request && typeof request === "object" && "palabra" in request ? String(request.palabra ?? "").trim() : "";

/** Whether a text has that word, whole. */
const says = (text: string, word: string | undefined) =>
  !!word && (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ").split(" ").includes(word);

/** The word people comment and the phrases that say it: the script asks for what it does not say with only one of them. */
function keywordLinks({ fields, lists }: DocumentDiff): LinkedChanges[] {
  const request = fields.find(({ field }) => field === "pedido");
  const [before, after] = [keywordOf(request?.from), keywordOf(request?.to)].map((word) => word.toLowerCase());
  if (!request || before === after) return [];
  return lists.flatMap(({ list, passages }) =>
    passages
      .filter(
        (change) =>
          change.kind !== "same" &&
          change.kind !== "moved" &&
          (says(textOf(change, "added"), after) || says(textOf(change, "removed"), before)),
      )
      .map((change): LinkedChanges => ({
        keys: ["field:pedido", passageKey(list, change)],
        names: [`«${fieldName("pedido")}»`, nameOf(change)],
      })),
  );
}

/** These change with the word next to them: on their own they do not say that two phrases tell the same thing. */
const CONNECTORS = new Set(
  "a al ante con de del desde el ella en entre es esa ese esta este esto hasta la las le les lo los me mi mis ni no o para pero por que se si sin son su sus te tu tus un una unas unos y ya".split(
    " ",
  ),
);

/** The words of a text without accents or capitals. A figure keeps its signs: «45.000» is one. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+(?:[.,:/]\p{N}+)*/gu) ?? [];

/** What took the place of something else inside a phrase, as «before → after». */
function valuesChanged(words: readonly WordRun[]): string[] {
  return words.flatMap((run, index) => {
    const next = words[index + 1];
    if (run.kind !== "removed" || next?.kind !== "added") return [];
    const [before, after] = [plain(run.text), plain(next.text)];
    const meaningful = [...before, ...after].some((word) => !CONNECTORS.has(word));
    return meaningful ? [`${before.join(" ")} → ${after.join(" ")}`] : [];
  });
}

/** The changes that put the same value in place of the same one: with only one of them the text says both. */
function valueLinks({ fields, lists }: DocumentDiff): LinkedChanges[] {
  const changes = [
    ...fields.map(({ field, words }) => ({ key: `field:${field}`, name: `«${fieldName(field)}»`, words: words ?? [] })),
    ...lists.flatMap(({ list, passages }) =>
      passages
        .filter(({ kind }) => kind === "changed")
        .map((change) => ({ key: passageKey(list, change), name: nameOf(change), words: change.words })),
    ),
  ].map(({ words, ...change }) => ({ ...change, values: valuesChanged(words) }));
  return changes.flatMap((first, index) =>
    changes
      .slice(index + 1)
      .filter(({ values }) => values.some((value) => first.values.includes(value)))
      .map((second): LinkedChanges => ({ keys: [first.key, second.key], names: [first.name, second.name] })),
  );
}

/** Every pair of changes of a proposal that goes together, in the order they are read. */
export function linkedChanges(diff: DocumentDiff): LinkedChanges[] {
  const changes = reviewed(diff);
  const pairs = changes.flatMap((first, index) =>
    changes
      .slice(index + 1)
      .filter(
        (second) =>
          replaces(first, second) || replaces(second, first) || movesTo(first, second) || movesTo(second, first),
      )
      .map((second): LinkedChanges => ({ keys: [first.key, second.key], names: [first.name, second.name] })),
  );
  const links = [...pairs, ...valueLinks(diff), ...keywordLinks(diff)];
  // two changes can go together for more than one reason, and they are told once
  return [...new Map(links.map((link) => [link.keys.join(" "), link])).values()];
}

/** The pairs of which only one goes in. */
export const splitChanges = (links: readonly LinkedChanges[], chosen: (key: string) => boolean): LinkedChanges[] =>
  links.filter(({ keys: [first, second] }) => chosen(first) !== chosen(second));
