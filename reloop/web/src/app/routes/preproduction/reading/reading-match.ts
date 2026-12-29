/**
 * «Leer mientras grabo», without the page: the script split into sentences to say one at a time, and the comparison of
 * what the person said (what Chrome's speech recognition heard) with the sentence: without accents or punctuation and
 * tolerant to what the recognizer mishears (a name, a number said in words, a short word swallowed).
 */
import { countWords } from "../script-text.ts";

/** A sentence longer than this is split at its middle comma. */
const MAX_SENTENCE_WORDS = 16;
/** Each half of a split sentence keeps at least this many words. */
const MIN_HALF_WORDS = 4;

/** One sentence to say, with its label («Gancho 1 de 3», «Frase 4 de 9», «Pregunta final»). */
export interface ReadingSentence {
  html: string;
  chip: string;
  /** A hook for Trial Reels (there are several). */
  trial: boolean;
}

/**
 * Splits a line into sentences; a very long one is cut at the comma closest to its middle (never inside `<em>`).
 *
 * @param html the line, with `<em>`.
 * @returns its sentences.
 */
export function splitSentence(html: string | null | undefined): string[] {
  const out: string[] = [];
  String(html ?? "")
    .split(/(?<=[.!?…])\s+(?=\S)/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => countWords(sentence))
    .forEach((sentence) => {
      const total = countWords(sentence);
      if (total <= MAX_SENTENCE_WORDS) {
        out.push(sentence);
        return;
      }
      let bestIndex = -1;
      let bestDistance = Infinity;
      for (const comma of sentence.matchAll(/,\s+/g)) {
        const before = sentence.slice(0, comma.index);
        const wordsBefore = countWords(before);
        const opened = (before.match(/<em>/g) ?? []).length;
        const closed = (before.match(/<\/em>/g) ?? []).length;
        if (opened !== closed) continue;
        const distance = Math.abs(wordsBefore - total / 2);
        if (wordsBefore >= MIN_HALF_WORDS && total - wordsBefore >= MIN_HALF_WORDS && distance < bestDistance) {
          bestDistance = distance;
          bestIndex = comma.index;
        }
      }
      if (bestIndex < 0) out.push(sentence);
      else out.push(sentence.slice(0, bestIndex + 1).trim(), sentence.slice(bestIndex + 1).trim());
    });
  return out;
}

/**
 * The sentences in reading order: the hooks (the chosen one and the extra ones), the body and the final question.
 *
 * @param script the hooks, the body's lines and the closing.
 * @param closingName what the closing is called («Pregunta final», «Cierre»…): its chip.
 * @returns the sentences.
 */
export function scriptSentences(
  script: {
    hooks: readonly string[];
    lines: readonly string[];
    closing: string;
  },
  closingName = "Cierre",
): ReadingSentence[] {
  const hooks = script.hooks.filter(Boolean);
  const out: ReadingSentence[] = [];
  hooks.forEach((hook, index) =>
    splitSentence(hook).forEach((html) =>
      out.push({
        html,
        chip: hooks.length > 1 ? `Gancho ${index + 1} de ${hooks.length}` : "Gancho",
        trial: hooks.length > 1,
      }),
    ),
  );
  const body = script.lines.flatMap((line) => splitSentence(line));
  body.forEach((html, index) => out.push({ html, chip: `Frase ${index + 1} de ${body.length}`, trial: false }));
  splitSentence(script.closing).forEach((html) => out.push({ html, chip: closingName, trial: false }));
  return out;
}

/**
 * A word as it is compared: lowercase, without accents or punctuation.
 *
 * @param word a word as written or heard.
 * @returns the normalized word ("" for punctuation alone).
 */
export const normalizeWord = (word: string): string =>
  String(word)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");

/** How a word sounds in Rioplatense Spanish (h is silent, v sounds like b, z and soft c like s…). */
const phonetic = (word: string): string =>
  word
    .replace(/h/g, "")
    .replace(/v/g, "b")
    .replace(/z/g, "s")
    .replace(/c([ei])/g, "s$1")
    .replace(/qu/g, "k")
    .replace(/c/g, "k")
    .replace(/ll/g, "y")
    .replace(/x/g, "ks")
    .replace(/w/g, "u")
    .replace(/(.)\1+/g, "$1");

/** Short words the recognizer often swallows: missing one does not count. */
const SHORT_WORDS = new Set(
  "a al de del el la las lo los un una unos unas y o e u en con por para que se me te le les mi mis tu tus su sus es ya".split(
    " ",
  ),
);
/** What Chrome writes when the person says «Claude». */
const ALIASES: Record<string, string[]> = {
  claude: ["clod", "cloud", "clot", "claud", "clau", "klod", "klaud", "close", "glod", "cloe"],
};
const NUMBER_WORD =
  /^(cero|uno?|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci[a-z]+|veint[a-z]*|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|[a-z]+cientos|[a-z]+cientas|quinientos|mil|millon|millones|medio|media)$/;
const isNumber = (word: string) => /^\d+$/.test(word);
const isNumberWord = (word: string) => NUMBER_WORD.test(word);
/** Above this share of matching letters two words count as the same (stricter for short words). */
const SHORT_WORD_SIMILARITY = 0.79;
const LONG_WORD_SIMILARITY = 0.7;

function levenshtein(first: string, second: string): number {
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let x = 1; x <= first.length; x++) {
    const current = [x];
    for (let y = 1; y <= second.length; y++)
      current[y] = Math.min(
        previous[y]! + 1,
        current[y - 1]! + 1,
        previous[y - 1]! + (first[x - 1] === second[y - 1] ? 0 : 1),
      );
    previous = current;
  }
  return previous[second.length]!;
}

function wordsMatch(expected: string, heard: string): boolean {
  if (expected === heard || (ALIASES[expected] ?? []).includes(heard)) return true;
  const first = phonetic(expected);
  const second = phonetic(heard);
  if (first === second) return true;
  const length = Math.max(first.length, second.length);
  if (length < 4) return false;
  return 1 - levenshtein(first, second) / length >= (length <= 5 ? SHORT_WORD_SIMILARITY : LONG_WORD_SIMILARITY);
}

/** Skips a number said in words («ciento cuarenta y uno») starting at `from`. */
function skipNumberWords(words: readonly string[], from: number): number {
  let position = from;
  while (
    position < words.length &&
    (isNumberWord(words[position]!) ||
      (words[position] === "y" && position + 1 < words.length && isNumberWord(words[position + 1]!)))
  )
    position++;
  return position;
}

/** How far the person got in the sentence. */
export interface Alignment {
  /** The first word not said yet. */
  index: number;
  /** Words swallowed along the way. */
  skipped: Set<number>;
  /** The whole sentence was said (a few swallowed words are forgiven, more in a long sentence). */
  complete: boolean;
}

/**
 * Compares what the person said with the sentence's words.
 *
 * @param expected the sentence's normalized words.
 * @param heard what was heard, normalized.
 * @returns how far the person got and whether the sentence is complete.
 */
export function alignWords(expected: readonly string[], heard: readonly string[]): Alignment {
  let index = 0;
  let heardIndex = 0;
  let lastMatched = 0;
  const skipped = new Set<number>();
  while (heardIndex < heard.length && index < expected.length) {
    const want = expected[index]!;
    const got = heard[heardIndex]!;
    if (wordsMatch(want, got)) {
      index++;
      heardIndex++;
      lastMatched = heardIndex;
      continue;
    }
    if (isNumber(want) && isNumberWord(got)) {
      // «141» said as «ciento cuarenta y uno»
      heardIndex = skipNumberWords(heard, heardIndex);
      index++;
      lastMatched = heardIndex;
      continue;
    }
    if (isNumber(got) && isNumberWord(want)) {
      // «veinte» heard as «20»
      index = skipNumberWords(expected, index);
      heardIndex++;
      lastMatched = heardIndex;
      continue;
    }
    let swallowed = 0; // did it swallow one or two words?
    for (let step = 1; step <= 2 && index + step < expected.length; step++)
      if (wordsMatch(expected[index + step]!, got) && (step === 1 || !SHORT_WORDS.has(expected[index + step]!))) {
        swallowed = step;
        break;
      }
    if (swallowed) {
      for (let step = 0; step < swallowed; step++) skipped.add(index + step);
      index += swallowed + 1;
      heardIndex++;
      lastMatched = heardIndex;
      continue;
    }
    heardIndex++; // one extra word: it does not matter
  }
  if (index === expected.length - 1 && heard.length > lastMatched) {
    skipped.add(index); // the last one misheard (a name, a brand)
    index++;
  }
  const contentWords = expected.filter((word) => !SHORT_WORDS.has(word)).length;
  const missing = [...skipped].filter((position) => !SHORT_WORDS.has(expected[position]!)).length;
  const forgiven = contentWords <= 6 ? 1 : contentWords <= 12 ? 2 : 3;
  return { index, skipped, complete: index >= expected.length && missing <= forgiven };
}

/** A sentence split into words to light up, and its normalized words to compare. */
export interface SentenceWords {
  /** Each piece of the sentence: a word (with its position) or what goes between words (spaces, `<em>`). */
  pieces: { text: string; word: number | null; keyword: boolean }[];
  expected: string[];
}

/**
 * Splits a sentence into words, keeping which ones are key words (`<em>`).
 *
 * @param html the sentence.
 * @returns its pieces and its normalized words.
 */
export function sentenceWords(html: string): SentenceWords {
  const pieces: SentenceWords["pieces"] = [];
  const expected: string[] = [];
  let keyword = false;
  for (const segment of html.split(/(<[^>]+>)/)) {
    if (segment.startsWith("<")) {
      if (/^<em>$/i.test(segment)) keyword = true;
      else if (/^<\/em>$/i.test(segment)) keyword = false;
      else pieces.push({ text: " ", word: null, keyword });
      continue;
    }
    for (const part of segment.split(/(\s+)/)) {
      if (!part) continue;
      const field = document.createElement("textarea");
      field.innerHTML = part;
      const normalized = normalizeWord(field.value);
      if (!normalized) {
        pieces.push({ text: field.value, word: null, keyword });
        continue;
      }
      pieces.push({ text: field.value, word: expected.length, keyword });
      expected.push(normalized);
    }
  }
  return { pieces, expected };
}

/**
 * The sentence as the computer's voice says it: no tags, and words in capitals («IA», «CLAUDE») spoken as words.
 *
 * @param html the sentence.
 * @returns the text to speak.
 */
export function speakableText(html: string): string {
  const field = document.createElement("textarea");
  field.innerHTML = html.replace(/<[^>]+>/g, "");
  return capitalsAsWords(field.value);
}

/** «CLAUDE» → «Claude»: a voice spells a word in capitals. Every letter stays in its place. */
export const capitalsAsWords = (text: string): string =>
  text.replace(
    /\b([A-ZÁÉÍÓÚÑ])([A-ZÁÉÍÓÚÑ]{2,})\b/g,
    (_match, first: string, rest: string) => first + rest.toLowerCase(),
  );
