/**
 * Compares only the videos chosen for this script. The source of timing is the uploaded transcript,
 * so ranges include the whole first and last phrases, never invented word-level timestamps.
 * @module recording-takes
 */
import type { Bindings } from "../env.ts";
import type { Script } from "./preproduction.ts";
import { recordingBlocks } from "./recording-session.ts";
import { getMeta, type Transcription } from "./video-meta.ts";

/** Timing phrases in the kit split after 0.6 s. Do not bridge a longer silence to complete a take. */
const TAKE_BREAK_SECONDS = 0.6;
/** Require at least two out of three words, with order and insertions also counted. */
const WORDS_PER_EDIT = 3;
/** Keep the number of full metadata documents held at once bounded even in long sessions. */
const VIDEO_READ_BATCH = 4;

/** Upload metadata exists before a file is complete. Only finished, visible library files can be linked. */
export async function recordingVideo(env: Bindings, videoId: string) {
  const file = await env.VIDEOS.head(`v/${videoId}`);
  if (!file || file.customMetadata?.hidden === "1") return null;
  const video = await getMeta(env, videoId);
  return video?.trashedAt ? null : video;
}

type TranscriptState = "ready" | "missing" | "working" | "error" | "unavailable";
interface RecordingVideo {
  id: string;
  title: string;
  transcript: TranscriptState;
  width: number | null;
  height: number | null;
  duration: number | null;
}

interface Difference {
  scripted: string;
  spoken: string;
}

export interface RecordedTake {
  videoId: string;
  start: number;
  end: number;
  spoken: string;
  difference: Difference | null;
}

interface Word {
  raw: string;
  normalized: string;
}

interface TimedWord extends Word {
  start: number;
  end: number;
}

interface Candidate {
  block: number;
  first: number;
  last: number;
  distance: number;
  expected: number;
}

function words(text: string): Word[] {
  return text
    .trim()
    .split(/\s+/)
    .flatMap((raw) => {
      // Strip sentence punctuation, keeping signs, decimal separators and percentages in numeric claims.
      const folded = raw.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      const normalized = folded.match(/[+-]?\p{N}+(?:[.,]\p{N}+)*%?|\p{L}+/gu)?.join("") ?? "";
      return normalized ? [{ raw, normalized }] : [];
    });
}

const phrase = (list: Word[]) => list.map((word) => word.raw).join(" ");
const changedPhrase = (list: Word[]) => phrase(list).replace(/^[¡¿«“"']+|[.,:;!?»”"']+$/g, "");

/** Keeps any context between two changes so that replacing a phrase never swaps unrelated words. */
function differenceOf(script: Word[], spoken: TimedWord[]): Difference | null {
  let left = 0;
  while (left < script.length && script[left]!.normalized === spoken[left]?.normalized) left++;
  if (left === script.length && left === spoken.length) return null;
  let right = 0;
  while (
    right < Math.min(script.length, spoken.length) - left &&
    script[script.length - right - 1]!.normalized === spoken[spoken.length - right - 1]!.normalized
  )
    right++;
  return {
    scripted: changedPhrase(script.slice(left, script.length - right)),
    spoken: changedPhrase(spoken.slice(left, spoken.length - right)),
  };
}

/**
 * Finds approximate occurrences of one scripted block anywhere in a continuous span of speech.
 * The first column resets at every spoken word. Tracking start positions with the edit distances
 * makes both rows linear in the length of the script block, independent of the video length.
 */
function candidates(script: Word[], speech: TimedWord[], block: number): Candidate[] {
  const expected = script.length;
  if (!expected) return [];
  const distance = Uint32Array.from({ length: expected + 1 }, (_value, index) => index);
  const starts = new Uint32Array(expected + 1);
  const found: Candidate[] = [];
  for (let last = 0; last < speech.length; last++) {
    let diagonal = 0;
    let start = last;
    starts[0] = last + 1;
    for (let i = 1; i <= expected; i++) {
      const above = distance[i]!;
      const aboveStart = starts[i]!;
      const replace = diagonal + Number(script[i - 1]!.normalized !== speech[last]!.normalized);
      const omit = distance[i - 1]! + 1;
      const insert = above + 1;
      const best = Math.min(replace, omit, insert);
      distance[i] = best;
      starts[i] = best === replace ? start : best === omit ? starts[i - 1]! : aboveStart;
      diagonal = above;
      start = aboveStart;
    }
    if (distance[expected]! * WORDS_PER_EDIT <= expected) {
      found.push({ block, first: starts[expected]!, last, distance: distance[expected]!, expected });
    }
  }
  return found;
}

/** Prefer an exact or closer rendition, then an equally long one, then the more specific block. */
function byConfidence(first: Candidate, second: Candidate) {
  return (
    first.distance / first.expected - second.distance / second.expected ||
    Math.abs(first.last - first.first + 1 - first.expected) -
      Math.abs(second.last - second.first + 1 - second.expected) ||
    second.expected - first.expected ||
    first.first - second.first
  );
}

const NEGATIONS = new Set(["no", "nunca", "tampoco", "jamas"]);

/** Two identical lines in a script each need a take before an extra occurrence becomes a retake. */
function nextOccurrence(index: number, blocks: Word[][], takes: RecordedTake[][]) {
  if (!takes[index]!.length) return index;
  const expected = blocks[index]!;
  const available = blocks.findIndex(
    (block, position) =>
      !takes[position]!.length &&
      block.length === expected.length &&
      block.every((word, offset) => word.normalized === expected[offset]!.normalized),
  );
  return available < 0 ? index : available;
}

function matchSpeech(videoId: string, speech: TimedWord[], blocks: Word[][], takes: RecordedTake[][]) {
  const matches = blocks.flatMap((expected, index) => candidates(expected, speech, index)).sort(byConfidence);
  const occupied = new Uint8Array(speech.length);
  const chosen: Candidate[] = [];
  for (const match of matches) {
    if (occupied.subarray(match.first, match.last + 1).includes(1)) continue;
    // Transcript chunks can split a phrase. matchVideo has already separated pauses in the speech.
    const previous = speech[match.first - 1];
    if (
      previous &&
      !occupied[match.first - 1] &&
      NEGATIONS.has(previous.normalized) &&
      !NEGATIONS.has(speech[match.first]!.normalized)
    ) {
      match.first -= 1;
    }
    occupied.fill(1, match.first, match.last + 1);
    chosen.push(match);
  }
  // Confidence decides which spans survive, but times decide which one the person recorded first.
  for (const match of chosen.sort((first, second) => first.first - second.first)) {
    const block = nextOccurrence(match.block, blocks, takes);
    const spoken = speech.slice(match.first, match.last + 1);
    takes[block]!.push({
      videoId,
      start: speech[match.first]!.start,
      end: speech[match.last]!.end,
      spoken: phrase(spoken),
      difference: differenceOf(blocks[block]!, spoken),
    });
  }
}

function matchVideo(videoId: string, transcript: Transcription, blocks: Word[][], takes: RecordedTake[][]) {
  let speech: TimedWord[] = [];
  let hasSpeech = false;
  for (const segment of transcript.segments ?? []) {
    if (segment.s < 0 || segment.e <= segment.s || !segment.t) continue;
    const previous = speech.at(-1);
    if (previous && (segment.s < previous.start || segment.s - previous.end > TAKE_BREAK_SECONDS)) {
      matchSpeech(videoId, speech, blocks, takes);
      speech = [];
    }
    for (const word of words(segment.t)) {
      speech.push({ ...word, start: segment.s, end: segment.e });
      hasSpeech = true;
    }
  }
  if (speech.length) matchSpeech(videoId, speech, blocks, takes);
  return hasSpeech;
}

function takeStatus(takes: RecordedTake[], ready: boolean) {
  if (!takes.length) return ready ? "missing" : "unknown";
  return takes.some((take) => take.difference) ? "different" : "matched";
}

interface LanguageSuggestion extends Difference {
  blockId: string;
  count: number;
  videoId: string;
  start: number;
}

const FACTUAL_WORDS = new Set([
  ...NEGATIONS,
  ..."sin siempre hoy ayer manana antes despues".split(" "),
  ..."lunes martes miercoles jueves viernes sabado domingo".split(" "),
  ..."enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre".split(" "),
  ..."cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince veinte".split(" "),
  ..."treinta cuarenta cincuenta sesenta setenta ochenta noventa cien ciento mil millon millones".split(" "),
]);
const MIN_OBSERVATIONS = 2;

// Sentence case cannot distinguish a name from a verb. Only accept familiar action words in that position.
const OPENING_ACTIONS = new Set([
  ..."abrí agregá apretá armá buscá cambiá compartí completá comprá copiá creá".split(" "),
  ..."decí dejá elegí escribí fijate grabá guardá hacé ingresá leé mirá mostrá".split(" "),
  ..."pensá poné probá revisá seleccioná tocá usá volvé".split(" "),
]);

/** Show changes to values, dates, negations and capitalized names in context only. */
function mayBeFactual(change: Difference, line: string): boolean {
  const text = `${change.scripted} ${change.spoken}`;
  if (/\p{N}/u.test(text)) return true;
  if (
    words(text).some((word) => FACTUAL_WORDS.has(word.normalized) || /^(?:dieci|veinti)|cientos$/.test(word.normalized))
  )
    return true;
  const atStart = line.replace(/^[¡¿«“"']+/, "").startsWith(change.scripted);
  if (!/\p{Lu}/u.test(text)) return false;
  return !atStart || ![change.scripted, change.spoken].every((word) => OPENING_ACTIONS.has(word.toLowerCase()));
}

function languageSuggestions(blocks: { id: string; scripted: string; takes: RecordedTake[] }[]): LanguageSuggestion[] {
  const observations = new Map<string, { suggestion: LanguageSuggestion; sources: Set<string> }>();
  for (const block of blocks) {
    for (const { videoId, start, difference } of block.takes) {
      if (!difference?.spoken || !difference.scripted || mayBeFactual(difference, block.scripted)) continue;
      const key = JSON.stringify([difference.scripted, difference.spoken]).toLowerCase();
      const evidence = observations.get(key) ?? {
        suggestion: { blockId: block.id, videoId, start, ...difference, count: 0 },
        sources: new Set<string>(),
      };
      evidence.sources.add(`${videoId}:${start}`);
      evidence.suggestion.count = evidence.sources.size;
      observations.set(key, evidence);
    }
  }
  return [...observations.values()]
    .map(({ suggestion }) => suggestion)
    .filter((proposal) => proposal.count >= MIN_OBSERVATIONS);
}

/**
 * Collects possible takes from linked videos without changing a recording or copying its transcript.
 * @param env - The owner's local bucket.
 * @param script - The live script including its selected video ids.
 * @returns Suggested matches per block and the availability of each source.
 */
export async function recordingTakes(env: Bindings, script: Script) {
  const blocks = recordingBlocks(script);
  const expected = blocks.map((block) =>
    words(
      block.text
        .replace(/<\/?em>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">"),
    ),
  );
  const takes = blocks.map((): RecordedTake[] => []);
  const videos: RecordingVideo[] = [];
  const ids = script.recording?.videoIds ?? [];
  for (let i = 0; i < ids.length; i += VIDEO_READ_BATCH) {
    const batch = ids.slice(i, i + VIDEO_READ_BATCH);
    const metadata = await Promise.all(batch.map((id) => recordingVideo(env, id)));
    metadata.forEach((video, index) => {
      const id = batch[index]!;
      if (!video) {
        videos.push({ id, title: "", width: null, height: null, duration: null, transcript: "unavailable" });
        return;
      }
      const transcript =
        video.tx?.status === "done"
          ? matchVideo(id, video.tx, expected, takes)
            ? "ready"
            : "missing"
          : (video.tx?.status ?? "missing");
      videos.push({
        id,
        title: video.title,
        transcript,
        width: video.w ?? null,
        height: video.h ?? null,
        duration: video.duration ?? null,
      });
    });
  }
  const ready = videos.length > 0 && videos.every((video) => video.transcript === "ready");
  const coverage = blocks.map((block, index) => ({
    id: block.id,
    label: block.label,
    scripted: phrase(expected[index]!),
    status: takeStatus(takes[index]!, ready),
    takes: takes[index]!,
  }));
  return { videos, blocks: coverage, suggestions: languageSuggestions(coverage) };
}
