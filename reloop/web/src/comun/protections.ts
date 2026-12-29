/**
 * What a person does not want to lose while the document is rewritten. There are two kinds that never mix:
 *
 * - **Words** stay exactly as they are. Reloop checks them by itself.
 * - A **meaning** is a condition («los tres ejemplos») that other words may still meet. Reloop cannot tell, so whoever
 *   proposes a change says how it is met and the person reads it before accepting.
 *
 * They belong to the document and not to its text: they are not in its history and going back does not bring them.
 */
import { readingOf, readWords, syntaxOf, textFields } from "./document-selection.ts";
import type { DocumentKind, RevisionContent } from "./revisions.ts";

export const PROTECTION_MODES = ["words", "meaning"] as const;
export type ProtectionMode = (typeof PROTECTION_MODES)[number];

export interface Protection {
  id: string;
  mode: ProtectionMode;
  /** The part of the document it is about: `hook`, `body`, `closing` or `title`. */
  part: string;
  /** The words that were selected. */
  quote: string;
  /** What has to go on being said. Only a meaning has it. */
  condition?: string;
  at: string;
}

/** What the page sends to protect what is selected. */
export interface ProtectionDraft {
  id: string;
  mode: ProtectionMode;
  /** The field the words are in, or its part to protect the same again. */
  field: string;
  quote: string;
  condition?: string;
}

/** A meaning next to what was said about it in the proposal that is on screen. */
export interface MeaningCheck {
  protection: Protection;
  /** How whoever proposed the change says it is still met. Absent when nobody looked at it. */
  kept?: string;
}

export const MAX_CONDITION_LENGTH = 200;
export const MAX_PROTECTIONS = 30;

/** The part a field belongs to: every opening is one part, so a phrase can move to another line. */
export const partOf = (field: string): string => field.split("-")[0]!;

const PART_NAMES: Readonly<Record<string, string>> = {
  hook: "Apertura",
  body: "Desarrollo",
  closing: "Cierre",
  title: "Título",
};
export const partName = (kind: DocumentKind, part: string): string =>
  kind === "ideas" && part === "body" ? "Texto" : (PART_NAMES[part] ?? "Texto");

/** What the protection keeps, as the person reads it. */
export const protectedText = ({ condition, quote }: Protection): string => condition ?? `«${quote}»`;

/** How many times its words are in their part of the document, without looking at marks nor spaces. */
export function timesThere(kind: DocumentKind, content: RevisionContent, { part, quote }: Protection): number {
  const words = readWords(quote);
  return textFields(kind, content)
    .filter(({ id }) => partOf(id) === part)
    .reduce((count, { id, text }) => count + readingOf(syntaxOf(kind, id), text).text.split(words).length - 1, 0);
}

/** The protected words a change would lose. What was already missing is not lost again. */
export const wordsLost = (
  kind: DocumentKind,
  protections: readonly Protection[],
  before: RevisionContent,
  after: RevisionContent,
): Protection[] =>
  protections.filter(
    (protection) =>
      protection.mode === "words" && timesThere(kind, after, protection) < timesThere(kind, before, protection),
  );

/** Every place of a reading with those words. */
function rangesOf(read: string, words: string): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  if (!words) return ranges;
  for (let from = read.indexOf(words); from >= 0; from = read.indexOf(words, from + words.length))
    ranges.push({ from, to: from + words.length });
  return ranges;
}

/**
 * How many protected words are said in the longest version: one opening with the body and the main closing. The rest of
 * the script can be cut as much as needed, and it still takes at least the time of these words.
 */
export function protectedWordCount(
  content: RevisionContent,
  protections: readonly Protection[],
  countWords: (text: string) => number,
): number {
  const words = protections.filter(({ mode }) => mode === "words");
  const inField = (id: string, text: string) => {
    const { text: read, at } = readingOf("script", text);
    const found = words
      .filter(({ part }) => part === partOf(id))
      .flatMap(({ quote }) => rangesOf(read, readWords(quote)));
    found.sort((first, second) => first.from - second.from);
    // words that two protections share are said once
    const said: { from: number; to: number }[] = [];
    for (const range of found) {
      const last = said.at(-1);
      if (last && range.from < last.to) last.to = Math.max(last.to, range.to);
      else said.push({ ...range });
    }
    return said.reduce(
      (count, { from, to }) => count + countWords(text.slice(at[from], at[to - 1]! + 1).replaceAll(/<[^>]*>/g, "")),
      0,
    );
  };
  const fields = textFields("scripts", content);
  const total = (kept: (id: string) => boolean) =>
    fields.filter(({ id }) => kept(id)).reduce((count, { id, text }) => count + inField(id, text), 0);
  const openings = fields.filter(({ id }) => partOf(id) === "hook").map(({ id }) => total((field) => field === id));
  return Math.max(0, ...openings) + total((id) => partOf(id) === "body" || id === "closing");
}
