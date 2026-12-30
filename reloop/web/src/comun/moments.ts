/**
 * Where each phrase of a script ended up in the published cut, and what the audience did there.
 *
 * The times come from the voice of the file, never from the script: a line that was meant for second 8 and is heard at
 * second 5 belongs to second 5. What was estimated stays next to it. A phrase nobody can find has no time at all.
 */
import { readingOf, wordRanges } from "./document-selection.ts";
import type { InterestPoint } from "./script-interest.ts";
import { localDay } from "./local-day.ts";
import type { Forecast } from "./forecasts.ts";
import { withoutSpokenDirections } from "./spoken-text.ts";
import type { ObservationKind, ReadingObservation } from "./script-verdicts.ts";

/** One stretch of the transcript: from, to and what is said. */
export interface Stretch {
  s: number;
  e: number;
  t: string;
}

export interface Span {
  start: number;
  end: number;
}

/** Why somebody thought people could leave there, before looking at the numbers. `forecast` is who wrote the forecast. */
export interface MomentRisk {
  fix?: string;
  by: "forecast" | ObservationKind;
  reason: string;
}

export interface Moment {
  /** `G` is the opening, `B1` the first line, `C` the closing. Null is something heard that the script did not say. */
  place: string | null;
  text: string;
  /** What it was estimated from the script: when it would be said at the pace of the person. */
  planned: Span | null;
  /** Where it is heard. `whole` is false when some of its words are not there; `rough`, when it starts inside a stretch. */
  heard: (Span & { whole: boolean; rough: boolean }) | null;
  risks: MomentRisk[];
  interest?: InterestPoint[];
}

/** What the server answers about the last forecast of a video. */
export interface VideoMoments {
  /** The forecast they are measured against, or null when nobody wrote one. */
  forecast:
    | (Pick<Forecast, "id" | "at" | "retrospective" | "hypothesis" | "script" | "opening" | "version" | "revision"> & {
        blind?: boolean;
        expects?: string;
      })
    | null;
  choices?: Pick<Forecast, "id" | "revision" | "opening" | "at">[];
  moments: Moment[];
  /** Whether there is a voice to look the phrases up in. */
  transcript: "done" | "working" | "missing";
  /** The file changed after the forecast: its numbers and its phrases may not be of the same cut. */
  replaced: boolean;
  /** When the file that is there now was uploaded, if it took the place of another one. */
  cutSince: string | null;
  seconds: number | null;
}

/** When some numbers were first saved, and the day they were read in the network if it is known. */
export interface MeasuredWhen {
  savedAt: string;
  capturedAt?: string | undefined;
}

/** Whether those numbers may be of another cut than the one whose phrases these are: they were read before this file. */
export const ofAnotherCut = (
  { replaced, cutSince }: Pick<VideoMoments, "replaced" | "cutSince">,
  { savedAt, capturedAt }: MeasuredWhen,
) => replaced || (cutSince !== null && (savedAt < cutSince || (!!capturedAt && capturedAt < localDay(cutSince))));

/** Fewer matching words than this is another phrase that shares some. One of one or two words is only found whole. */
const ENOUGH = 0.6;
/** A cut can leave a filler inside the phrase, not a whole sentence. */
const SLACK = 1.3;
/** Fewer unknown words than this are a filler or a badly heard word, not something that was added. */
const MIN_ADDED = 4;
/** A dot inside «1.500», «10.30» or «Node.js» ends nothing. */
const SENTENCES = /\S.*?(?:[.!?…]+["»”’)]*(?=\s|$)|$)/g;

const plain = (text: string) => text.replace(/\s+/g, " ").trim();
const wordsOf = (text: string) =>
  plain(text)
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .match(/[\p{L}\p{N}]+/gu) ?? [];

interface Heard extends Span {
  word: string;
  /** How it was written, once: the other pieces of the same word have nothing. */
  written: string;
  /** The first word of its stretch: its time was measured, not shared out. */
  first: boolean;
}

/** Sharing out a stretch leaves crumbs that would put an end after the second it was said at. */
const toMilliseconds = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** Each word with its share of the stretch it was heard in. «GPT-4» is one word to say and two to look for. */
function heardWords(stretches: readonly Stretch[]): Heard[] {
  return stretches.flatMap(({ s, e, t }) => {
    const parts = t.split(/\s+/).filter((part) => wordsOf(part).length);
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    let at = s;
    return parts.flatMap((written, index) => {
      const start = at;
      const words = wordsOf(written);
      const share = ((e - s) * written.length) / total / words.length;
      at += share * words.length;
      return words.map((word, piece) => ({
        word,
        written: piece ? "" : written,
        start: toMilliseconds(start + share * piece),
        end: toMilliseconds(start + share * (piece + 1)),
        first: index === 0 && piece === 0,
      }));
    });
  });
}

interface Match {
  from: number;
  to: number;
  score: number;
}

/** The words of a phrase found in order from `from`, as the longest run of them that fits in `width` words. */
function matchAt(words: readonly string[], spoken: readonly Heard[], from: number, width: number): Match {
  const stretch = spoken.slice(from, from + width).map(({ word }) => word);
  // lengths[i][j]: the longest common run of the words from i and the heard ones from j
  const lengths = Array.from({ length: words.length + 1 }, () => Array.from({ length: stretch.length + 1 }, () => 0));
  for (let i = words.length - 1; i >= 0; i--)
    for (let j = stretch.length - 1; j >= 0; j--)
      lengths[i]![j] =
        words[i] === stretch[j] ? 1 + lengths[i + 1]![j + 1]! : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
  let [i, j, last] = [0, 0, 0];
  while (i < words.length && j < stretch.length)
    if (words[i] === stretch[j]) {
      last = j;
      i++;
      j++;
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++;
    else j++;
  return { from, to: from + last, score: lengths[0]![0]! / words.length };
}

/** The best place for a phrase among the words nobody took, the first one after `after` when several are as good. */
function locate(
  words: readonly string[],
  spoken: readonly Heard[],
  taken: readonly boolean[],
  after: number,
  enough: number,
) {
  const known = new Set(words);
  const width = Math.ceil(words.length * SLACK);
  let best: Match | null = null;
  const order = [...spoken.keys()];
  for (const from of [...order.slice(after), ...order.slice(0, after)]) {
    if (taken[from] || !known.has(spoken[from]!.word)) continue;
    const free = taken.indexOf(true, from);
    const match = matchAt(words, spoken, from, free < 0 ? width : Math.min(width, free - from));
    if (match.score < enough) continue;
    const shorter = best && match.score === best.score && match.to - match.from < best.to - best.from;
    if (!best || match.score > best.score || (shorter && match.from > best.from && match.from <= best.to)) best = match;
  }
  return best;
}

/** The script of a forecast in the phrases somebody would point at, each with its place. */
function phrasesOf({ hook, lines, closing }: Pick<Forecast, "hook" | "lines" | "closing">) {
  const parts = [
    { place: "G", text: hook },
    ...lines.map((text, index) => ({ place: `B${index + 1}`, text })),
    { place: "C", text: closing },
  ];
  return parts.flatMap(({ place, text }) => {
    const block = withoutSpokenDirections(plain(text));
    const reading = readingOf("plain", block.toLocaleLowerCase("es"));
    // A quote belongs to its first occurrence within this block, even if several sentences overlap it.
    const ranges = new Map<string, { from: number; to: number } | null>();
    return [...block.matchAll(SENTENCES)].flatMap((match) => {
      const sentence = match[0];
      const words = wordsOf(sentence);
      // «2,7» is one word to say and two to look for
      const spokenWords = sentence.split(/\s+/).filter((part) => wordsOf(part).length).length;
      const touches = (quote: string) => {
        if (!ranges.has(quote))
          ranges.set(
            quote,
            wordRanges(reading, plain(quote).toLocaleLowerCase("es"))[0] ??
              wordRanges(reading, plain(withoutSpokenDirections(quote)).toLocaleLowerCase("es"))[0] ??
              null,
          );
        const range = ranges.get(quote);
        return (
          !!range && reading.at[range.from]! < match.index + sentence.length && reading.at[range.to - 1]! >= match.index
        );
      };
      return words.length ? [{ place, text: sentence.trim(), words, spokenWords, touches }] : [];
    });
  });
}

/**
 * The phrases of the script and what was added, in the order they are heard. One that is not in the file stays after the
 * phrase before it in the script.
 */
export function momentsOf(
  forecast: Pick<Forecast, "hook" | "lines" | "closing" | "pace" | "risk">,
  observations: readonly ReadingObservation[],
  stretches: readonly Stretch[],
  interest: readonly InterestPoint[] = [],
): Moment[] {
  const phrases = phrasesOf(forecast);
  const spoken = heardWords(stretches);
  const taken = spoken.map(() => false);
  const found = new Map<number, Match>();
  // the ones said whole first: a phrase that was cut cannot take the place of another that looks like it
  for (const enough of [1, ENOUGH]) {
    let after = 0;
    phrases.forEach(({ words }, index) => {
      const known = found.get(index);
      const match = known ?? locate(words, spoken, taken, after, enough);
      if (!match) return;
      found.set(index, match);
      taken.fill(true, match.from, match.to + 1);
      after = match.to + 1;
    });
  }
  let before = 0;
  let previous = 0;
  const rows = phrases.map(({ place, text, touches, spokenWords }, index): { at: number; moment: Moment } => {
    const planned = {
      start: before / forecast.pace,
      end: (before + spokenWords) / forecast.pace,
    };
    before += spokenWords;
    const match = found.get(index);
    const { risk } = forecast;
    const risks: MomentRisk[] = [
      ...(risk?.quote && touches(risk.quote) ? [{ by: "forecast" as const, reason: risk.reason }] : []),
      ...observations.flatMap(({ at, field, quote, kind, reason, fix }) =>
        at === place && field === "text" && touches(quote) ? [{ by: kind, reason, fix }] : [],
      ),
    ];
    const heard = match && {
      start: spoken[match.from]!.start,
      end: spoken[match.to]!.end,
      whole: match.score === 1,
      rough: !spoken[match.from]!.first,
    };
    if (heard) previous = heard.start;
    const notes = interest.filter(
      (p) => p.at === place && (p.field === "text" ? touches(p.quote) : phrases[index - 1]?.place !== place),
    );
    return {
      at: previous,
      moment: { place, text, planned, heard: heard ?? null, risks, ...(notes.length ? { interest: notes } : {}) },
    };
  });
  for (let from = 0; from < spoken.length; from++) {
    if (taken[from]) continue;
    const next = taken.indexOf(true, from);
    const run = spoken.slice(from, next < 0 ? undefined : next);
    from += run.length;
    if (run.filter(({ written }) => written).length < MIN_ADDED) continue;
    const [{ start, first }] = run as [Heard];
    const heard = { start, end: run.at(-1)!.end, whole: true, rough: !first };
    const text = run.flatMap(({ written }) => written || []).join(" ");
    rows.push({ at: start, moment: { place: null, text, planned: null, heard, risks: [] } });
  }
  // eslint-disable-next-line unicorn/no-array-sort -- a new array, and ES2022 has no toSorted
  return rows.sort((one, other) => one.at - other.at).map(({ moment }) => moment);
}

export interface Reading {
  second: number;
  value: number;
}

/** What the curve says around a phrase, with the seconds it was really measured at. */
export interface Retention {
  /** The last one measured before the phrase starts, or null. */
  before: Reading | null;
  /** The first one measured once it ended, or null. */
  after: Reading | null;
  /** Between those two there is more than this phrase: the drop cannot be given to it. */
  wide: boolean;
}

/**
 * The readings that surround a phrase. A curve with one number every ten seconds answers those ten seconds: nothing is
 * filled in between. `curve[0]` is second 1.
 *
 * @returns null when nothing was measured on either side.
 */
export function retentionAround(curve: readonly (number | null)[] | undefined, span: Span): Retention | null {
  const readings = (curve ?? []).flatMap((value, index) => (value === null ? [] : [{ second: index + 1, value }]));
  const before = readings.filter(({ second }) => second <= span.start).at(-1) ?? null;
  const after = readings.find(({ second }) => second >= span.end) ?? null;
  if (!before && !after) return null;
  const wide = !!before && !!after && (span.start - before.second >= 1 || after.second - span.end >= 1);
  return { before, after, wide };
}
