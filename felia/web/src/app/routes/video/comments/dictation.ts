/**
 * Voice dictation for a comment (the microphone button, or ⌃ Control: a tap opens and closes it; holding it dictates
 * while it is held). While the person speaks the browser writes live (SpeechRecognition, where there is one); at the
 * same time the audio is recorded and, if the browser did not write anything live, Felia transcribes it with Whisper
 * (`POST /api/dictate`). SpeechRecognition is not in every browser (Safari has it as webkitSpeechRecognition, Firefox
 * has none): it is detected, and without it only the recording is used.
 */
import { createSignal, type Accessor } from "solid-js";

/** The text field the dictation writes to: the composer or the pinned comment's popover. */
export interface DictationTarget {
  read(): string;
  write(text: string): void;
  focus(): void;
}

/** What the dictation needs from the page. */
export interface DictationOptions {
  /** Where to write now (the popover when it is open, otherwise the composer). */
  target(): DictationTarget;
  /** Whether this person can comment (with comments closed, it does not start). */
  canStart(): boolean;
  /** Called when it starts: the page pauses the video and marks the comment's moment. */
  onStart(): void;
  /** Sends the audio to Felia and answers the text. */
  transcribe(audio: Blob): Promise<string>;
  /** Tells the person something (the microphone was not allowed). */
  notify(text: string): void;
}

/** The hint under the composer: live, while holding ⌃, and while Felia transcribes. */
export type DictationHint = "listening" | "holding" | "transcribing" | null;

/** The dictation's state for the page. */
export interface Dictation {
  recording: Accessor<boolean>;
  hint: Accessor<DictationHint>;
  /** The microphone button and a tap of ⌃: starts, or stops if it was dictating. */
  toggle(holding?: boolean): Promise<void>;
  /** Stops if it is dictating. */
  stop(): void;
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

const RECORDING_TYPE = "audio/webm;codecs=opus";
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
  const [recording, setRecording] = createSignal(false);
  const [hint, setHint] = createSignal<DictationHint>(null);
  let recognition: SpeechRecognitionLike | null = null;
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let active = false;

  const stop = (): void => {
    if (!active) return;
    active = false;
    try {
      recognition?.stop();
    } catch (stopError) {
      console.warn("video-page:dictation no pudo parar el reconocimiento de voz", stopError);
    }
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const toggle = async (holding = false): Promise<void> => {
    if (active) return stop();
    if (!options.canStart()) return;
    const target = options.target();
    options.onStart();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (microphoneError) {
      console.warn("video-page:dictation el navegador no dio el micrófono", microphoneError);
      options.notify("Permití el micrófono para dictar");
      return;
    }
    const base = target.read() ? target.read().replace(/\s*$/, " ") : "";
    active = true;
    setRecording(true);
    setHint(holding ? "holding" : "listening");
    target.focus();

    // 1) the text while speaking, where the browser has speech recognition
    const Recognition = speechRecognition();
    recognition = null;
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
          target.write((base + said).replace(/\s+/g, " ").trimStart());
        };
        live.onend = () => {
          if (active) live.start();
        };
        live.start();
        recognition = live;
      } catch (recognitionError) {
        console.warn("video-page:dictation no arrancó el reconocimiento de voz", recognitionError);
      }
    }

    // 2) the recording, transcribed by Felia only if nothing was written live
    const chunks: Blob[] = [];
    const mimeType = MediaRecorder.isTypeSupported(RECORDING_TYPE) ? RECORDING_TYPE : "";
    const activeStream = stream;
    const activeRecorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined);
    recorder = activeRecorder;
    activeRecorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    activeRecorder.onstop = async () => {
      for (const track of activeStream.getTracks()) track.stop();
      setRecording(false);
      const live = target.read().slice(base.length).trim();
      const finish = (): void => {
        setHint(null);
        target.focus();
      };
      if (live) return finish();
      setHint("transcribing");
      try {
        const text = await options.transcribe(new Blob(chunks, { type: activeRecorder.mimeType || "audio/webm" }));
        if (text) target.write((base + text).trimStart());
      } catch (transcribeError) {
        console.warn("video-page:dictation Felia no transcribió el audio", transcribeError);
        options.notify("No se pudo transcribir lo que dictaste. Probá de nuevo o escribilo.");
      }
      finish();
    };
    activeRecorder.start(RECORDING_SLICE_MS);
  };

  return { recording, hint, toggle, stop };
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
