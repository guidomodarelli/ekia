/**
 * The engine of «Leer mientras grabo», without React: it says each sentence (the computer's voice), listens to the
 * person (Chrome's speech recognition), lights up the words already said, and moves on when the sentence is complete
 * or asks for it again when a part is missing. It keeps everything the reader shows in one {@link ReadingView} that
 * changes as a whole (the component reads it with `useSyncExternalStore`), and its timers and the recognition in its
 * own closure, read right after they change.
 *
 * The reader (reading-mode.tsx) adds what depends on the page: the browser's history, full screen and closing.
 */
import { savePreference } from "../../../lib/preferences.ts";
import { PREPRODUCTION_STORAGE_KEYS } from "../preproduction-constants.ts";
import { countWords } from "../script-text.ts";
import {
  playSound,
  speechRecognition,
  stopVoice,
  utteranceFor,
  wakeAudio,
  type ReadingSound,
  type SpeechErrorEvent,
  type SpeechRecognitionLike,
  type SpeechResultEvent,
} from "./reading-audio.ts";
import {
  alignWords,
  normalizeWord,
  sentenceWords,
  speakableText,
  type Alignment,
  type ReadingSentence,
} from "./reading-match.ts";

/** How it works, one step at a time. */
export const TUTORIAL_STEPS = [
  "Poné la compu al costado de la cámara, con el volumen bajo, y arrancá a grabar con el teléfono.",
  "Reloop te dice una frase y vos la repetís mirando a cámara. Mientras hablás, se iluminan las palabras que ya dijiste.",
  "Si la dijiste completa, en un segundo suena una campanita y pasa a la que sigue. Si faltó una parte, suena un aviso y la volvés a decir.",
];
/** What the browser keeps once the steps were seen. */
export const SEEN_TUTORIAL = "visto";

/** Timings, in ms. */
const SILENCE_BEFORE_CHIME_MS = 1000;
const PAUSE_BEFORE_INCOMPLETE_MS = 1900;
const NEXT_SENTENCE_MS = 1000;
const LISTEN_AGAIN_AFTER_MISS_MS = 1300;
const READ_AGAIN_IF_SILENT_MS = 4000;
const AFTER_VOICE_MS = 250;
const VOICE_START_DELAY_MS = 60;
/** In case Chrome does not say the voice finished: a fixed part and a part per word. */
const VOICE_TIMEOUT_BASE_MS = 3000;
const VOICE_TIMEOUT_PER_WORD_MS = 650;
const RESTART_LISTENING_MS = 120;
const RESTART_AFTER_NETWORK_ERROR_MS = 2000;
const NETWORK_ERROR_WINDOW_MS = 3000;
/** How much of what was heard is shown. */
const HEARD_TAIL_CHARACTERS = 140;
const MISSING_PART = "Faltó una parte: decila de nuevo, completa";

type Phase = "" | "lee" | "oye" | "bien" | "mal" | "fin";
/** The footer's status: reading out loud, listening, good, a part missing (or nothing). */
export type ReadingStatusKind = "" | "lee" | "oye" | "bien" | "mal";

/** The person's choices, as the browser kept them. */
export interface ReadingPreferences {
  tutorialStep: number;
  voiceOn: boolean;
  soundsOn: boolean;
  voiceName: string;
}

/** Everything the reader shows. */
export interface ReadingView extends ReadingPreferences {
  /** «Empezar» was pressed (the sentences are on screen) until it goes back to the start. */
  reading: boolean;
  finished: boolean;
  /** The sentence on screen (`sentences.length` once finished). */
  current: number;
  status: { kind: ReadingStatusKind; text: string };
  alignment: Alignment | null;
  missing: Set<number> | null;
  sentenceOk: boolean;
  heard: string;
  doneCount: number;
  recordedNow: boolean;
  /** Whether it was already recorded when the reading ended (then there is nothing to mark). */
  recordedAtEnd: boolean;
  marking: boolean;
}

/** What the engine needs from the reader. */
export interface ReadingEngineOptions {
  sentences: readonly ReadingSentence[];
  preferences: ReadingPreferences;
  /** Whether the script was already recorded when the reader opened (then {@link ReadingEngine.setRecorded}). */
  recorded: boolean;
  /** The reading started: «back» should return to «Empezar». */
  onReadingStarted: () => void;
}

/** The engine the reader drives. */
export interface ReadingEngine {
  view: () => ReadingView;
  subscribe: (listener: () => void) => () => void;
  isOn: () => boolean;
  startReading: () => void;
  stopReading: () => void;
  backToStart: () => void;
  goToTutorialStep: (step: number) => void;
  previousSentence: () => void;
  nextSentence: () => void;
  /** «Repetir la frase» (from the end, it starts again). */
  repeat: () => void;
  startAgain: () => void;
  toggleVoice: () => void;
  toggleSounds: () => void;
  chooseVoice: (name: string) => void;
  testVoice: () => void;
  /** Whether the script is recorded now (the page may change it while the reader is open). */
  setRecorded: (recorded: boolean) => void;
  /**
   * «Marcar como grabado» at the end.
   *
   * @param mark marks it recorded and answers whether it is now.
   */
  markRecorded: (mark: () => Promise<boolean>) => Promise<void>;
  /** Space, ← and →, and Enter on the steps; `true` when the key was the reader's. */
  handleKey: (event: KeyboardEvent) => boolean;
}

/**
 * Creates the engine (stopped, at the tutorial step the person was at).
 *
 * @param options the sentences, the preferences and what the reader does around it.
 * @returns the engine.
 */
export function createReadingEngine(options: ReadingEngineOptions): ReadingEngine {
  const { sentences } = options;
  const hasRecognition = !!speechRecognition();
  let view: ReadingView = {
    ...options.preferences,
    reading: false,
    finished: false,
    current: 0,
    status: { kind: "", text: "" },
    alignment: null,
    missing: null,
    sentenceOk: false,
    heard: "",
    doneCount: 0,
    recordedNow: false,
    recordedAtEnd: false,
    marking: false,
  };
  const listeners = new Set<() => void>();
  const update = (change: Partial<ReadingView>): void => {
    view = { ...view, ...change };
    for (const listener of listeners) listener();
  };

  let on = false;
  let phase: Phase = "";
  let index = 0;
  let expected: string[] = [];
  let attempt = 0;
  let recognition: SpeechRecognitionLike | null = null;
  let utterance: SpeechSynthesisUtterance | null = null;
  let accumulated = "";
  let session = "";
  let spoke = false;
  let statusWasMiss = false;
  let networkErrorAt = 0;
  let done = new Set<number>();
  let wakeLock: WakeLockSentinel | null = null;
  let recorded = options.recorded;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const setTimer = (name: string, run: () => void, delayMs: number) => {
    clearTimeout(timers.get(name));
    timers.set(name, setTimeout(run, delayMs));
  };
  const clearTimer = (name: string) => clearTimeout(timers.get(name));
  const clearTimers = () => {
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
  };
  const sound = (kind: ReadingSound) => {
    if (view.soundsOn) playSound(kind);
  };
  const showStatus = (kind: ReadingStatusKind, text: string): void => update({ status: { kind, text } });

  function stopListening(): void {
    attempt++;
    const current = recognition;
    recognition = null;
    current?.abort();
  }
  function stopSpeaking(): void {
    utterance = null;
    stopVoice();
  }

  function goToSentence(target: number): void {
    if (target >= sentences.length && phase === "fin") return;
    clearTimers();
    stopListening();
    stopSpeaking();
    if (target >= sentences.length) return finishReading();
    index = Math.max(0, target);
    phase = "";
    expected = sentenceWords(sentences[index]!.html).expected;
    update({ current: index, heard: "" });
    readSentence();
  }

  function readSentence(): void {
    clearTimers();
    stopListening();
    stopSpeaking();
    if (!on || phase === "fin") return;
    const sentence = sentences[index];
    if (!sentence) return;
    update({ alignment: null, missing: null, sentenceOk: false });
    if (!view.voiceOn || !("speechSynthesis" in window)) return listen();
    phase = "lee";
    showStatus("lee", "Escuchá…");
    const spoken = utteranceFor(speakableText(sentence.html), view.voiceName);
    utterance = spoken;
    const onSpoken = () => {
      if (utterance !== spoken || phase !== "lee") return;
      phase = "";
      setTimer("after-voice", listen, AFTER_VOICE_MS);
    };
    spoken.addEventListener("end", onSpoken);
    spoken.addEventListener("error", onSpoken);
    setTimer("voice-timeout", onSpoken, VOICE_TIMEOUT_BASE_MS + countWords(sentence.html) * VOICE_TIMEOUT_PER_WORD_MS);
    setTimeout(() => {
      if (utterance === spoken && phase === "lee") speechSynthesis.speak(spoken);
    }, VOICE_START_DELAY_MS);
  }

  function listen(): void {
    if (!on) return;
    clearTimers();
    stopListening();
    phase = "oye";
    accumulated = "";
    session = "";
    spoke = false;
    update({ alignment: null, missing: null, heard: "" });
    if (!hasRecognition) return showStatus("oye", "Decila y pasá con →");
    showStatus("oye", "Tu turno");
    startListening();
  }

  function startListening(): void {
    const Recognition = speechRecognition();
    if (!Recognition) return;
    const listening = new Recognition();
    const thisAttempt = ++attempt;
    listening.lang = "es-AR";
    listening.continuous = true;
    listening.interimResults = true;
    listening.maxAlternatives = 1;
    listening.addEventListener("result", (event) => {
      if (thisAttempt !== attempt) return;
      let text = "";
      const { results } = event as SpeechResultEvent;
      for (let result = 0; result < results.length; result++) text += ` ${results[result]![0]!.transcript}`;
      session = text;
      onHeard(`${accumulated} ${text}`.trim());
    });
    listening.addEventListener("error", (errorEvent) => {
      if (thisAttempt !== attempt) return;
      const event = errorEvent as SpeechErrorEvent;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        phase = "";
        showStatus(
          "mal",
          "Chrome no nos deja usar el micrófono: tocá el candado al lado de la dirección → Micrófono → Permitir, y después «Repetir la frase».",
        );
      } else if (event.error === "network") {
        networkErrorAt = Date.now();
        showStatus("mal", "Sin internet: Chrome necesita conexión para escucharte.");
      } else if (event.error === "audio-capture") {
        phase = "";
        showStatus("mal", "No encontramos el micrófono de la compu.");
      }
    });
    listening.addEventListener("end", () => {
      // Chrome stops by itself every so often: keep listening
      if (thisAttempt !== attempt || phase !== "oye") return;
      accumulated = `${accumulated} ${session}`.trim();
      session = "";
      const delay =
        Date.now() - networkErrorAt < NETWORK_ERROR_WINDOW_MS ? RESTART_AFTER_NETWORK_ERROR_MS : RESTART_LISTENING_MS;
      setTimer(
        "listen-again",
        () => {
          if (thisAttempt !== attempt || phase !== "oye") return;
          try {
            listening.start();
          } catch (restartError) {
            console.warn(
              "reading-engine:startListening el reconocimiento no volvió a arrancar, uso uno nuevo",
              restartError,
            );
            startListening();
          }
        },
        delay,
      );
    });
    recognition = listening;
    try {
      listening.start();
    } catch (startError) {
      console.warn("reading-engine:startListening el reconocimiento no arrancó", startError);
    }
  }

  function onHeard(text: string): void {
    if (phase !== "oye") return;
    const heard = text.split(/\s+/).map(normalizeWord).filter(Boolean);
    if (!heard.length) return;
    spoke = true;
    const result = alignWords(expected, heard);
    update({
      alignment: result,
      heard: `Te escucho: «${text.length > HEARD_TAIL_CHARACTERS ? `…${text.slice(-HEARD_TAIL_CHARACTERS)}` : text}»`,
    });
    if (statusWasMiss) {
      statusWasMiss = false;
      showStatus("oye", "Tu turno");
    }
    clearTimer("good");
    clearTimer("miss");
    clearTimer("read-again");
    if (result.complete) setTimer("good", onCorrect, SILENCE_BEFORE_CHIME_MS);
    else setTimer("miss", () => onIncomplete(result), PAUSE_BEFORE_INCOMPLETE_MS);
  }

  function onCorrect(): void {
    if (phase !== "oye") return;
    phase = "bien";
    stopListening();
    sound("bien");
    showStatus("bien", "¡Bien!");
    done.add(index);
    update({ doneCount: done.size, sentenceOk: true });
    setTimer("next", () => goToSentence(index + 1), NEXT_SENTENCE_MS);
  }

  function onIncomplete(result: Alignment): void {
    if (phase !== "oye") return;
    phase = "mal";
    stopListening();
    sound("mal");
    showStatus("mal", MISSING_PART);
    update({
      missing: new Set(
        expected.map((_, word) => word).filter((word) => word >= result.index || result.skipped.has(word)),
      ),
    });
    setTimer(
      "listen-after-miss",
      () => {
        if (phase !== "mal") return;
        listen();
        showStatus("mal", MISSING_PART);
        statusWasMiss = true;
        // if the person does not start, it says the sentence again
        setTimer(
          "read-again",
          () => {
            if (phase === "oye" && !spoke && view.voiceOn) readSentence();
          },
          READ_AGAIN_IF_SILENT_MS,
        );
      },
      LISTEN_AGAIN_AFTER_MISS_MS,
    );
  }

  function finishReading(): void {
    clearTimers();
    stopListening();
    stopSpeaking();
    phase = "fin";
    index = sentences.length;
    sound("fin");
    update({
      current: sentences.length,
      status: { kind: "bien", text: "Terminaste" },
      recordedAtEnd: recorded,
      recordedNow: false,
      finished: true,
    });
  }

  function requestWakeLock(): void {
    if (!("wakeLock" in navigator)) return;
    navigator.wakeLock
      .request("screen")
      .then((lock) => {
        if (on) wakeLock = lock;
        else void lock.release();
      })
      .catch((lockError: unknown) =>
        console.warn("reading-engine: la pantalla se puede apagar (sin wake lock)", lockError),
      );
  }

  function stopReading(): void {
    on = false;
    phase = "";
    clearTimers();
    stopListening();
    stopSpeaking();
    void wakeLock?.release().catch((releaseError: unknown) => console.warn("reading-engine:wakeLock", releaseError));
    wakeLock = null;
  }

  function goToTutorialStep(step: number): void {
    const bounded = Math.max(0, Math.min(TUTORIAL_STEPS.length, step));
    update({ tutorialStep: bounded });
    if (bounded >= TUTORIAL_STEPS.length) savePreference(PREPRODUCTION_STORAGE_KEYS.readingTutorial, SEEN_TUTORIAL);
  }

  function startReading(): void {
    if (on) return;
    on = true;
    done = new Set();
    update({ doneCount: 0, finished: false, reading: true });
    options.onReadingStarted();
    wakeAudio();
    requestWakeLock();
    goToSentence(0);
  }

  return {
    view: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    isOn: () => on,
    startReading,
    stopReading,
    backToStart: () => {
      stopReading();
      update({ reading: false, finished: false, status: { kind: "", text: "" } });
      goToTutorialStep(TUTORIAL_STEPS.length);
    },
    goToTutorialStep,
    previousSentence: () => goToSentence(Math.max(0, index - 1)),
    nextSentence: () => goToSentence(index + 1),
    repeat: () => (phase === "fin" ? goToSentence(0) : readSentence()),
    startAgain: () => {
      done = new Set();
      update({ doneCount: 0, finished: false });
      phase = "";
      goToSentence(0);
    },
    toggleVoice: () => {
      const voiceOn = !view.voiceOn;
      update({ voiceOn });
      savePreference(PREPRODUCTION_STORAGE_KEYS.readingVoice, voiceOn ? "si" : "no");
      if (!voiceOn && phase === "lee") {
        stopSpeaking();
        listen();
      }
    },
    toggleSounds: () => {
      const soundsOn = !view.soundsOn;
      update({ soundsOn });
      savePreference(PREPRODUCTION_STORAGE_KEYS.readingSounds, soundsOn ? "si" : "no");
    },
    chooseVoice: (name) => {
      update({ voiceName: name });
      savePreference(PREPRODUCTION_STORAGE_KEYS.readingVoiceName, name);
    },
    testVoice: () => {
      if (!("speechSynthesis" in window)) return;
      stopSpeaking();
      speechSynthesis.speak(utteranceFor("Hola. Así te voy a decir cada frase.", view.voiceName));
    },
    setRecorded: (now) => {
      recorded = now;
    },
    markRecorded: async (mark) => {
      update({ marking: true });
      try {
        update({ recordedNow: await mark() });
      } finally {
        update({ marking: false });
      }
    },
    handleKey: (event) => {
      if (!on) {
        const isTutorialDone = view.tutorialStep >= TUTORIAL_STEPS.length;
        if (event.key === "Enter") {
          if (isTutorialDone) startReading();
          else goToTutorialStep(view.tutorialStep + 1);
        } else if (event.key === "ArrowRight" && !isTutorialDone) goToTutorialStep(view.tutorialStep + 1);
        else if (event.key === "ArrowLeft" && view.tutorialStep > 0 && !isTutorialDone)
          goToTutorialStep(view.tutorialStep - 1);
        else return false;
        return true;
      }
      if (event.key === " ") {
        if (phase !== "fin") readSentence();
      } else if (event.key === "ArrowRight") goToSentence(index + 1);
      else if (event.key === "ArrowLeft") goToSentence(Math.max(0, index - 1));
      else return false;
      return true;
    },
  };
}
