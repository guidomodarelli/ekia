/**
 * What changed between two versions of an idea or a script, whatever came in between: it compares the two texts, as
 * `git diff` does, and not the steps. The fields are matched by name and the passages of each list by their words, so a
 * phrase that only changed its place is told from one that was written again.
 */
import {
  CHOSEN_FIRST,
  piecesOf,
  PROSE,
  type DocumentPieces,
  type Pick,
  type Piece,
  type PieceList,
  type PiecePlace,
} from "./document-pieces.ts";
import type { DocumentKind, RevisionContent } from "./revisions.ts";

export type WordKind = "same" | "added" | "removed";
/** A run of words that share what happened to them. */
export interface WordRun {
  kind: WordKind;
  text: string;
}

export type PassageKind = "same" | "added" | "removed" | "changed" | "moved";
/** One passage of a list. Its positions are the ones it has in each version. */
export interface PassageChange {
  kind: PassageKind;
  from: number | null;
  to: number | null;
  /** Its words, with what changed inside. */
  words: WordRun[];
  /** What else changed with it: `tomas`, `placa`, `como_decirlo`… or {@link SEPARATION}. */
  extras: string[];
}

/** Among the extras of a sentence: the space or the line breaks after it changed. */
export const SEPARATION = "separation";

export interface FieldChange {
  field: string;
  from: unknown;
  to: unknown;
  /** Only when both are texts. */
  words: WordRun[] | null;
}

export interface DocumentDiff {
  equal: boolean;
  fields: FieldChange[];
  lists: { list: PieceList; changed: boolean; passages: PassageChange[] }[];
}

/** Below this share of words in common, two phrases are different phrases. */
const REWRITTEN_FROM = 0.5;
const segmenter = new Intl.Segmenter("es", { granularity: "word" });

/** The same accent can be written in two ways, and both read the same. */
const readable = (text: string) => text.normalize("NFC");
const trimmed = (text: string) => readable(text).trim();
/** Words, spaces and signs. An emoji of several characters is one. */
const tokensOf = (text: string) => [...segmenter.segment(text)].map(({ segment }) => segment);

/** The pairs of the longest common run of two sequences. */
function commonPairs<Value>(first: readonly Value[], second: readonly Value[]): [number, number][] {
  const pairs: [number, number][] = [];
  let start = 0;
  while (start < first.length && start < second.length && first[start] === second[start]) {
    pairs.push([start, start]);
    start++;
  }
  let firstEnd = first.length;
  let secondEnd = second.length;
  const ending: [number, number][] = [];
  while (firstEnd > start && secondEnd > start && first[firstEnd - 1] === second[secondEnd - 1])
    ending.unshift([--firstEnd, --secondEnd]);
  const width = secondEnd - start + 1;
  const lengths = new Uint16Array((firstEnd - start + 1) * width);
  const at = (row: number, column: number) => (row - start) * width + (column - start);
  for (let row = firstEnd - 1; row >= start; row--)
    for (let column = secondEnd - 1; column >= start; column--)
      lengths[at(row, column)] =
        first[row] === second[column]
          ? lengths[at(row + 1, column + 1)]! + 1
          : Math.max(lengths[at(row + 1, column)]!, lengths[at(row, column + 1)]!);
  let [row, column] = [start, start];
  while (row < firstEnd && column < secondEnd) {
    if (first[row] === second[column]) pairs.push([row++, column++]);
    else if (lengths[at(row + 1, column)]! >= lengths[at(row, column + 1)]!) row++;
    else column++;
  }
  return [...pairs, ...ending];
}

/** The words of both texts in reading order: what left goes before what came in its place. */
export function wordChanges(before: string, after: string): WordRun[] {
  const first = tokensOf(readable(before));
  const second = tokensOf(readable(after));
  const runs: WordRun[] = [];
  const push = (kind: WordKind, words: string[]) => {
    const text = words.join("");
    if (!text) return;
    const last = runs.at(-1);
    if (last?.kind === kind) last.text += text;
    else runs.push({ kind, text });
  };
  let [row, column] = [0, 0];
  for (const [nextRow, nextColumn] of [...commonPairs(first, second), [first.length, second.length] as const]) {
    push("removed", first.slice(row, nextRow));
    push("added", second.slice(column, nextColumn));
    if (nextRow < first.length) push("same", [first[nextRow]!]);
    [row, column] = [nextRow + 1, nextColumn + 1];
  }
  return runs;
}

const bag = (text: string): string[] =>
  readable(text)
    .toLocaleLowerCase("es")
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** How many words two phrases share, from 0 to 1. Signs and capitals do not count. */
function likeness(before: string, after: string): number {
  const first = bag(before);
  const rest = bag(after);
  const total = first.length + rest.length;
  if (!total) return 0;
  let shared = 0;
  for (const word of first) {
    const index = rest.indexOf(word);
    if (index < 0) continue;
    rest.splice(index, 1);
    shared++;
  }
  return (2 * shared) / total;
}

/** The pairs that kept their order: the rest of them moved. */
function inOrder(pairs: readonly (readonly [number, number])[]): Set<number> {
  const best = pairs.map(() => ({ length: 1, previous: -1 }));
  let last = -1;
  pairs.forEach(([, to], index) => {
    for (let earlier = 0; earlier < index; earlier++)
      if (pairs[earlier]![1] < to && best[earlier]!.length + 1 > best[index]!.length)
        best[index] = { length: best[earlier]!.length + 1, previous: earlier };
    if (last < 0 || best[index]!.length > best[last]!.length) last = index;
  });
  const kept = new Set<number>();
  for (let index = last; index >= 0; index = best[index]!.previous) kept.add(pairs[index]![0]);
  return kept;
}

/** Which passage of the first version became which of the second one. */
export function matchPassages(list: PieceList, before: readonly Piece[], after: readonly Piece[]): [number, number][] {
  const first = before.map(({ text }) => trimmed(text));
  const second = after.map(({ text }) => trimmed(text));
  const pairs = commonPairs(first, second);
  const freeFrom = new Set(first.keys());
  const freeTo = new Set(second.keys());
  const settle = (from: number, to: number) => {
    freeFrom.delete(from);
    freeTo.delete(to);
  };
  for (const [from, to] of pairs) settle(from, to);
  const add = (from: number, to: number) => {
    pairs.push([from, to]);
    settle(from, to);
  };
  // the same words in another place come first: a repeated phrase keeps one partner for each time it is said
  for (const from of freeFrom) {
    const to = [...freeTo].find((candidate) => second[candidate] === first[from]);
    if (to !== undefined) add(from, to);
  }
  const rewritten = [...freeFrom]
    .flatMap((from) => [...freeTo].map((to) => ({ from, to, score: likeness(first[from]!, second[to]!) })))
    .filter(({ score }) => score >= REWRITTEN_FROM);
  rewritten.sort(
    (one, other) => other.score - one.score || Math.abs(one.from - one.to) - Math.abs(other.from - other.to),
  );
  for (const { from, to } of rewritten) if (freeFrom.has(from) && freeTo.has(to)) add(from, to);
  // the chosen opening and the chosen closing are always one place: another text there is that one, written again
  if (CHOSEN_FIRST.has(list) && freeFrom.has(0) && freeTo.has(0)) add(0, 0);
  pairs.sort(([one], [other]) => one - other);
  return pairs;
}

/**
 * Where a passage of another version goes in the open one: over the same passage, or between the ones it was between.
 *
 * @returns null when the structure changed and only a person can tell.
 */
function placeOf(
  list: PieceList,
  source: readonly Piece[],
  current: readonly Piece[],
  from: number,
): PiecePlace | null {
  const partner = new Map(matchPassages(list, source, current));
  const same = partner.get(from);
  // the first one is the chosen one: recovering an alternative never replaces it by itself
  if (same !== undefined) return CHOSEN_FIRST.has(list) && same === 0 ? null : { over: same };
  const previous = from === 0 ? -1 : partner.get(from - 1);
  const next = from === source.length - 1 ? current.length : partner.get(from + 1);
  return previous !== undefined && next === previous + 1 ? { before: next } : null;
}

/**
 * What brings a passage of another version to the open document: its words, and also its place when that is what changed.
 *
 * @returns null when only a person can tell where it goes.
 */
export function picksFor(
  list: PieceList,
  source: readonly Piece[],
  current: readonly Piece[],
  from: number,
  moved: boolean,
): Pick[] | null {
  if (CHOSEN_FIRST.has(list) && from === 0) {
    const words = trimmed(source[0]?.text ?? "");
    const alternative = current.findIndex((piece, index) => index > 0 && trimmed(piece.text) === words);
    // it is there as an alternative: it takes its place back and the one that was chosen stays as an alternative
    if (words && alternative > 0 && trimmed(current[0]!.text) !== words)
      return [
        { list, remove: alternative },
        { list, from, place: trimmed(current[0]!.text) ? { before: 0 } : { over: 0 } },
      ];
    return [{ list, from, place: current.length ? { over: 0 } : { before: 0 } }];
  }
  const partner = new Map(matchPassages(list, source, current));
  const same = partner.get(from);
  // taking the chosen one away would choose an alternative that nobody picked
  if (moved && same !== undefined && !(CHOSEN_FIRST.has(list) && same === 0)) {
    const previous = from === 0 ? -1 : partner.get(from - 1);
    if (previous === undefined) return null;
    const stays = previous + 1 === same || previous === same;
    return stays
      ? [{ list, from, place: { over: same } }]
      : [
          { list, remove: same },
          { list, from, place: { before: previous + 1 } },
        ];
  }
  const place = placeOf(list, source, current, from);
  return place && [{ list, from, place }];
}

/**
 * Where a passage that a proposal adds goes in the open document: right after the phrase it follows, when nothing was
 * written between its two neighbours. What the proposal moves somewhere else does not count.
 *
 * @param passages the changes of the proposal over the text it started from.
 * @returns null when that part of the document changed and only a person can tell.
 */
export function placeOfAddition(
  list: PieceList,
  passages: readonly PassageChange[],
  added: PassageChange,
  original: readonly Piece[],
  current: readonly Piece[],
): PiecePlace | null {
  const partner = new Map(matchPassages(list, original, current));
  const position = passages.indexOf(added);
  const anchor = ({ kind, from }: PassageChange) => kind !== "moved" && from !== null;
  const previous = passages.slice(0, position).filter(anchor).at(-1);
  const next = passages.slice(position + 1).find(anchor);
  const start = previous ? partner.get(previous.from!) : -1;
  const end = next ? partner.get(next.from!) : current.length;
  if (start === undefined || end === undefined || end <= start) return null;
  const leaving = new Set(passages.filter(({ kind }) => kind === "moved").map(({ from }) => partner.get(from!)));
  for (let index = start + 1; index < end; index++) if (!leaving.has(index)) return null;
  return start < 0 && CHOSEN_FIRST.has(list) && current.length ? null : { before: start + 1 };
}

/** What takes out of the open document a passage that a proposal removes. Empty when it is not there any more. */
export function removalOf(
  list: PieceList,
  original: readonly Piece[],
  current: readonly Piece[],
  from: number,
): Pick[] {
  const index = new Map(matchPassages(list, original, current)).get(from);
  return index === undefined ? [] : [{ list, remove: index }];
}

function inKeyOrder(entry: object): object {
  const fields = Object.entries(entry);
  fields.sort(([first], [second]) => (first < second ? -1 : 1));
  return Object.fromEntries(fields);
}

/** Same value, same text, whatever the order of its keys. */
export function canonical(value: unknown): string {
  return (
    JSON.stringify(value, (_key, entry: unknown) =>
      entry && typeof entry === "object" && !Array.isArray(entry) ? inKeyOrder(entry) : entry,
    ) ?? ""
  );
}

const differentKeys = (first: Record<string, unknown>, second: Record<string, unknown>) =>
  [...new Set([...Object.keys(first), ...Object.keys(second)])].filter(
    (key) => canonical(first[key]) !== canonical(second[key]),
  );

/** The passages in the order of the second version, each one that left next to the one it was after. */
function comparePassages(list: PieceList, before: readonly Piece[], after: readonly Piece[]): PassageChange[] {
  const pairs = matchPassages(list, before, after);
  const ordered = inOrder(pairs);
  const partner = new Map(pairs.map(([from, to]) => [to, from]));
  const matched = new Set(pairs.map(([from]) => from));
  const removedAfter = new Map<number, number[]>();
  let previous = -1;
  before.forEach((_piece, from) => {
    if (matched.has(from)) {
      if (ordered.has(from)) previous = from;
    } else removedAfter.set(previous, [...(removedAfter.get(previous) ?? []), from]);
  });
  const removed = (index: number): PassageChange[] =>
    (removedAfter.get(index) ?? []).map((from) => ({
      kind: "removed",
      from,
      to: null,
      words: [{ kind: "removed", text: before[from]!.text }],
      extras: [],
    }));
  return [
    ...removed(-1),
    ...after.flatMap((piece, to): PassageChange[] => {
      const from = partner.get(to);
      if (from === undefined)
        return [{ kind: "added", from: null, to, words: [{ kind: "added", text: piece.text }], extras: [] }];
      const origin = before[from]!;
      const extras = differentKeys(origin.extra, piece.extra);
      const reworded = trimmed(origin.text) !== trimmed(piece.text);
      // the last one of a text has nothing after it to compare
      if (PROSE.has(list) && from < before.length - 1 && to < after.length - 1 && !reworded)
        if (readable(origin.text) !== readable(piece.text)) extras.push(SEPARATION);
      const change: PassageChange = {
        kind: ordered.has(from) ? (reworded || extras.length ? "changed" : "same") : "moved",
        from,
        to,
        words: reworded ? wordChanges(origin.text, piece.text) : [{ kind: "same", text: piece.text }],
        extras,
      };
      return ordered.has(from) ? [change, ...removed(from)] : [change];
    }),
  ];
}

/** The net difference from `before` to `after`. Swapping them gives the way back. */
export const compareContents = (kind: DocumentKind, before: RevisionContent, after: RevisionContent): DocumentDiff =>
  comparePieces(piecesOf(kind, before), piecesOf(kind, after));

/** The same, for two documents already in pieces: the page shows their words and not how they are stored. */
export function comparePieces(first: DocumentPieces, second: DocumentPieces): DocumentDiff {
  const fields = differentKeys(first.fields, second.fields).map((field): FieldChange => {
    const from = first.fields[field];
    const to = second.fields[field];
    const texts = typeof from === "string" && typeof to === "string";
    return { field, from, to, words: texts ? wordChanges(from, to) : null };
  });
  const lists = (Object.keys(second.lists) as PieceList[]).map((list) => {
    const passages = comparePassages(list, first.lists[list] ?? [], second.lists[list] ?? []);
    return { list, passages, changed: passages.some((passage) => passage.kind !== "same") };
  });
  return { equal: !fields.length && lists.every((list) => !list.changed), fields, lists };
}
