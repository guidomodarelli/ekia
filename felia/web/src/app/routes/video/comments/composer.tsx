/**
 * The comment box: who comments, the text (written or dictated), good or bad, in and out for a range, and «Comentar en
 * <moment>» (or «Guardar cambios en» while editing). It starts compact, like Loom: «Esto está» and the range show up
 * when it is touched or when a comment is already under way.
 */
import { Show, createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useCoach } from "../help/coach.tsx";
import { TOUCH_QUERY, mediaMatches } from "../model/media-query.ts";
import { timecode } from "../model/time.ts";
import type { Verdict } from "../model/video-meta.ts";
import { useReview } from "../state/review-context.ts";
import { createDictation, listenToControlKey, type Dictation, type DictationTarget } from "../../../lib/dictation.ts";
import { clearRange, markIn, markOut } from "./draft-actions.ts";
import styles from "./comments.module.css";
import { ariaFlag } from "../model/aria.ts";
import { growWithText } from "../../../lib/auto-grow.ts";

/** The first-time tip about dictating, shown the first time the comment box is touched. */
const DICTATION_TIP_KEY = "tip_dictation_seen";

const HINTS = {
  listening: "● Escuchando… tocá ⌃ Control para terminar",
  holding: "● Escuchando… soltá ⌃ Control para terminar",
  transcribing: "Transcribiendo…",
} as const;

/**
 * The composer.
 *
 * @returns the comment box.
 */
export function Composer(): JSX.Element {
  const review = useReview();
  const coach = useCoach();
  const [focused, setFocused] = createSignal(false);
  let box: HTMLDivElement | undefined;
  let textField: HTMLTextAreaElement | undefined;
  // the box follows its text also when it changes from code (dictation, cleared after sending)
  createEffect(
    () => review.composerText(),
    () => {
      if (textField) growWithText(textField);
    },
  );
  let micButton: HTMLButtonElement | undefined;
  const isTouch = mediaMatches(TOUCH_QUERY);

  const composerTarget: DictationTarget = {
    read: () => review.composerText(),
    write: (text) => review.setComposerText(text),
    focus: () => textField?.focus(),
  };
  const pinTarget: DictationTarget = {
    read: () => review.pinText(),
    write: (text) => review.setPinText(text),
    focus: () => document.querySelector<HTMLTextAreaElement>("[data-pin-text]")?.focus(),
  };
  const dictation: Dictation = createDictation({
    target: () => (review.pinOpen() ? pinTarget : composerTarget),
    canStart: () => review.canComment(),
    onStart: () => {
      review.playback.pause();
      if (review.draft.tin == null) {
        const now = review.playback.currentTime();
        review.setDraft((draft) => void (draft.tin = now));
      }
    },
    transcribe: async (audio) => (await review.calls.dictate(audio)).text ?? "",
    notify: (text) => review.toast(text, 4000),
  });

  onSettled(() => {
    review.registerComposerFocus(() => textField?.focus());
    return listenToControlKey(dictation);
  });

  const inUse = createMemo(
    () =>
      focused() ||
      !!review.composerText().trim() ||
      review.draft.tin != null ||
      review.draft.draw.length > 0 ||
      !!review.draft.pin ||
      !!review.draft.verdict ||
      !!review.editing() ||
      dictation.recording(),
  );

  const moment = (): string => timecode(review.draft.tin ?? review.playback.currentTime(), review.fps());
  const rangeText = createMemo(() => {
    const { tin, tout, pin, draw } = review.draft;
    if (tin == null) return "";
    const fps = review.fps();
    const range = tout != null ? `${timecode(tin, fps)} → ${timecode(tout, fps)}` : `desde ${timecode(tin, fps)}`;
    const strokes = draw.length ? ` · ${draw.length} trazo${draw.length > 1 ? "s" : ""}` : "";
    return range + (pin ? " · 📍" : "") + strokes;
  });

  /** The first time the box is touched: how to dictate (a tip pointing at the microphone). */
  const dictationTip = (): boolean => {
    if (dictation.recording() || coach.seen(DICTATION_TIP_KEY) || !micButton) return false;
    return coach.show({
      key: DICTATION_TIP_KEY,
      target: micButton,
      title: isTouch ? "Dictá con el micrófono" : "Dictá con ⌃ Control",
      text: isTouch ? "Tocalo para hablar y otra vez para terminar." : "Un toque para hablar, otro para terminar.",
      onDone: () => textField?.focus(),
    });
  };

  const setVerdict = (verdict: Verdict): void =>
    review.setDraft((draft) => void (draft.verdict = draft.verdict === verdict ? null : verdict));

  const send = async (): Promise<void> => {
    const name = review.name().trim();
    const text = review.composerText().trim();
    const draft = review.draft;
    if (!name) return review.toast("Poné tu nombre");
    if (!text && !draft.draw.length && !draft.pin) return review.toast("Escribí algo o dibujá sobre el video");
    review.rememberName(name);
    const body = {
      name,
      text,
      t: draft.tin ?? review.playback.currentTime(),
      out: draft.tout,
      draw: [...draft.draw],
      pin: draft.pin,
      verdict: draft.verdict,
    };
    const editing = review.editing();
    const meta = await review.save(
      () => (editing ? review.calls.editComment(editing, body) : review.calls.comment(body)),
      "No se pudo guardar el comentario.",
    );
    if (!meta) return;
    review.resetDraft();
    review.chooseTool(null);
    review.toast(editing ? "Comentario actualizado" : "Comentario guardado");
  };

  return (
    <div
      ref={(element) => (box = element)}
      class={[styles.composer, { [styles.composerCompact ?? ""]: !inUse() }]}
      onFocusIn={() => setFocused(true)}
      onFocusOut={() => setTimeout(() => setFocused(!!box?.contains(document.activeElement)), 120)}
    >
      <Show when={review.isOwner && !review.settings().com}>
        <p class={styles.ownerOnly}>Cerrados para los demás · vos sí podés</p>
      </Show>
      <div class={styles.nameRow}>
        <span class={styles.myColor} style={{ background: review.myColor() }} aria-hidden="true" />
        <input
          class={styles.nameField}
          placeholder="Tu nombre"
          aria-label="Tu nombre"
          value={review.name()}
          onInput={(event) => review.setName(event.currentTarget.value)}
        />
      </div>
      <div class={styles.textBox}>
        <textarea
          ref={(element) => (textField = element)}
          class={styles.textField}
          rows={3}
          placeholder="Escribí o dictá con ⌃ Control… (podés dibujar sobre el video)"
          aria-label="Comentario"
          value={review.composerText()}
          onInput={(event) => review.setComposerText(event.currentTarget.value)}
          onFocus={() => {
            review.uncover();
            dictationTip();
          }}
        />
        <button
          ref={(element) => (micButton = element)}
          type="button"
          class={[`btn-line ${styles.mic}`, { [styles.micOn ?? ""]: dictation.recording() }]}
          aria-label="Dictar"
          aria-pressed={ariaFlag(dictation.recording())}
          title="Dictar (tocá ⌃ Control, o mantenela apretada mientras hablás)"
          onClick={() => {
            // the first time, the tip explains how to dictate instead of starting
            if (!dictationTip()) void dictation.toggle(false);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
      </div>
      <Show when={dictation.hint()}>
        {(hint) => (
          <p class={styles.micHint} role="status">
            {HINTS[hint()]}
          </p>
        )}
      </Show>
      <div class={styles.verdictRow}>
        <span class="label">Esto está</span>
        <button
          type="button"
          class={[styles.verdict, { [styles.verdictGood ?? ""]: review.draft.verdict === "good" }]}
          aria-pressed={ariaFlag(review.draft.verdict === "good")}
          onClick={() => setVerdict("good")}
        >
          ✓ Bien
        </button>
        <button
          type="button"
          class={[styles.verdict, { [styles.verdictBad ?? ""]: review.draft.verdict === "bad" }]}
          aria-pressed={ariaFlag(review.draft.verdict === "bad")}
          onClick={() => setVerdict("bad")}
        >
          ✗ Mal
        </button>
        <span class={styles.optional}>opcional</span>
      </div>
      <div class={styles.rangeRow}>
        <button
          type="button"
          class={[styles.rangeButton, { [styles.rangeSet ?? ""]: review.draft.tin != null }]}
          aria-pressed={ariaFlag(review.draft.tin != null)}
          onClick={() => markIn(review)}
        >
          Entrada (Q)
        </button>
        <button
          type="button"
          class={[styles.rangeButton, { [styles.rangeSet ?? ""]: review.draft.tout != null }]}
          aria-pressed={ariaFlag(review.draft.tout != null)}
          onClick={() => markOut(review)}
        >
          Salida (E)
        </button>
        <button type="button" class={styles.rangeClear} onClick={() => clearRange(review)}>
          Quitar rango
        </button>
        <Show when={review.draft.tin != null && review.draft.tout != null}>
          <button
            type="button"
            class={styles.rangeLoop}
            onClick={() => review.startLoop(review.draft.tin ?? 0, review.draft.tout ?? 0)}
          >
            ↻ Repetir rango
          </button>
        </Show>
        <span class={styles.rangeText}>{rangeText()}</span>
      </div>
      <button type="button" class={`btn-ink ${styles.send}`} onClick={() => void send()}>
        {review.editing() ? "Guardar cambios en " : "Comentar en "}
        <span class={styles.sendTime}>{moment()}</span>
      </button>
      <Show when={review.editing()}>
        <button
          type="button"
          class={styles.cancelEdit}
          onClick={() => {
            review.resetDraft();
          }}
        >
          Cancelar edición
        </button>
      </Show>
    </div>
  );
}
