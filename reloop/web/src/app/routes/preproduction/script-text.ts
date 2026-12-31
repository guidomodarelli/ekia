/**
 * Guiones' text rules, without the page: counting words, how long the script takes at the person's rate, what an edited
 * line saves, what «Copiar guion» copies, the requests for Claude and the short dates of the list.
 */

import { countSpokenWords } from "../../../comun/spoken-text.ts";
import { countWords, isShortText } from "../../../server/storage/short-text.ts";
import { FREE_DURATION } from "./preproduction-constants.ts";
import { isIntent, isShape, SCRIPT_INTENTS, SCRIPT_SHAPES } from "./script-intent-model.ts";

export { countWords };

/** The words per second Reloop assumes until Claude measures the person's (`preproduction.py pace`). */
export const DEFAULT_SPEECH_RATE = 2.7;
/** The pace API stores hundredths of a word per second. */
const WORD_SCALE = 100;
const MARGIN_DIVISOR = 6;
const MAX_MARGIN_SECONDS = 10;

const scaledRate = (wordsPerSecond: number) => Math.round(wordsPerSecond * WORD_SCALE);

/**
 * Divides two integers so half seconds stay exact (28 words at 2.24 words/s take 12.5 seconds).
 *
 * @param words - Spoken words up to the current position.
 * @param wordsPerSecond - Speaking rate measured to two decimal places.
 * @returns Elapsed seconds, without rounding the clock or the start of any line.
 */
export function spokenSeconds(words: number, wordsPerSecond: number): number {
  return (words * WORD_SCALE) / scaledRate(wordsPerSecond);
}

/** The inclusive duration of a complete video, in seconds. */
export interface DurationRange {
  minimum: number;
  maximum: number;
  label: string;
}

/**
 * Applies the same rounded sixth and ten-second cap as the script command.
 *
 * @param reference - Saved seconds, not a required running time.
 * @returns The limits shown in the picker, requests and scripts, or null for free duration.
 */
export function durationRange(reference = FREE_DURATION): DurationRange | null {
  if (reference === FREE_DURATION) return null;
  const margin = Math.min(MAX_MARGIN_SECONDS, Math.round(reference / MARGIN_DIVISOR));
  const minimum = reference - margin;
  const maximum = reference + margin;
  return { minimum, maximum, label: `${minimum}–${maximum} s` };
}

/** The longest a script can take, or undefined when nobody chose a length or it has no voice. */
export function timeLimitOf(script: { segundos: number; forma: string }, wordsPerSecond: number) {
  const range = isShortText(script.forma) ? null : durationRange(script.segundos);
  return range ? { seconds: range.maximum, wordsPerSecond } : undefined;
}

/**
 * Counts whole words that fit between the time limits without rounding the duration.
 *
 * @param range - Inclusive duration in seconds.
 * @param wordsPerSecond - Current speaking pace, stored to two decimal places.
 * @returns The first and last word counts the meter accepts.
 */
export function wordRange(range: DurationRange, wordsPerSecond: number) {
  const rate = scaledRate(wordsPerSecond);
  return {
    minimum: Math.ceil((range.minimum * rate) / WORD_SCALE),
    maximum: Math.floor((range.maximum * rate) / WORD_SCALE),
  };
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
      .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\s*\/?>/gi, ""),
  );
}

/** Reads a visual support as text, keeping the line breaks the script saved. */
export function supportTextOf(text: string): string {
  return plainTextOf(text.replaceAll("<br>", "\n"));
}

/**
 * A script's text as safe HTML for the page: the server already escapes it and leaves only `<em>` and `<br>`; any other
 * tag is stripped anyway.
 *
 * @param html the text Reloop sent.
 * @returns HTML with only `<em>` and `<br>`.
 */
export function scriptHtml(html: string | null | undefined): string {
  return String(html ?? "")
    .replace(/<(?!\/?em>|br>)[a-z!/?][^<>]*>/gi, "")
    .replace(/<\/?em>|<br>|[<>]/g, (token) => (token === "<" ? "&lt;" : token === ">" ? "&gt;" : token));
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
  /** Inside the inclusive range, or free duration. */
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
  let words = 0;
  const starts = lines.map((line) => {
    const start = spokenSeconds(words, wordsPerSecond);
    words += countSpokenWords(line);
    return start;
  });
  const range = durationRange(requestedSeconds);
  const seconds = spokenSeconds(words, wordsPerSecond);
  return {
    starts,
    words,
    seconds,
    close: !range || (seconds >= range.minimum && seconds <= range.maximum),
  };
}

/**
 * Measures one video per opening. The first video also sets the editor's line times.
 *
 * @param hooks - Chosen hook followed by the alternative rows, including any empty drafts.
 * @param sharedLines - Body and current closing, in spoken order.
 * @param wordsPerSecond - Current speaking rate.
 * @param requestedSeconds - Target length of the whole video.
 * @returns G1 followed by each filled alternative in the same order as the reader.
 */
export function measureVersions(
  hooks: readonly string[],
  sharedLines: readonly string[],
  wordsPerSecond: number,
  requestedSeconds: number,
): [ScriptMeasure, ...ScriptMeasure[]] {
  const [chosen = "", ...alternatives] = hooks;
  const measure = (hook: string) => measureScript([hook, ...sharedLines], wordsPerSecond, requestedSeconds);
  return [measure(chosen), ...alternatives.filter(Boolean).map(measure)];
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
 * Where a text splits into sentences: after «.», «!», «?» or «…» when another sentence follows (a capital letter, «¿», «¡» or
 * quotes): «Ej. 3» stays whole.
 */
export const SENTENCE_BREAK = /(?<=[.!?…])\s+(?=[¿¡«"A-ZÁÉÍÓÚÑ])/;
const sentencesOf = (text: string): string[] =>
  text
    .replace(/\s+/g, " ")
    .split(SENTENCE_BREAK)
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

/** What the person chose in the composer ("" for «Que Claude proponga»). */
export interface ScriptChoices {
  intent: string;
  shape: string;
}

/**
 * The decisions of a script as the request lists them: what the person chose in the page with its exact value, and what
 * was left in «Que Claude proponga» as «sin elegir». The production assistant fills in unspecified choices for the draft.
 */
const decisionLines = ({ intent, shape }: ScriptChoices): string =>
  [
    `Para qué es: ${isIntent(intent) ? `${SCRIPT_INTENTS[intent]} (intencion ${intent})` : "sin elegir"}`,
    `Formato: ${isShape(shape) ? `${SCRIPT_SHAPES[shape]} (forma ${shape})` : "sin elegir"}`,
  ].join("\n");

/** What a script is made from when it does not come from the composer's own idea: an idea of the Ideas page or an episode of a series. */
export type ScriptOrigin =
  | { kind: "idea"; id: string; title: string; draft?: string }
  | { kind: "episode"; id: string; title: string; seriesTitle: string };

/** The line of the request with the id of what the script comes from, so the script keeps it. */
const originLine = (origin: ScriptOrigin): string =>
  origin.kind === "idea"
    ? `Sale de la idea ${origin.id} de la página Ideas.${origin.draft ? `\nidea_draft: ${origin.draft}` : ""}`
    : `Sale del episodio ${origin.id} de la serie «${origin.seriesTitle}» de la página Series.`;

/**
 * The request for a new script: only what the person asked. How it is written and saved, Claude already has
 * (`TASKS["script"]` in `tools/production_jobs.py` and `preproduction.py --help`).
 *
 * @param seconds the length chosen ({@link FREE_DURATION} for none).
 * @param idea what the person wrote.
 * @param origin the idea or the episode it comes from.
 * @param choices what it is for and its format.
 * @returns the text.
 */
export function scriptRequest(
  seconds: number,
  idea: string,
  origin: ScriptOrigin | null = null,
  choices: ScriptChoices = { intent: "", shape: "" },
): string {
  const range = durationRange(seconds);
  const length = range ? `de ${range.label} (${seconds} de referencia)` : "de duración libre";
  return [
    isShortText(choices.shape)
      ? `Armame un reel de texto corto, sin voz, con esta idea: ${idea}`
      : `Armame un guion ${length} con esta idea: ${idea}`,
    decisionLines(choices),
    ...(origin ? [originLine(origin)] : []),
  ].join("\n\n");
}

/** «Otra versión»: the same idea, another hook, order and examples (the script goes with the request). */
export const anotherVersionRequest = (titleHtml: string | undefined): string =>
  `Escribí otra versión de mi guion «${plainTextOf(titleHtml)}»: otro gancho, otro orden y otros ejemplos, con la misma idea.`;

/** «Pedirle otro a Claude», under the hooks: an extra hook for Trial Reels. */
export const extraHookRequest = (titleHtml: string | undefined): string =>
  `Escribí otro gancho para mi guion «${plainTextOf(titleHtml)}».`;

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
