/** Feedback sounds and speech recognition for «Leer mientras grabo». */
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
