/**
 * Commenting by voice: live with the phone's speech recognition when it allows it; otherwise it records and Felia turns
 * the audio into text (`POST /api/dictate`). Without a microphone (no HTTPS on the home wifi), it says to use the
 * keyboard's microphone.
 */
import { createSignal } from "solid-js";
import type { ApiClient } from "../../api/api-client.ts";

/** The recording formats to try, in order (the iPhone records mp4). */
const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];
/** How often the recorder hands over audio. */
const RECORDER_SLICE_MS = 500;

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

/** What the composer gives the dictation. */
export interface DictationPorts {
  api: ApiClient;
  /** The text box's current text and how to replace it. */
  getText: () => string;
  setText: (text: string) => void;
  toast: (text: string, durationMs?: number) => void;
  /** Runs right before recording (it pauses the video and sets the comment's in point). */
  onStart: () => void;
}

/**
 * Creates the dictation for the composer.
 *
 * @param ports the composer's text and the API.
 * @returns whether it is recording and how to start or stop it.
 */
export function createDictation(ports: DictationPorts) {
  const [recording, setRecording] = createSignal(false);
  let recognition: SpeechRecognitionLike | null = null;
  let recorder: MediaRecorder | null = null;

  function stop(): void {
    setRecording(false);
    try {
      recognition?.stop();
    } catch (stopError) {
      console.warn("lite:dictation el reconocimiento ya estaba parado", stopError);
    }
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }

  async function start(): Promise<void> {
    ports.onStart();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (micError) {
      console.warn("lite:dictation sin micrófono", micError);
      ports.toast(
        window.isSecureContext
          ? "Permití el micrófono para dictar (o usá el micrófono del teclado)"
          : "En el celu, dictá con el micrófono del teclado",
        4000,
      );
      return;
    }
    const base = ports.getText() ? ports.getText().replace(/\s*$/, " ") : "";
    setRecording(true);
    const Recognition = ((window as unknown as Record<string, unknown>).SpeechRecognition ??
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
      SpeechRecognitionConstructor | undefined;
    if (Recognition) {
      try {
        const live = new Recognition();
        live.lang = "es-AR";
        live.continuous = true;
        live.interimResults = true;
        live.onresult = (event) => {
          let heard = "";
          for (let index = 0; index < event.results.length; index++) heard += event.results[index]![0]!.transcript;
          ports.setText((base + heard).replace(/\s+/g, " ").trimStart());
        };
        live.onend = () => {
          if (!recording()) return;
          try {
            live.start(); // iOS stops it after a pause: it keeps listening while the button is on
          } catch (restartError) {
            console.warn("lite:dictation no pude seguir escuchando", restartError);
          }
        };
        live.start();
        recognition = live;
      } catch (recognitionError) {
        console.warn("lite:dictation sin reconocimiento en vivo, queda la grabación", recognitionError);
        recognition = null;
      }
    }
    const chunks: Blob[] = [];
    const mimeType = AUDIO_TYPES.find((type) => "MediaRecorder" in window && MediaRecorder.isTypeSupported(type)) ?? "";
    const audioRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    audioRecorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    audioRecorder.onstop = async () => {
      for (const track of stream.getTracks()) track.stop();
      setRecording(false);
      if (ports.getText().slice(base.length).trim()) return; // it was already dictated live
      ports.toast("Pasando a texto…", 1800);
      try {
        const answer = await ports.api.send<{ text?: string }>(
          "POST",
          "/api/dictate",
          new Blob(chunks, { type: audioRecorder.mimeType || "audio/mp4" }),
        );
        if (answer.text) ports.setText((base + answer.text).trimStart());
        else ports.toast("No se entendió: probá de nuevo");
      } catch (dictateError) {
        console.error("lite:dictation POST /api/dictate falló", dictateError);
        ports.toast("No se pudo pasar a texto");
      }
    };
    audioRecorder.start(RECORDER_SLICE_MS);
    recorder = audioRecorder;
    ports.toast("Hablá… tocá de nuevo para terminar", 1800);
  }

  return {
    recording,
    toggle: () => (recording() ? stop() : void start()),
    stop,
  };
}
