/**
 * The box fixed at the bottom, like WhatsApp's: the length («30 s», opens the sheet), the idea (typed or dictated) and
 * the round button: microphone with the box empty, arrow to copy the request with text, square while dictating. On the
 * computer Enter copies the request (Shift+Enter adds a line); on the phone Enter adds a line and the arrow copies it.
 */
import { Show, createEffect, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { createDictation } from "../../lib/dictation.ts";
import { MicrophoneIcon, SendIcon, StopIcon } from "./preproduction-icons.tsx";
import styles from "./preproduction.module.css";

/** Phones (Enter adds a line there). */
const IS_PHONE = /iphone|ipad|android/i.test(navigator.userAgent);
/** The box grows with the text up to this share of the window. */
const MAX_HEIGHT_SHARE = 0.38;
/** The textarea's own height for one line, and its vertical padding. */
const ONE_LINE_PX = 24;
const VERTICAL_PADDING_PX = 26;
/** How long a dictation notice (no microphone, not understood) stays. */
const DICTATION_TOAST_MS = 6000;

/**
 * The composer.
 *
 * @param props the idea and how to change it, the length, whether Felia is on, the notice above, and what to do.
 * @returns the zone.
 */
export function IdeaComposer(props: {
  idea: string;
  onIdeaChange: (idea: string) => void;
  seconds: number;
  online: boolean;
  notice: string;
  onNotice: (text: string) => void;
  onOpenLength: () => void;
  onSubmit: () => void;
  toast: (text: string, durationMs?: number) => void;
  textareaRef: (element: HTMLTextAreaElement) => void;
}): JSX.Element {
  let textarea!: HTMLTextAreaElement;
  const api = useApi();
  const dictation = createDictation({
    target: () => ({
      read: () => textarea.value,
      write: (text) => {
        textarea.value = text;
        props.onIdeaChange(text);
        fitHeight();
      },
      focus: () => textarea.focus(),
    }),
    // the notice follows what the dictation is really doing (below): without a microphone it never starts
    onStart: () => undefined,
    transcribe: async (audio) =>
      (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    notify: (text) => props.toast(text, DICTATION_TOAST_MS),
  });

  function fitHeight(): void {
    textarea.style.height = `${ONE_LINE_PX}px`;
    const wanted = Math.min(textarea.scrollHeight - VERTICAL_PADDING_PX, innerHeight * MAX_HEIGHT_SHARE);
    textarea.style.height = `${Math.max(ONE_LINE_PX, wanted)}px`;
  }

  createEffect(
    () => dictation.hint(),
    (hint, previous) => {
      if (hint === "listening" || hint === "holding")
        props.onNotice("Contá tu idea. Cuando termines, tocá el cuadrado.");
      else if (hint === "transcribing") props.onNotice("Pasando a texto…");
      else if (!hint && previous)
        props.onNotice(textarea.value.trim() ? "Revisá la idea y tocá la flecha para copiar el pedido." : "");
    },
  );
  createEffect(
    () => props.idea,
    (idea) => {
      // the page changed the idea (cleared after copying the request, or «Tu idea: …»): the box fits it again
      if (textarea.value !== idea) textarea.value = idea;
      fitHeight();
    },
  );

  onSettled(() => {
    fitHeight();
    addEventListener("resize", fitHeight);
    return () => {
      removeEventListener("resize", fitHeight);
      dictation.stop();
    };
  });

  const hasText = () => !!props.idea.trim();
  const buttonLabel = () =>
    dictation.recording() ? "Terminar" : hasText() ? "Copiar el pedido para Claude" : "Dictar tu idea";

  return (
    <div class={styles.composerZone}>
      <Show when={props.notice}>
        <p class={styles.composerNotice} role="status">
          {props.notice}
        </p>
      </Show>
      <div class={styles.composer}>
        <button
          type="button"
          class={styles.lengthButton}
          title="Cuánto dura el video"
          aria-label="Cuánto dura el video"
          onClick={props.onOpenLength}
        >
          {props.seconds} s
        </button>
        <div class={styles.field}>
          <textarea
            ref={(element) => {
              textarea = element;
              props.textareaRef(element);
            }}
            rows="1"
            placeholder="Contá tu idea…"
            aria-label="Tu idea"
            value={props.idea}
            onInput={(event) => {
              props.onIdeaChange(event.currentTarget.value);
              props.onNotice("");
              fitHeight();
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || IS_PHONE || event.isComposing) return;
              event.preventDefault();
              if (!dictation.recording() && event.currentTarget.value.trim()) props.onSubmit();
            }}
          />
        </div>
        <button
          type="button"
          class={[styles.roundButton, dictation.recording() && styles.roundButtonRecording]}
          disabled={!props.online}
          aria-label={buttonLabel()}
          title={buttonLabel()}
          onClick={() => {
            if (dictation.recording()) return dictation.stop();
            if (textarea.value.trim()) return props.onSubmit();
            void dictation.toggle();
          }}
        >
          <Show when={!dictation.recording()} fallback={<StopIcon />}>
            <Show when={hasText()} fallback={<MicrophoneIcon />}>
              <SendIcon />
            </Show>
          </Show>
        </button>
      </div>
    </div>
  );
}
