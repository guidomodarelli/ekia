/**
 * Guiones' text rules, without the page: counting words, how long the script takes at the person's rate, what an edited
 * line saves, what «Copiar guion» copies, the requests copied for Claude and the short dates of the list.
 */

/** The words per second Reloop assumes until Claude measures the person's (`preproduction.py pace`). */
export const DEFAULT_SPEECH_RATE = 2.7;
/** Within this share of the requested length, the meter turns green. */
const CLOSE_ENOUGH_SHARE = 0.1;

/**
 * How many words a text has: tags and entities (`&amp;`) are not words.
 *
 * @param html a script's text, with `<em>` and `<br>`.
 * @returns the count.
 */
export function countWords(html: string | null | undefined): number {
  return String(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/**
 * `m:ss`, for the time each line starts and the script's length.
 *
 * @param seconds the time (negative or missing counts as 0).
 * @returns the text.
 */
export function formatMinutesSeconds(seconds: number | null | undefined): string {
  const whole = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Turns HTML entities into their characters (the server escapes `&`, `<` and `>`). */
function decodeEntities(html: string): string {
  const field = document.createElement("textarea");
  field.innerHTML = html;
  return field.value;
}

/**
 * A script's text as plain text: no tags and the entities decoded (for the title in a request or in the dialog).
 *
 * @param html the text Reloop sent.
 * @returns the text.
 */
export function plainTextOf(html: string | null | undefined): string {
  return decodeEntities(
    String(html ?? "")
      .replace(/<br>/g, " ")
      .replace(/<[^>]+>/g, ""),
  );
}

/**
 * A script's text as safe HTML for the page: the server already escapes it and leaves only `<em>` and `<br>`; any other
 * tag is stripped anyway.
 *
 * @param html the text Reloop sent.
 * @returns HTML with only `<em>` and `<br>`.
 */
export function scriptHtml(html: string | null | undefined): string {
  return String(html ?? "").replace(/<(?!\/?em>|br>)[^>]*>/g, "");
}

/**
 * What an edited line saves: the key-word marks (`<em>`, and `<i>` a browser may write) and the text, everything else
 * (other tags, line breaks, entities) flattened. The server escapes it again.
 *
 * @param html the line's `innerHTML` after the person edited it.
 * @returns the text to send.
 */
export function storedTextOf(html: string): string {
  // the key-word marks become private-use characters while the other tags go away
  const marked = html
    .replace(/<(\/?)(?:em|i)(?:\s[^>]*)?>/gi, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(marked).replace(/\//g, "</em>").replace(//g, "<em>").replace(/\s+/g, " ").trim();
}

/** How long the script takes at the person's rate, line by line. */
export interface ScriptMeasure {
  /** When each line starts, in seconds. */
  starts: number[];
  words: number;
  seconds: number;
  /** Within 10% of what the person asked for. */
  close: boolean;
}

/**
 * Measures the script the way the person will say it.
 *
 * @param lines the chosen hook, the lines and the final question, as they are on the page.
 * @param wordsPerSecond the person's rate.
 * @param requestedSeconds how long the person asked for.
 * @returns when each line starts, the words, the length and whether it is close to the request.
 */
export function measureScript(
  lines: readonly string[],
  wordsPerSecond: number,
  requestedSeconds: number,
): ScriptMeasure {
  let seconds = 0;
  let words = 0;
  const starts = lines.map((line) => {
    const start = seconds;
    const count = countWords(line);
    words += count;
    seconds += count / wordsPerSecond;
    return start;
  });
  return {
    starts,
    words,
    seconds,
    close: Math.abs(seconds - requestedSeconds) / requestedSeconds < CLOSE_ENOUGH_SHARE,
  };
}

/** The script as the page shows it, in plain text (the person's unsaved edits included). */
export interface ScriptForCopy {
  title: string;
  hook: string;
  extraHooks: readonly string[];
  /** The body, without the hook or the final question. */
  lines: readonly string[];
  closing: string;
}

/**
 * Splits a text into sentences after «.», «!», «?» or «…» when another sentence follows (a capital letter, «¿», «¡» or
 * quotes): «Ej. 3» stays whole.
 */
const sentencesOf = (text: string): string[] =>
  text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+(?=[¿¡«"A-ZÁÉÍÓÚÑ])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
const oneSentencePerParagraph = (texts: readonly string[]): string => texts.flatMap(sentencesOf).join("\n\n");

/**
 * What «Copiar guion» copies. With one hook: the title and the sentences. With extra hooks (Guido, 28/11/2026): the
 * numbered hooks first («GANCHO 1», «GANCHO 2»…), to say them in a row at the start of the same raw video, then the
 * body once («GUION (igual para los N)») and the final question. Each sentence alone with a blank line before the next,
 * to breathe while recording and so the cuts fall on silence; two blank lines between blocks.
 *
 * @param script the script as the page shows it.
 * @returns the text and how many hooks it has.
 */
export function scriptTextToCopy(script: ScriptForCopy): { text: string; hooks: number } {
  const lines = script.lines.filter(Boolean);
  const hooks = [script.hook, ...script.extraHooks].filter(Boolean);
  if (hooks.length < 2)
    return {
      text: [script.title, oneSentencePerParagraph([script.hook, ...lines, script.closing])].join("\n\n\n"),
      hooks: hooks.length,
    };
  const blocks = [
    ...hooks.map((hook, index) => `GANCHO ${index + 1}\n\n${oneSentencePerParagraph([hook])}`),
    `GUION (igual para los ${hooks.length})\n\n${oneSentencePerParagraph(lines)}`,
  ];
  if (script.closing) blocks.push(oneSentencePerParagraph([script.closing]));
  return { text: blocks.join("\n\n\n"), hooks: hooks.length };
}

/** The request copied for Claude's chat from the idea (`preproduccion` skill). */
export const scriptRequest = (seconds: number, idea: string, ideaId: string | null = null): string =>
  `Armame un guion de ${seconds} segundos con esta idea: ${idea}` +
  (ideaId ? `\n\nSale de la idea ${ideaId} de la página Ideas: poné "idea_id": "${ideaId}" en el guion.json.` : "");

/** «Otra versión»: the same idea, another hook, order and examples. */
export const anotherVersionRequest = (titleHtml: string | undefined, seconds: number): string =>
  `Escribí otra versión de mi guion "${plainTextOf(titleHtml)}" (${seconds} s): otro gancho, otro orden y otros ejemplos, con la misma idea.`;

/** «Con Claude», under the hooks: an extra hook for Trial Reels (`preproduction.py hook`). */
export const extraHookRequest = (titleHtml: string | undefined): string =>
  `Escribí otro gancho para mi guion "${plainTextOf(titleHtml)}"`;

/** Midnight of that day, in the computer's time zone. */
const startOfDay = (day: Date): number => new Date(day.toDateString()).getTime();

/**
 * When Claude wrote a script, short: «hoy 14:05», «ayer 09:10» or «28/11», in the computer's time zone.
 *
 * @param createdSeconds seconds since 1970 (UTC).
 * @param now the current instant (the tests fix it).
 * @returns the text.
 */
export function formatScriptDate(createdSeconds: number, now: Date = new Date()): string {
  const date = new Date(createdSeconds * 1000);
  const time = date.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 864e5);
  if (daysAgo === 0) return `hoy ${time}`;
  if (daysAgo === 1) return `ayer ${time}`;
  return date.toLocaleDateString("es-AR", { day: "numeric", month: "numeric" });
}
