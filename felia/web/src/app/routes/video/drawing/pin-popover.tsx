/**
 * The pinned comment's popover (like Frame.io, text only): it opens next to the pin, asks for the name if there is
 * none yet, Enter sends and Esc cancels. It floats over the video, so it has a surface.
 */
import { Show, createSignal, onSettled, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { FrameRect } from "../model/drawing.ts";
import { timecode } from "../model/time.ts";
import { useReview } from "../state/review-context.ts";
import styles from "./drawing.module.css";

/** The space between the pin and the popover, and the popover and the stage's edge. */
const PIN_GAP_PX = 22;
const EDGE_PX = 12;

/**
 * The popover.
 *
 * @param props the video frame and the stage's size, to place it next to the pin and inside the video.
 * @returns the popover.
 */
export function PinPopover(props: { frame: FrameRect; stageWidth: number; stageHeight: number }): JSX.Element {
  const review = useReview();
  // a snapshot on purpose: whether to ask for the name is decided when the popover opens, not while typing it
  const typedName = untrack(() => review.name().trim());
  const [name, setName] = createSignal("");
  const text = review.pinText;
  const setText = review.setPinText;
  const [position, setPosition] = createSignal({ left: EDGE_PX, top: EDGE_PX });
  let box: HTMLDivElement | undefined;
  let nameField: HTMLInputElement | undefined;
  let textField: HTMLTextAreaElement | undefined;

  onSettled(() => {
    const pin = review.draft.pin;
    if (!pin || !box) return;
    const pinX = props.frame.left + pin.x * props.frame.width;
    const pinY = props.frame.top + pin.y * props.frame.height;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    let left = pinX + PIN_GAP_PX;
    if (left + width > props.stageWidth - EDGE_PX) left = pinX - PIN_GAP_PX - width;
    setPosition({
      left: Math.max(EDGE_PX, Math.min(props.stageWidth - width - EDGE_PX, left)),
      top: Math.max(EDGE_PX, Math.min(props.stageHeight - height - EDGE_PX, pinY - height / 2)),
    });
    (typedName ? textField : nameField)?.focus();
  });

  const send = async (): Promise<void> => {
    const author = (typedName || name()).trim();
    const body = text().trim();
    if (!author) return review.toast("Poné tu nombre");
    if (!body) return review.toast("Escribí el comentario");
    if (!typedName) review.setName(author);
    review.rememberName(author);
    const draft = review.draft;
    const meta = await review.save(
      () =>
        review.calls.comment({
          name: author,
          text: body,
          t: draft.tin ?? review.playback.currentTime(),
          out: draft.tout,
          pin: draft.pin,
          draw: [],
        }),
      "No se pudo guardar el comentario.",
    );
    if (!meta) return;
    review.setDraft((current) => ({ ...current, pin: null, tin: null, tout: null }));
    setText("");
    review.closePin(true);
    review.toast("Comentario anclado guardado");
  };

  return (
    <div
      ref={(element) => (box = element)}
      class={styles.pinPopover}
      style={{ left: `${position().left}px`, top: `${position().top}px` }}
      onPointerDown={(event) => event.stopPropagation()}
      role="dialog"
      aria-label="Comentario anclado"
    >
      <div class={styles.pinHead}>
        <span class={styles.pinTime}>{timecode(review.draft.tin ?? review.playback.currentTime(), review.fps())}</span>
        <span title="Comentario anclado" aria-hidden="true">
          📍
        </span>
      </div>
      <Show when={!typedName}>
        <input
          ref={(element) => (nameField = element)}
          class={styles.pinName}
          placeholder="Tu nombre"
          aria-label="Tu nombre"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              textField?.focus();
            } else if (event.key === "Escape") review.closePin(false);
          }}
        />
      </Show>
      <textarea
        ref={(element) => (textField = element)}
        class={styles.pinText}
        rows={3}
        placeholder="Dejá tu comentario sobre este punto…"
        aria-label="Comentario sobre este punto"
        data-pin-text
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void send();
          } else if (event.key === "Escape") {
            event.preventDefault();
            review.closePin(false);
          }
        }}
      />
      <div class={styles.pinActions}>
        <span class={styles.pinHint}>Enter envía</span>
        <button type="button" class={styles.pinCancel} onClick={() => review.closePin(false)}>
          Cancelar
        </button>
        <button type="button" class={styles.pinSend} onClick={() => void send()}>
          Comentar
        </button>
      </div>
    </div>
  );
}
