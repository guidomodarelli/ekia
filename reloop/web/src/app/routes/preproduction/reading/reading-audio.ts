/**
 * «Leer mientras grabo»'s sound: the computer's Spanish voices (Latin American preferred) that read each sentence, and
 * three very soft sounds made right here: a chime (good), a «bu-bum» (a part is missing) and a chord (finished). The
 * speech APIs are not in every browser: each use checks for them first.
 */

/** The speaking speed of the voice. */
export const VOICE_RATE = 1.02;

/** The computer's Spanish voices. */
export function spanishVoices(): SpeechSynthesisVoice[] {
  if (!("speechSynthesis" in window)) return [];
  return speechSynthesis.getVoices().filter((voice) => /^es([-_]|$)/i.test(voice.lang));
}

/**
 * The voice that reads: the one the person chose, else Argentina's, Google's Latin American one, Paulina, any Latin
 * American one, or any Spanish one.
 *
 * @param chosenName the name the person chose ("" for none).
 * @param voices the Spanish ones to choose from.
 * @returns the voice, or null when there is none.
 */
export function chosenVoice<Voice extends { name: string; lang: string }>(
  chosenName: string,
  voices: readonly Voice[],
): Voice | null {
  const preferences: ((voice: Voice) => boolean)[] = [
    (voice) => voice.name === chosenName,
    (voice) => /AR$/i.test(voice.lang),
    (voice) => /google/i.test(voice.name) && /(US|419)$/i.test(voice.lang),
    (voice) => /paulina/i.test(voice.name),
    (voice) => /(419|US|MX)$/i.test(voice.lang),
    () => true,
  ];
  for (const preference of preferences) {
    const voice = voices.find(preference);
    if (voice) return voice;
  }
  return null;
}

/**
 * An utterance in the chosen voice (or es-AR when there is none).
 *
 * @param text what to say.
 * @param chosenName the voice the person chose.
 * @returns the utterance, ready for `speechSynthesis.speak`.
 */
export function utteranceFor(text: string, chosenName: string): SpeechSynthesisUtterance {
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = chosenVoice(chosenName, spanishVoices());
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else utterance.lang = "es-AR";
  utterance.rate = VOICE_RATE;
  return utterance;
}

/** Stops whatever the voice is saying. */
export function stopVoice(): void {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

/** The three sounds. */
export type ReadingSound = "bien" | "mal" | "fin";

let audioContext: AudioContext | null = null;

/** The sounds' audio context, created on the first tap (browsers only allow sound after one) and resumed. */
export function wakeAudio(): AudioContext | null {
  const Context =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  audioContext ??= new Context();
  if (audioContext.state === "suspended")
    void audioContext.resume().catch((resumeError: unknown) => console.warn("reading-audio:wakeAudio", resumeError));
  return audioContext;
}

/**
 * Plays one of the sounds.
 *
 * @param kind which one.
 */
export function playSound(kind: ReadingSound): void {
  const context = wakeAudio();
  if (!context) return;
  const start = context.currentTime + 0.02;
  const note = (frequency: number, at: number, duration: number, volume: number, waveform: OscillatorType = "sine") => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = waveform;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.05);
  };
  if (kind === "bien") {
    note(1318.5, start, 1.2, 0.05);
    note(2637, start, 0.5, 0.01);
    note(1975.5, start + 0.12, 1.3, 0.04);
  } else if (kind === "mal") {
    note(220, start, 0.14, 0.07, "triangle");
    note(174.6, start + 0.16, 0.24, 0.07, "triangle");
  } else [1046.5, 1318.5, 1568, 2093].forEach((frequency, index) => note(frequency, start + index * 0.11, 1.3, 0.03));
}

/**
 * The browser's speech recognition (only the members used here). Its events: `result` ({@link SpeechResultEvent}),
 * `error` ({@link SpeechErrorEvent}) and `end`.
 */
export interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  abort(): void;
}

/** What the recognizer heard so far in this session. */
export type SpeechResultEvent = Event & { results: ArrayLike<ArrayLike<{ transcript: string }>> };
/** Why the recognizer stopped (`not-allowed`, `network`, `audio-capture`…). */
export type SpeechErrorEvent = Event & { error: string };

/** Chrome's (and Safari's `webkit`) speech recognition, or null where there is none (Firefox). */
export function speechRecognition(): (new () => SpeechRecognitionLike) | null {
  const globals = window as unknown as Record<string, unknown>;
  return (
    ((globals["SpeechRecognition"] ?? globals["webkitSpeechRecognition"]) as
      (new () => SpeechRecognitionLike) | undefined) ?? null
  );
}
