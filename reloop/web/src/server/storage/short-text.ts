/**
 * The short text reel (`forma: "texto_corto"`): one or two phrases on screen over the person's own shot, nobody speaks and
 * the development goes in the post's description. It has to be read before it ends, so what fits is measured in reading
 * time, never at the person's speaking pace. `tools/preproduction.py` says the same with the same words
 * (`tests/script-texts-parity.test.ts`), and the engine that makes the video uses the same reading speed.
 *
 * Only data and arithmetic here, no server code: the app imports it too.
 */

/** The format's value in `SCRIPT_SHAPES`. */
export const SHORT_TEXT_SHAPE = "texto_corto";
export const isShortText = (shape: string | undefined): boolean => shape === SHORT_TEXT_SHAPE;

export const MAX_SHORT_TEXT_PHRASES = 2;
export const MAX_SHORT_TEXT_SECONDS = 15;
/** Tenths of a second, whole numbers so that Python and JavaScript round alike: 2.5 words a second and a second more a phrase. */
const TENTHS_PER_WORD = 4;
const TENTHS_PER_PHRASE = 10;
const TENTHS_PER_SECOND = 10;

/** How many words a text has: tags and entities (`&amp;`) are not words. */
export const countWords = (html: unknown): number =>
  String(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/**
 * How long the phrases take to read, in whole seconds rounded up.
 *
 * @param phrases what goes on screen (the empty ones do not count).
 */
export function readingSeconds(phrases: readonly unknown[]): number {
  const counts = phrases.map(countWords).filter(Boolean);
  const tenths = counts.reduce((total, words) => total + words * TENTHS_PER_WORD + TENTHS_PER_PHRASE, 0);
  return Math.ceil(tenths / TENTHS_PER_SECOND);
}

/**
 * Why a short text reel does not fit on screen, or null when it does. Each hook is a version of the same reel.
 *
 * @param hooks the chosen hook and the extra ones.
 * @param shared the line and the closing every version has.
 */
export function shortTextProblem(hooks: readonly unknown[], shared: readonly unknown[]): string | null {
  for (const [index, hook] of hooks.entries()) {
    const phrases = [hook, ...shared].filter((phrase) => countWords(phrase) > 0);
    if (phrases.length > MAX_SHORT_TEXT_PHRASES)
      return `El texto corto tiene ${phrases.length} frases en pantalla y van hasta ${MAX_SHORT_TEXT_PHRASES}: dejá el gancho y una más, y pasá el resto a la descripción`;
    const seconds = readingSeconds(phrases);
    if (seconds > MAX_SHORT_TEXT_SECONDS)
      return `El texto corto tarda ${seconds} s en leerse con el gancho ${index + 1} y entran hasta ${MAX_SHORT_TEXT_SECONDS}: acortalo y pasá el resto a la descripción`;
  }
  return null;
}
