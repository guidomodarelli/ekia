/** The transcript tab: the stretches Whisper or Parakeet give, split into sentences you can tap to go to that moment. */
import type { TranscriptSegment } from "./video-meta.ts";

/** One sentence of the transcript and the moment it starts. */
export interface TranscriptSentence {
  start: number;
  text: string;
}

/** A sentence ends at . ! or ?; one that opens with ¿ or ¡ runs to its closing mark. */
const SENTENCE_PATTERN = /[^.!?¿¡]+[.!?]*|[¿¡][^?!]*[?!]?/g;
/** A sentence counts as reached a little before its start, so the highlight does not lag behind the voice. */
const LOOKAHEAD_SECONDS = 0.1;

/**
 * Splits each stretch into sentences and shares the stretch's time among them by length.
 *
 * @param segments the transcript's stretches.
 * @returns the sentences in order.
 */
export function sentencesOf(segments: readonly TranscriptSegment[] | undefined): TranscriptSentence[] {
  const sentences: TranscriptSentence[] = [];
  for (const segment of segments ?? []) {
    const parts = segment.t.match(SENTENCE_PATTERN) ?? [segment.t];
    const totalLength = parts.reduce((sum, part) => sum + part.length, 0) || 1;
    let start = segment.s;
    for (const part of parts) {
      const text = part.trim();
      if (text) sentences.push({ start, text });
      start += ((segment.e - segment.s) * part.length) / totalLength;
    }
  }
  return sentences;
}

/**
 * The sentence being said at a moment: the last one that already started.
 *
 * @param sentences the transcript's sentences.
 * @param seconds the video's moment.
 * @returns its index, or -1 before the first one.
 */
export function currentSentenceIndex(sentences: readonly TranscriptSentence[], seconds: number): number {
  let current = -1;
  sentences.forEach((sentence, index) => {
    if (sentence.start <= seconds + LOOKAHEAD_SECONDS) current = index;
  });
  return current;
}
