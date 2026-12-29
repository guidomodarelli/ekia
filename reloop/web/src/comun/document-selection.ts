/**
 * The words of a document a person selected, and where they are. A place is kept with the words around it, so an edit
 * made meanwhile never makes another phrase take its place: when it cannot be told for sure, the person selects again.
 *
 * The page selects what it shows and the document keeps marks (`<em>`, Markdown), so both are compared without marks nor
 * spaces.
 */
import { closingReviewId } from "./script-review.ts";
import type { DocumentKind, RevisionContent } from "./revisions.ts";
import { contentAsDirection } from "./scenes.ts";

export interface SelectedPlace {
  /** The field, as {@link textFields} names it. */
  field: string;
  /** The words next to it, without spaces. Shorter than {@link AROUND} only at an edge of the field. */
  before: string;
  after: string;
  /** The text it was selected on ({@link versionStamp}). */
  version: string;
  /** No other phrase had the same words between the same ones. Two of them cannot be told apart once the text changes. */
  alone: boolean;
}

/** A place in the document of now: a slice of the stored text of a field. */
export interface FoundPlace {
  field: TextField;
  from: number;
  to: number;
}

export interface TextField {
  id: string;
  name: string;
  text: string;
}

/** How a text is stored: as it is shown, in Markdown or with the marks of a script. */
type TextSyntax = "plain" | "markdown" | "script";
/** The page shows the title of an idea as it is written: `1. Una idea` is not a list there. */
export const syntaxOf = (kind: DocumentKind, field: string): TextSyntax =>
  kind === "scripts" ? "script" : kind === "scenes" || field === "title" ? "plain" : "markdown";

/** How many characters next to a selection tell it apart. */
export const AROUND = 40;

const texts = (value: unknown, words: string): string[] =>
  Array.isArray(value) ? value.map((item) => String((item as Record<string, unknown>)[words] ?? "")) : [];

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

/** How the page calls a text, by its id. */
export function textName(kind: DocumentKind, id: string): string {
  if (kind === "ideas") return id === "title" ? "Título" : "Texto";
  const [group, number = "1"] = id.split("-");
  if (group === "body") return `Línea ${number}`;
  const name = group === "hook" ? "Gancho" : "Cierre";
  return number === "1" ? name : `${name} ${number}`;
}

/** The id of a datum of a case among the texts of its document. */
export const valueFieldId = (caseName: string, datum: string) => `value-${caseName}.${datum}`;

/** Each text of the document that can be edited by itself, in the order it is read. */
export function textFields(kind: DocumentKind, content: RevisionContent): TextField[] {
  const field = (id: string, words: string): TextField => ({ id, name: textName(kind, id), text: words });
  if (kind === "ideas") return [field("title", textOf(content.title)), field("body", textOf(content.body))];
  // the data of a case is what a change of picture cannot touch, so it is what can be protected
  if (kind === "scenes")
    return Object.entries(contentAsDirection(content).cases).flatMap(([name, { values }]) =>
      Object.entries(values).map(([datum, value]) => ({ id: valueFieldId(name, datum), name: datum, text: value })),
    );
  const closings = [textOf(content.cierre), ...(Array.isArray(content.cierres_extra) ? content.cierres_extra : [])];
  return [
    ...[...texts(content.ganchos, "dice").slice(0, 1), ...texts(content.variantes, "dice")].map((hook, index) =>
      field(`hook-${index + 1}`, hook),
    ),
    ...texts(content.partes, "texto").map((line, index) => field(`body-${index + 1}`, line)),
    ...closings.map((closing, index) => field(closingReviewId(index + 1), textOf(closing))),
  ];
}

/** The document with another text in one of its fields. */
export function withFieldText(
  kind: DocumentKind,
  content: RevisionContent,
  field: string,
  text: string,
): RevisionContent {
  if (kind === "ideas") return { ...content, [field]: text };
  const [group, position] = field.split("-");
  const index = Number(position ?? 1) - 1;
  const changed = (list: unknown, at: number, words: string) =>
    (list as Record<string, unknown>[]).map((item, place) => (place === at ? { ...item, [words]: text } : item));
  if (group === "body") return { ...content, partes: changed(content.partes, index, "texto") };
  if (group === "hook")
    return index
      ? { ...content, variantes: changed(content.variantes, index - 1, "dice") }
      : { ...content, ganchos: changed(content.ganchos, 0, "dice") };
  if (!index) return { ...content, cierre: text };
  return {
    ...content,
    cierres_extra: (content.cierres_extra as string[]).map((closing, place) => (place === index - 1 ? text : closing)),
  };
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};
/** What a script stores and the page does not show as it is. */
const SCRIPT_MARKS = /<[^>]*>|&(?:amp|lt|gt|quot|#39);/g;
/** A sign written with its name, which is read as one character. */
const ENTITY = /^&(?:amp|lt|gt|quot|#39);/;
/** The start of a Markdown line, the target of a link and the row under the head of a table. */
const MARKDOWN_MARKS =
  /^[ \t]*[|:\- \t]*-{3,}[|:\- \t]*$|^[ \t]*(?:>[ \t]*)*(?:#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)?|\]\([^)\s]*\)|&(?:amp|lt|gt|quot|#39);/gm;
const MARKS: Readonly<Record<TextSyntax, RegExp | null>> = {
  plain: null,
  markdown: MARKDOWN_MARKS,
  script: SCRIPT_MARKS,
};
/** What a selection of the page and the stored text may not both have. */
const SILENT = /[\s*_`~|\\[\]]/;
/** The ones that keep two words apart. */
const APART = /[\s|]/;

interface Reading {
  text: string;
  /** Where each character of `text` is in the stored one. */
  at: number[];
  /** The places of `text` that start apart from what is before them. */
  apart: ReadonlySet<number>;
}

/** The characters that are read, with the place each one has in the stored text. */
export function readingOf(syntax: TextSyntax, stored: string): Reading {
  const text: string[] = [];
  const at: number[] = [];
  const apart = new Set<number>();
  const add = (characters: string, start: number, whole = false) => {
    for (let index = 0; index < characters.length; index++) {
      const character = characters[index]!;
      if (APART.test(character)) apart.add(text.length);
      if (SILENT.test(character)) continue;
      text.push(character);
      at.push(whole ? start : start + index);
    }
  };
  let end = 0;
  const marks = MARKS[syntax];
  for (const mark of marks ? stored.matchAll(marks) : []) {
    add(stored.slice(end, mark.index), end);
    const entity = ENTITIES[mark[0]];
    if (entity) add(entity, mark.index, true);
    end = mark.index + mark[0].length;
  }
  add(stored.slice(end), end);
  return { text: text.join(""), at, apart };
}

const LETTER = /[\p{L}\p{N}]/u;
/** «15.000» and «15,5» are one figure. */
const FIGURE = /^\d[.,]\d$/;

/** Whether what is before that place of a reading and what is after it are the same word or the same figure. */
function isInsideWord({ text, apart }: Reading, place: number): boolean {
  if (place <= 0 || place >= text.length || apart.has(place)) return false;
  if (LETTER.test(text[place - 1]!) && LETTER.test(text[place]!)) return true;
  return (
    (!apart.has(place + 1) && FIGURE.test(text.slice(place - 1, place + 2))) ||
    (place > 1 && !apart.has(place - 1) && FIGURE.test(text.slice(place - 2, place + 1)))
  );
}

/**
 * Every place of a reading that says exactly those words, without looking at marks nor how many spaces there are. «15»
 * is not in «150», «no» is not in «nos» and «no va» is not in «nova».
 */
export function wordRanges(reading: Reading, shown: string): { from: number; to: number }[] {
  const words = readingOf("plain", shown);
  const { length } = words.text;
  const ranges: { from: number; to: number }[] = [];
  if (!length) return ranges;
  let from = reading.text.indexOf(words.text);
  while (from >= 0) {
    const start = from;
    const whole =
      !isInsideWord(reading, start) &&
      !isInsideWord(reading, start + length) &&
      Array.from({ length }, (_, index) => index).every(
        (index) => !index || isInsideWord(reading, start + index) === isInsideWord(words, index),
      );
    if (whole) ranges.push({ from: start, to: start + length });
    from = reading.text.indexOf(words.text, start + (whole ? length : 1));
  }
  return ranges;
}

/** Words as the page shows them, to look for them in a {@link Reading}. */
export const readWords = (shown: string) => [...shown].filter((character) => !SILENT.test(character)).join("");

/** Position of the quoted words in normalized text, or -1 when the whole field must be used. */
export function uniqueQuoteStart(text: string, words: string): number {
  const from = words ? text.indexOf(words) : -1;
  return from >= 0 && text.indexOf(words, from + 1) < 0 ? from : -1;
}

/** The words around a slice of a reading. */
export const aroundOf = (text: string, from: number, length: number) => ({
  before: text.slice(Math.max(0, from - AROUND), from),
  after: text.slice(from + length, from + length + AROUND),
});

/** Every place of a text that has those words between the same ones. */
export function placesIn(text: string, words: string, { before, after }: Pick<SelectedPlace, "before" | "after">) {
  const found: number[] = [];
  for (let from = text.indexOf(words); from >= 0; from = text.indexOf(words, from + 1)) {
    const around = aroundOf(text, from, words.length);
    if (around.before === before && around.after === after) found.push(from);
  }
  return found;
}

/** Every place of the document of now that could be the selected words. */
function placesOf(
  kind: DocumentKind,
  content: RevisionContent,
  quote: string,
  place: Pick<SelectedPlace, "before" | "after">,
): FoundPlace[] {
  const words = readWords(quote);
  if (!words) return [];
  return textFields(kind, content).flatMap((field) => {
    const syntax = syntaxOf(kind, field.id);
    const reading = readingOf(syntax, field.text);
    return placesIn(reading.text, words, place).map((from): FoundPlace => {
      const last = reading.at[from + words.length - 1]!;
      const entity = syntax === "plain" ? null : ENTITY.exec(field.text.slice(last));
      return { field, from: reading.at[from]!, to: last + (entity?.[0].length ?? 1) };
    });
  });
}

/** Every place of a document with those words, whatever is around, with what is. */
export function wordPlaces(
  kind: DocumentKind,
  content: RevisionContent,
  quote: string,
): (FoundPlace & { before: string; after: string })[] {
  const words = readWords(quote);
  if (!words) return [];
  return textFields(kind, content).flatMap((field) => {
    const { text } = readingOf(syntaxOf(kind, field.id), field.text);
    const arounds: { before: string; after: string }[] = [];
    for (let from = text.indexOf(words); from >= 0; from = text.indexOf(words, from + 1))
      arounds.push(aroundOf(text, from, words.length));
    return arounds.flatMap((around) =>
      placesOf(kind, content, quote, around)
        .filter((place) => place.field.id === field.id)
        .map((place) => ({ ...place, ...around })),
    );
  });
}

/**
 * Where the selected words are now, and whether they are the only ones.
 *
 * @param quote the words, as they were selected.
 * @param stamp the document of now ({@link versionStamp}).
 * @returns the place, or null when they are not there any more or another phrase could be taken for them: of two equal
 *   ones, the one that is left may not be the selected one.
 */
export function findPlace(
  kind: DocumentKind,
  content: RevisionContent,
  quote: string,
  place: SelectedPlace,
  stamp: string,
): (FoundPlace & { alone: boolean }) | null {
  const found = placesOf(kind, content, quote, place);
  const alone = found.length === 1;
  const same = place.version === stamp;
  if (!same && !place.alone) return null;
  // the same phrase twice: only the text it was selected on says which one it was
  const own = alone || !same ? found : found.filter(({ field }) => field.id === place.field);
  return own.length === 1 ? { ...own[0]!, alone } : null;
}

/** Tells one text of the document from another: it changes with every save. */
export const versionStamp = (kind: DocumentKind, document: { editado?: number; draft?: { id: string } }) =>
  kind === "scripts" ? String(document.editado ?? "") : (document.draft?.id ?? "");

const MARKDOWN_PAIRS = /\[[ xX]\]|\[|\]\([^)\s]*\)|\*\*|__|~~|(?<=\S)[*_`~]|[*_`~](?=\S)/g;

const PAIRS: Readonly<Record<TextSyntax, RegExp | null>> = {
  plain: null,
  markdown: MARKDOWN_PAIRS,
  script: /<\/?em>/g,
};

/** The marks of a slice that open or close outside it. They go after the new words, so the rest keeps its own. */
function marksLeft(syntax: TextSyntax, slice: string): { closing: string[]; opening: string[] } {
  const closing: string[] = [];
  const opening: string[] = [];
  const pairs = PAIRS[syntax];
  for (const [mark] of pairs ? slice.matchAll(pairs) : []) {
    if (/^\[.\]$/.test(mark)) continue;
    const opens = mark === "<em>" || mark === "[";
    const closes = mark === "</em>" || mark.startsWith("](");
    // the marks of Markdown that open and close with the same one are paired by themselves
    const other = closes ? (mark === "</em>" ? "<em>" : "[") : mark;
    const paired = opens ? -1 : opening.lastIndexOf(other);
    if (paired >= 0) opening.splice(paired, 1);
    else (closes ? closing : opening).push(mark);
  }
  return { closing, opening };
}

/** What closes a mark, when the text starts with it. */
function closedAt(mark: string, text: string): string | undefined {
  if (mark === "[") return /^\]\([^)\s]*\)/.exec(text)?.[0];
  const close = mark === "<em>" ? "</em>" : mark;
  return text.startsWith(close) ? close : undefined;
}

/** The stored text of the field with other words in that place, and nothing else changed. */
export function replacedText(kind: DocumentKind, { field, from, to }: FoundPlace, words: string): string {
  const written =
    kind === "scripts" ? words.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") : words;
  const { closing, opening } = marksLeft(syntaxOf(kind, field.id), field.text.slice(from, to));
  let rest = field.text.slice(to);
  // marks that opened inside and close right after have no words left: both go
  for (let mark = opening.at(-1); mark; mark = opening.at(-1)) {
    const close = closedAt(mark, rest);
    if (!close) break;
    opening.pop();
    rest = rest.slice(close.length);
  }
  return field.text.slice(0, from) + written + closing.join("") + opening.join("") + rest;
}
