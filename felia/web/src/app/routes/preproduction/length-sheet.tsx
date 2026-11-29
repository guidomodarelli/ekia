/**
 * «Cuánto dura»: a sheet that slides up from the bottom (centered on the computer) with a bar from 15 s to 90 s and how
 * many words that is at the person's rate. An older, longer script stretches the bar. Tapping outside, «Listo» or
 * Escape closes it.
 */
import { For, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { MAX_SECONDS, MIN_SECONDS, RULER_TICK_SECONDS } from "./preproduction-constants.ts";
import styles from "./preproduction.module.css";

/** The thumb's width: the ticks line up with its center. */
const THUMB_PX = 24;
const FOCUS_DELAY_MS = 30;

/**
 * The sheet.
 *
 * @param props the chosen seconds, the person's rate, how to change them and how to close.
 * @returns the layer.
 */
export function LengthSheet(props: {
  seconds: number;
  wordsPerSecond: number;
  onChange: (seconds: number) => void;
  onClose: () => void;
}): JSX.Element {
  let slider!: HTMLInputElement;
  const min = () => Math.min(MIN_SECONDS, props.seconds);
  const max = () => Math.max(MAX_SECONDS, props.seconds);
  const position = (value: number) =>
    `calc(${THUMB_PX / 2}px + (100% - ${THUMB_PX}px) * ${((value - min()) / (max() - min())).toFixed(4)})`;
  const ticks = () => {
    const values: number[] = [];
    for (
      let value = Math.ceil(min() / RULER_TICK_SECONDS) * RULER_TICK_SECONDS;
      value <= max();
      value += RULER_TICK_SECONDS
    )
      values.push(value);
    return values;
  };

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") props.onClose();
  };
  onSettled(() => {
    const timer = setTimeout(() => slider.focus(), FOCUS_DELAY_MS);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  });

  return (
    <div
      class={styles.sheet}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div class={styles.sheetBox} role="dialog" aria-modal="true" aria-label="Cuánto dura el video">
        <span class={styles.grip} aria-hidden="true" />
        <p class="label">Cuánto dura</p>
        <div class={styles.length}>
          <div class={styles.lengthHead}>
            <p class={styles.lengthNumber}>
              {props.seconds}
              <small>s</small>
            </p>
            <span class={styles.lengthWords}>
              ≈ {Math.round(props.seconds * props.wordsPerSecond)} palabras a tu ritmo
            </span>
          </div>
          <div class={styles.ruler}>
            <input
              ref={(element) => (slider = element)}
              type="range"
              class={styles.slider}
              min={min()}
              max={max()}
              step="1"
              value={props.seconds}
              style={{ "--p": position(props.seconds) }}
              aria-label="Cuántos segundos dura el video"
              onInput={(event) => props.onChange(Number(event.currentTarget.value))}
            />
            <div class={styles.ticks} aria-hidden="true">
              <For each={ticks()}>{(value) => <span style={{ left: position(value) }}>{value} s</span>}</For>
            </div>
          </div>
        </div>
        <button
          type="button"
          class={`${styles.button} ${styles.buttonInk} ${styles.buttonBig}`}
          onClick={props.onClose}
        >
          Listo
        </button>
      </div>
    </div>
  );
}
