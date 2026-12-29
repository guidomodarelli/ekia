/**
 * What somebody expected of a cut before its numbers were known, and which version of the script that cut is.
 *
 * It is written once: a later edit of the script, another forecast or the results never change it. One written when
 * the numbers were already there says so (`retrospective`), because it cannot be a prediction any more. So does one
 * followed by numbers that somebody had read before it.
 */
import type { VerdictDecision } from "./script-verdicts.ts";

export const forecastLimits = { hypothesis: 600, detail: 600, reason: 600, quote: 300 } as const;

/** Optional notes from the person evaluating this cut, separate from the script's independent verdict. */
export const forecastFields = [
  { key: "audience", label: "Público", hint: "¿A quién le sirve?" },
  { key: "plannedFirstFrame", label: "Primer fotograma previsto", hint: "¿Qué se ve al empezar?" },
  { key: "mechanism", label: "Mecanismo del gancho", hint: "¿Qué hace que alguien se quede?" },
  { key: "promise", label: "Promesa", hint: "¿Qué espera conseguir?" },
  { key: "demonstration", label: "Demostración", hint: "¿Cómo se comprueba lo prometido?" },
  { key: "narrative", label: "Narrativa", hint: "¿Cómo avanza la historia?" },
  { key: "judgment", label: "Valoración previa", hint: "¿Qué funciona y qué cambiarías?" },
] as const;

export type ForecastNotes = Partial<Record<(typeof forecastFields)[number]["key"], string>>;

/** Where it may lose people: why, and the phrase when it is one. */
export interface ForecastRisk {
  reason: string;
  quote?: string;
}

/** The version of the script as it was that day. */
export interface ForecastVersion {
  script: string;
  /** The revision of its history. */
  revision: number;
  /** 1 is the opening of the script, then the extra ones in their order. */
  opening: number;
  /** The id of the version (`comun/script-verdicts.ts`): the same words and shots give the same one. */
  version: string;
  title: string;
  /** The idea it tells. */
  topic: string;
  hook: string;
  /** What kind of hook it is, when somebody said so. */
  angle?: string;
  lines: string[];
  closing: string;
  intent: string;
  format: string;
  request: string;
  /** For a keyword request, the word to comment and what the viewer receives. */
  keyword?: string;
  offer?: string;
  /** How long it was meant to last, in seconds. 0 when nobody asked for a length. */
  planned: number;
}

export interface Forecast extends ForecastVersion, ForecastNotes {
  /** The words per second its phrases were timed with. Measuring the voice again does not move what was estimated. */
  pace: number;
  id: string;
  at: string;
  retrospective: boolean;
  hypothesis: string;
  risk?: ForecastRisk;
  /** What the independent reading said of this exact version, or null when nobody had read it. */
  reading: { decision: VerdictDecision; score: number | null; at: string } | null;
  /** The file that was uploaded, to tell it from another cut of the same words. */
  file: { etag: string; bytes: number; seconds?: number };
  /** The opening that is heard in that file, or null when its transcript does not say only one. */
  heard: number | null;
}

/** What the page or the kit sends. Without `opening`, it is the one heard in the video. */
export interface ForecastRequest extends ForecastNotes {
  script: string;
  editado_base: number;
  opening?: number;
  hypothesis: string;
  risk?: ForecastRisk;
  /** Whether whoever writes it already saw how it did. Needed until Reloop has its numbers. */
  seen?: boolean;
}

/** The forecasts of a video, the last one first. Its numbers are never here. */
export interface Forecasts {
  history: Forecast[];
  published: boolean;
  /** Reloop already has its numbers, or a screenshot of them. */
  known: boolean;
}

/** A cut of a script, for the script's own page. */
export interface ScriptCut {
  vid: string;
  title: string;
  opening: number;
  /** The script says the same now as when this cut was made. */
  current: boolean;
  heard: number | null;
  published: boolean;
  retrospective: boolean;
  at: string;
}

const wordsOf = (text: string) =>
  text
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, " ")
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * The only opening said whole at the start of a transcript, from 1, or null. Two that fit, or one right after another
 * as in the raw takes, do not tell which one was published.
 */
export function heardOpening(transcript: string | undefined, hooks: readonly string[]): number | null {
  const spoken = wordsOf(transcript ?? "");
  const saysAt = (words: readonly string[], from: number) =>
    words.length > 0 && words.every((word, index) => spoken[from + index] === word);
  const openings = hooks.map(wordsOf);
  const matches = openings.flatMap((words, index) => (saysAt(words, 0) ? [index] : []));
  const [found] = matches;
  if (found === undefined || matches.length > 1) return null;
  const { length } = openings[found]!;
  return openings.some((words) => saysAt(words, length)) ? null : found + 1;
}
