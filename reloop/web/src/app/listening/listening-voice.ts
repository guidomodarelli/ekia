/** Which voice reads, how fast and with which pauses, and what the person has to know about it. */
import { countWords } from "../../server/storage/short-text.ts";
import { readPreference, savePreference } from "../lib/preferences.ts";
import { PREPRODUCTION_STORAGE_KEYS } from "../routes/preproduction/preproduction-constants.ts";
import { chosenVoice } from "../routes/preproduction/reading/reading-audio.ts";
import { DEFAULT_SPEECH_RATE } from "../routes/preproduction/script-text.ts";
import type { VoiceSettings } from "./listening-player.ts";
import type { DeviceVoice, VoicesView } from "./voice-engine.ts";

/** Around the person's own pace. */
export const SPEEDS = [
  { value: "0.8", label: "Más lenta" },
  { value: "1", label: "A tu ritmo" },
  { value: "1.2", label: "Más rápida" },
] as const;
/** Between two phrases, in seconds. */
export const PAUSES = [
  { value: "0.15", label: "Cortas" },
  { value: "0.3", label: "Normales" },
  { value: "0.6", label: "Largas" },
] as const;
const USUAL_PAUSE = 0.3;
/** The measured pace already breathes between phrases. This is how many words usually go from one breath to the next. */
const WORDS_PER_PHRASE = 10;
/** The limits where a voice is still understood. */
const SLOWEST = 0.5;
const FASTEST = 2;

export interface ListeningSettings {
  voiceName: string;
  speed: string;
  pause: string;
}

/** What is on screen until the person changes it, the same wherever they listen. */
let settings: ListeningSettings | null = null;
const listeners = new Set<() => void>();

const known = (options: readonly { value: string }[], saved: string | null, usual: string) =>
  options.some(({ value }) => value === saved) ? saved! : usual;

const readSettings = (): ListeningSettings => ({
  voiceName: readPreference(PREPRODUCTION_STORAGE_KEYS.readingVoiceName) ?? "",
  speed: known(SPEEDS, readPreference(PREPRODUCTION_STORAGE_KEYS.listeningSpeed), "1"),
  pause: known(PAUSES, readPreference(PREPRODUCTION_STORAGE_KEYS.listeningPause), String(USUAL_PAUSE)),
});

export const listeningSettings = {
  view: () => (settings ??= readSettings()),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  change: (change: Partial<ListeningSettings>) => {
    settings = { ...listeningSettings.view(), ...change };
    if (change.voiceName !== undefined)
      savePreference(PREPRODUCTION_STORAGE_KEYS.readingVoiceName, change.voiceName || null);
    if (change.speed) savePreference(PREPRODUCTION_STORAGE_KEYS.listeningSpeed, change.speed);
    if (change.pause) savePreference(PREPRODUCTION_STORAGE_KEYS.listeningPause, change.pause);
    for (const listener of listeners) listener();
  },
};

/** Words per second of each voice at its normal speed, as they were heard on this device. */
function voicePaces(): Record<string, number> {
  const saved = readPreference(PREPRODUCTION_STORAGE_KEYS.listeningVoicePaces);
  if (!saved) return {};
  try {
    return JSON.parse(saved) as Record<string, number>;
  } catch (parseError) {
    console.warn("listening-voice:voicePaces lo guardado no es JSON", parseError);
    return {};
  }
}

/** What was known when the page opened: two openings heard one after the other go at the same speed. */
let knownPaces: Record<string, number> | null = null;

function voicePaceOf(name: string): number {
  knownPaces ??= voicePaces();
  const pace = knownPaces[name];
  return typeof pace === "number" && pace > 0 ? pace : DEFAULT_SPEECH_RATE;
}

/** Remembers how fast a voice is, for the next time the page opens. */
export const rememberVoicePace = (name: string, wordsPerSecond: number): void =>
  savePreference(
    PREPRODUCTION_STORAGE_KEYS.listeningVoicePaces,
    JSON.stringify({ ...voicePaces(), [name]: Number(wordsPerSecond.toFixed(2)) }),
  );

/** Words per second while a phrase is said, without the breath after it. */
const paceInsidePhrase = (wordsPerSecond: number, speed: number) =>
  (WORDS_PER_PHRASE / Math.max(WORDS_PER_PHRASE / wordsPerSecond - USUAL_PAUSE, 1)) * speed;

/** The speed the voice needs to say the script at the pace of the person. */
export const rateFor = (wordsPerSecond: number, speed: number, voicePace: number): number =>
  Math.min(FASTEST, Math.max(SLOWEST, paceInsidePhrase(wordsPerSecond, speed) / voicePace));

/** How long some phrases should take. It is an estimate: only listening says the real time. */
export function estimatedSeconds(phrases: readonly { text: string }[], wordsPerSecond: number): number {
  const { speed, pause } = listeningSettings.view();
  const words = phrases.reduce((total, { text }) => total + countWords(text), 0);
  return words / paceInsidePhrase(wordsPerSecond, Number(speed)) + Number(pause) * Math.max(0, phrases.length - 1);
}

const regionOf = (lang: string) => lang.split("-").at(1)?.toUpperCase() ?? "";
/** Where people speak Rioplatense Spanish. */
const RIOPLATENSE = new Set(["AR", "UY"]);
const regionNames = new Intl.DisplayNames(["es-AR"], { type: "region" });

/** «Paulina, de México». */
export function voiceLabel({ name, lang }: DeviceVoice): string {
  const region = regionOf(lang);
  if (!/^([A-Z]{2}|\d{3})$/.test(region)) return `${name}, español sin región`;
  return `${name}, de ${regionNames.of(region)}`;
}

/** The voice that reads: the chosen one, or the nearest to Argentina. */
export const voiceFor = (voices: readonly DeviceVoice[], chosenName: string): DeviceVoice | null =>
  chosenVoice(chosenName, voices);

/** How the voice reads for someone who says that many words per second, or null when there is no voice. */
export function voiceSettings(view: VoicesView, wordsPerSecond: number): VoiceSettings | null {
  const { voiceName, speed, pause } = listeningSettings.view();
  const voice = voiceFor(view.voices, voiceName);
  if (!voice) return null;
  const voicePace = voicePaceOf(voice.name);
  return { voice, voicePace, rate: rateFor(wordsPerSecond, Number(speed), voicePace), pause: Number(pause) };
}

/** What the person has to know about the voice. A `warning` changes how much what they hear can be trusted. */
export function voiceNotice(view: VoicesView, voice: DeviceVoice | null): { text: string; warning: boolean } {
  if (voice) {
    if (RIOPLATENSE.has(regionOf(voice.lang)))
      return { text: `Voz de prueba de este dispositivo: ${voiceLabel(voice)}.`, warning: false };
    const others = view.voices.some(({ lang }) => RIOPLATENSE.has(regionOf(lang)));
    return {
      text: `${others ? "" : "Este dispositivo no tiene una voz rioplatense. "}Voz de prueba: ${voiceLabel(voice)}. El acento y la melodía no son los tuyos.`,
      warning: true,
    };
  }
  if (view.searching) return { text: "Buscando las voces de este dispositivo…", warning: false };
  return {
    text: view.onlineOnly
      ? "Las voces en español de este navegador mandan el texto a internet y acá no se usan. Sumá una voz en español en los ajustes del sistema y volvé a abrir Reloop."
      : "Este dispositivo no tiene una voz en español. Sumala en los ajustes del sistema y volvé a abrir Reloop.",
    warning: true,
  };
}
