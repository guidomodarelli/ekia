/**
 * Guiones' text rules, without the page: counting words, how long the script takes at the person's rate, what an edited
 * line saves, what «Copiar guion» copies, the requests copied for Claude and the short dates of the list.
 */

import { countWords, isShortText, MAX_SHORT_TEXT_SECONDS } from "../../../server/storage/short-text.ts";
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
    words += countWords(line);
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

/** What the person chose in the composer ("" for «Que Claude proponga»). */
export interface ScriptChoices {
  intent: string;
  shape: string;
}

/** The intention, the format and the request type a script has (what «Otra versión» keeps). */
export interface ScriptDecisions {
  intencion: string;
  forma: string;
  pedido: string;
}

/**
 * What the request says once about everything still open: the person chooses with Claude's help (it shows the options,
 * recommends one and why, and waits), the questions come in two rounds at most (first what is it for and the format,
 * whatever is missing; then the hook and the request at the end), and what was chosen is not asked again.
 */
const HOW_TO_CHOOSE =
  "Lo que dice «sin elegir» lo elijo con vos. Mostrame las opciones completas, marcá cuál recomendás y por qué en una línea, y esperá mi respuesta. " +
  "Juntá las preguntas en dos tandas como máximo: primero para qué es y el formato (lo que falte), después el gancho y el pedido. " +
  "Lo ya elegido no me lo vuelvas a preguntar. " +
  "No escribas el guion hasta que yo haya elegido. Si te digo «elegí vos», usá lo que recomendás y decime qué elegiste.";

/**
 * What every request that writes shots or what to prepare says: recording has to be easy for one person with little
 * time. The props are born in the shots, so the requests for a script, another version and another hook carry it too.
 */
export const EASY_TO_RECORD =
  "Que sea simple de grabar: pocas cosas y que ya tenga a mano (el celu, la compu, papel y lapicera), sin conseguir, comprar ni armar nada.";

/** What a short text reel is made of: nothing about speaking or its length in the voice applies. */
const SHORT_TEXT_GUIDANCE =
  `Es un reel sin voz: una o dos frases en pantalla sobre una toma mía, que se lean enteras en menos de ${MAX_SHORT_TEXT_SECONDS} segundos. ` +
  'El gancho es la primera frase y en "lineas" va la segunda, si hace falta. El desarrollo completo va en "descripcion", el texto de la publicación, y ahí también va el pedido. ' +
  "No inventes experiencias, datos ni resultados míos. " +
  EASY_TO_RECORD;

/** Shared direction for a new script, a rewrite and a new opening for the same body. */
const scriptGuidance = (seconds: number, shape = "") =>
  isShortText(shape)
    ? SHORT_TEXT_GUIDANCE
    : "Partí del contenido, de un ejemplo concreto y del público. Adaptá las referencias sin copiarlas ni prometer más de lo que muestra el cuerpo. " +
      "Guardá cada gancho completo bajo su número (G1, G2 o G3). Pueden durar distinto y tener varias frases. Las variantes comparten cuerpo y cierre. " +
      (seconds === FREE_DURATION
        ? "Dejá que el contenido marque la duración sin fijar palabras ni segundos por frase. "
        : `Guardá ${seconds} en "segundos" como referencia. No rellenes ni recortes para llegar a ese número. ` +
          "Si te indico otro límite, respetalo aunque quede fuera del rango. No fijes palabras ni segundos por frase. ") +
      "Si hay pedido, cerrá con una sola acción. " +
      EASY_TO_RECORD;

/**
 * The decisions of a script as the request lists them: what the person chose in the page goes as decided, with the exact
 * value that goes in guion.json; what was left in «Que Claude proponga» and what the page does not ask (the hook's
 * type and the request at the end) go as «sin elegir», for the chat.
 */
function decisionLines({ intent, shape }: ScriptChoices): string {
  return [
    isIntent(intent)
      ? `Para qué es: ${SCRIPT_INTENTS[intent]} ("intencion": "${intent}")`
      : 'Para qué es: sin elegir (su valor va en "intencion"; son educar, inspirar, entretener o vender)',
    isShape(shape)
      ? `Formato: ${SCRIPT_SHAPES[shape]} ("forma": "${shape}")`
      : 'Formato: sin elegir (su valor va en "forma")',
    "Gancho: sin elegir",
    'Pedido del final: sin elegir (su valor va en "pedido" → "tipo"; el cierre lo cumple)',
  ].join("\n");
}

/** What a script is made from when it does not come from the composer's own idea: an idea of the Ideas page or an episode of a series. */
export type ScriptOrigin =
  { kind: "idea"; id: string; title: string } | { kind: "episode"; id: string; title: string; seriesTitle: string };

/** The line of the request that makes Claude save the script with the id of what it comes from. */
function originLine(origin: ScriptOrigin): string {
  return origin.kind === "idea"
    ? `Sale de la idea ${origin.id} de la página Ideas: poné "idea_id": "${origin.id}" en el guion.json.`
    : `Sale del episodio ${origin.id} de la serie «${origin.seriesTitle}» de la página Series: poné "episodio_id": "${origin.id}" en el guion.json.`;
}

/** The request copied for Claude's chat from the idea (`preproduccion` skill). */
export const scriptRequest = (
  seconds: number,
  idea: string,
  origin: ScriptOrigin | null = null,
  choices: ScriptChoices = { intent: "", shape: "" },
): string =>
  [
    isShortText(choices.shape)
      ? `Armame un reel de texto corto, sin voz, con esta idea: ${idea}`
      : `Armame un guion de ${durationRange(seconds)?.label ?? "duración libre"} con esta idea: ${idea}`,
    decisionLines(choices),
    `${HOW_TO_CHOOSE} ${scriptGuidance(seconds, choices.shape)}`,
    ...(origin ? [originLine(origin)] : []),
  ].join("\n\n");

/** «Otra versión»: the same idea, another hook, order and examples, with the same intention, format and request. */
export const anotherVersionRequest = (
  titleHtml: string | undefined,
  seconds: number,
  kept?: ScriptDecisions,
): string => {
  const decisions = kept
    ? [
        kept.intencion ? `"intencion": "${kept.intencion}"` : "",
        kept.forma ? `"forma": "${kept.forma}"` : "",
        kept.pedido ? `"pedido": {"tipo": "${kept.pedido}", …}` : "",
      ].filter(Boolean)
    : [];
  const duration = isShortText(kept?.forma)
    ? "texto corto, sin voz"
    : (durationRange(seconds)?.label ?? "duración libre");
  return (
    `Escribí otra versión de mi guion "${plainTextOf(titleHtml)}" (${duration}): otro gancho, otro orden y otros ejemplos, con la misma idea.` +
    (decisions.length ? ` Mantené lo que ya tiene: ${decisions.join(", ")}.` : "") +
    ` ${scriptGuidance(seconds, kept?.forma)}`
  );
};

/** «Con Claude», under the hooks: an extra hook for Trial Reels (`preproduction.py hook`). */
export const extraHookRequest = (titleHtml: string | undefined, seconds = FREE_DURATION, shape = ""): string => {
  const range = durationRange(seconds);
  return (
    `Escribí otro gancho para mi guion "${plainTextOf(titleHtml)}". ` +
    (range && !isShortText(shape) ? `El rango de ${range.label} es para el video completo. ` : "") +
    scriptGuidance(seconds, shape)
  );
};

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
