/**
 * Commenting by voice, the same in Lite's reel and the video page's composer (the microphone button and, on the
 * computer, ⌃ Control: a tap opens and closes it; holding it dictates while it is held). While the person speaks the
 * browser writes live (SpeechRecognition, `webkitSpeechRecognition` in Safari, none in Firefox: it is detected); at the
 * same time the audio is recorded and, if nothing was written live, Reloop transcribes it with Whisper
 * (`POST /api/dictate`). Without a microphone (the phone on the home wifi has no HTTPS) it says to use the keyboard's.
 *
 * It knows nothing of React: `useDictation` (use-dictation.ts) follows it with `subscribe`.
 */

/** The text field the dictation writes to (the composer, the pinned comment's popover, Lite's comment box). */
export interface DictationTarget {
  read(): string;
  write(text: string): void;
  /** Puts the cursor in it (the computer's composer); Lite leaves it out so the phone's keyboard does not open. */
  focus?(): void;
}

/** What the dictation needs from the page. */
export interface DictationOptions {
  /** Where to write now. */
  target(): DictationTarget;
  /** Whether this person can comment now (by default, yes). */
  canStart?(): boolean;
  /** Runs right before recording: the page pauses the video and marks the comment's moment. */
  onStart(): void;
  /** Sends the audio to Reloop (`POST /api/dictate`) and answers the text (empty when it understood nothing). */
  transcribe(audio: Blob): Promise<string>;
  /** Tells the person something (one of {@link DICTATION_MESSAGES}). */
  notify(text: string): void;
}

/** What the person is told when dictating fails. */
export const DICTATION_MESSAGES = {
  microphoneDenied: "Permití el micrófono para dictar",
  noMicrophoneWithoutHttps: "Sin HTTPS no hay micrófono: dictá con el micrófono del teclado",
  notUnderstood: "No se entendió: probá de nuevo",
  transcribeFailed: "No se pudo transcribir lo que dictaste. Probá de nuevo o escribilo.",
} as const;

/** The state to show while dictating: live, while holding ⌃, and while Reloop transcribes. */
export type DictationHint = "listening" | "holding" | "transcribing" | null;

/** The dictation's state for the page. */
export interface Dictation {
  recording(): boolean;
  hint(): DictationHint;
  /** Calls `listener` after every change of `recording` or `hint`; answers how to stop. */
  subscribe(listener: () => void): () => void;
  /** The microphone button and a tap of ⌃: starts (`holding` while ⌃ is held), or stops if it was dictating. */
  toggle(holding?: boolean): Promise<void>;
  /** Stops if it is dictating. */
  stop(): void;
  /** Replaces what it uses from the page (a React component hands over the ones of its last render). */
  setOptions(options: DictationOptions): void;
}

/** The browser's speech recognition (only the members used here). */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

/** The recording formats to try, in order (Chromium records webm; the iPhone, only mp4). */
const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];
/** How often the recorder hands over audio. */
const RECORDING_SLICE_MS = 500;

function speechRecognition(): SpeechRecognitionConstructor | null {
  const host = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

/**
 * Creates the page's dictation.
 *
 * @param options where it writes and what the page does around it.
 * @returns the dictation.
 */
export function createDictation(options: DictationOptions): Dictation {
  let current = options;
  let recordingNow = false;
  let hintNow: DictationHint = null;
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of listeners) listener();
  };
  const setRecording = (value: boolean): void => {
    recordingNow = value;
    changed();
  };
  const setHint = (value: DictationHint): void => {
    hintNow = value;
    changed();
  };
  let recognition: SpeechRecognitionLike | null = null;
  let recorder: MediaRecorder | null = null;
  let active = false;

  const stop = (): void => {
    if (!active) return;
    active = false;
    try {
      recognition?.stop();
    } catch (stopError) {
      console.warn("dictation:stop no pudo parar el reconocimiento de voz", stopError);
    }
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const toggle = async (holding = false): Promise<void> => {
    if (active) return stop();
    if (current.canStart && !current.canStart()) return;
    const target = current.target();
    current.onStart();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (microphoneError) {
      console.warn("dictation:toggle el navegador no dio el micrófono", microphoneError);
      current.notify(
        window.isSecureContext ? DICTATION_MESSAGES.microphoneDenied : DICTATION_MESSAGES.noMicrophoneWithoutHttps,
      );
      return;
    }
    const base = target.read() ? target.read().replace(/\s*$/, " ") : "";
    active = true;
    setRecording(true);
    setHint(holding ? "holding" : "listening");
    target.focus?.();

    // 1) the text while speaking, where the browser has speech recognition. It hands over its last, final result a
    // moment after stop(), and then `end`: `recognitionEnded` lets the recording wait for it before deciding.
    const Recognition = speechRecognition();
    recognition = null;
    let recognitionEnded: Promise<void> = Promise.resolve();
    let listenedLive = false;
    // what the browser wrote live: the dictation decides with it, not by reading the field back (a React page's `read`
    // answers the text of its last render, empty, and the audio went to Reloop with the text already written, 29/11/2026)
    let saidLive = "";
    if (Recognition) {
      try {
        const live = new Recognition();
        live.lang = "es-AR";
        live.continuous = true;
        live.interimResults = true;
        live.onresult = (event) => {
          let said = "";
          for (let index = 0; index < event.results.length; index++)
            said += event.results[index]?.[0]?.transcript ?? "";
          saidLive = said;
          target.write((base + said).replace(/\s+/g, " ").trimStart());
        };
        let ended: (() => void) | null = null;
        recognitionEnded = new Promise((resolve) => {
          ended = resolve;
        });
        live.onend = () => {
          if (!active) return ended?.();
          try {
            live.start(); // iOS stops it after a pause: it keeps listening while the dictation is on
          } catch (restartError) {
            console.warn("dictation:onend no pudo seguir escuchando", restartError);
            ended?.(); // it will not end again: the recording must not wait for it
          }
        };
        live.start();
        recognition = live;
        listenedLive = true;
      } catch (recognitionError) {
        console.warn("dictation:toggle no arrancó el reconocimiento de voz, queda la grabación", recognitionError);
      }
    }

    // 2) the recording, transcribed by Reloop only if nothing was written live
    const chunks: Blob[] = [];
    const mimeType = RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
    const activeRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recorder = activeRecorder;
    activeRecorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    activeRecorder.onstop = async () => {
      for (const track of stream.getTracks()) track.stop();
      setRecording(false);
      const finish = (): void => {
        setHint(null);
        target.focus?.();
      };
      if (listenedLive) await recognitionEnded; // without live recognition there is nothing to wait for
      if (saidLive.trim()) return finish();
      setHint("transcribing");
      try {
        const text = await current.transcribe(new Blob(chunks, { type: activeRecorder.mimeType || "audio/webm" }));
        if (text) target.write((base + text).trimStart());
        else current.notify(DICTATION_MESSAGES.notUnderstood);
      } catch (transcribeError) {
        console.warn("dictation:onstop Reloop no transcribió el audio (POST /api/dictate)", transcribeError);
        current.notify(DICTATION_MESSAGES.transcribeFailed);
      }
      finish();
    };
    activeRecorder.start(RECORDING_SLICE_MS);
  };

  return {
    recording: () => recordingNow,
    hint: () => hintNow,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    toggle,
    stop,
    setOptions: (next) => {
      current = next;
    },
  };
}

/** Holding ⌃ longer than this dictates while it is held; a shorter tap opens or closes the microphone. */
export const CONTROL_HOLD_MS = 300;

/**
 * ⌃ Control alone: a tap opens or closes the microphone; holding it dictates while it is held. Used with another key
 * (⌃+A, ⌃+click…) it does nothing.
 *
 * @param dictation the page's dictation.
 * @returns how to stop listening to the keyboard.
 */
export function listenToControlKey(dictation: Dictation): () => void {
  let pressedAt = 0;
  let combined = false;
  let holdTimer = 0;
  let holding = false;
  let stopWhenStarted = false;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Control") {
      if (event.repeat) return;
      pressedAt = Date.now();
      combined = event.metaKey || event.altKey || event.shiftKey;
      clearTimeout(holdTimer);
      if (!combined && !dictation.recording())
        holdTimer = window.setTimeout(() => {
          if (!pressedAt || combined) return;
          holding = true;
          void dictation.toggle(true).then(() => {
            if (stopWhenStarted) {
              stopWhenStarted = false;
              dictation.stop();
            }
          });
        }, CONTROL_HOLD_MS);
      return;
    }
    if (pressedAt) {
      combined = true;
      clearTimeout(holdTimer);
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key !== "Control") return;
    const quick = Date.now() - pressedAt < CONTROL_HOLD_MS;
    clearTimeout(holdTimer);
    pressedAt = 0;
    if (holding) {
      holding = false;
      if (dictation.recording()) dictation.stop();
      else stopWhenStarted = true;
      return;
    }
    if (quick && !combined) {
      event.preventDefault();
      void dictation.toggle(false);
    }
  };
  const onBlur = (): void => {
    clearTimeout(holdTimer);
    pressedAt = 0;
    if (holding) {
      holding = false;
      dictation.stop();
    }
  };
  const onMouseDown = (): void => {
    if (pressedAt) combined = true;
  };
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);
  addEventListener("blur", onBlur);
  document.addEventListener("mousedown", onMouseDown, true);
  return () => {
    clearTimeout(holdTimer);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp, true);
    removeEventListener("blur", onBlur);
    document.removeEventListener("mousedown", onMouseDown, true);
  };
}
