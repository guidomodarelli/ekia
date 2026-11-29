/**
 * «Leer mientras grabo»: the script in large type, scrolling up by itself at the person's speaking rate. Tap to pause,
 * drag to move it (it stays paused), − and + change the speed (remembered on the phone). At the end, a tap starts again.
 * It keeps the screen on: with HTTPS it asks for a wake lock; on the home wifi, a muted looping video.
 */
import { For, Show, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { STORAGE_KEYS } from "./lite-constants.ts";
import { scriptPlainText, scriptRichText, scriptWordCount } from "./lite-format.ts";
import { KEEP_AWAKE_VIDEO } from "./keep-awake-video.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import styles from "./lite.module.css";

/** The slowest and fastest speed, and each − or + step. */
const MIN_SPEED = 0.4;
const MAX_SPEED = 2.5;
const SPEED_STEP = 1.15;
/** It waits this long before it starts moving, and after starting again. */
const START_DELAY_MS = 1200;
const RESTART_DELAY_MS = 800;
/** If the phone stalled, it does not jump more than this at once. */
const MAX_FRAME_SECONDS = 0.5;
/** A backup tick in case the phone throttles animations (battery saver). */
const BACKUP_TICK_MS = 250;
/** A finger that moved more than this dragged the text instead of tapping. */
const TAP_DISTANCE_PX = 10;

/** What the reader shows: the hooks (in yellow) and the lines and closing. */
export interface TeleprompterText {
  title: string;
  hooks: string[];
  lines: string[];
  wordsPerSecond: number;
}

/** − and + before the reader is on screen: nothing to change yet. */
const speedNotReady = (): void => undefined;

const clampSpeed = (speed: number) => Math.max(MIN_SPEED, Math.min(MAX_SPEED, speed));

/**
 * The reader, full screen.
 *
 * @param props the text, how to show a toast and how to close it.
 * @returns the layer.
 */
export function Teleprompter(props: {
  text: TeleprompterText;
  onToast: (text: string, durationMs?: number) => void;
  onClose: () => void;
}): JSX.Element {
  const [paused, setPaused] = createSignal(false);
  const [finished, setFinished] = createSignal(false);
  let speed = clampSpeed(Number(readPreference(STORAGE_KEYS.readerSpeed)) || 1);
  let scrollWindow!: HTMLDivElement;
  let textBox!: HTMLDivElement;
  let keepAwakeVideo!: HTMLVideoElement;
  /** − and +: set once the reader is on screen. */
  let speedHandler: (faster: boolean) => void = speedNotReady;

  const caption = () =>
    finished()
      ? "Llegaste al final · tocá para empezar de nuevo"
      : paused()
        ? "Pausado · tocá para seguir"
        : "El texto sube solo · tocá para pausar";

  onSettled(() => {
    let position = 0;
    let startAt = performance.now() + START_DELAY_MS;
    let lastFrame = performance.now();
    let frame = 0;
    let wakeLock: WakeLockSentinel | null = null;
    let released = false;
    const wordCount = scriptWordCount([...props.text.hooks, ...props.text.lines]);

    const advance = (now: number): void => {
      const elapsed = Math.min(MAX_FRAME_SECONDS, (now - lastFrame) / 1000);
      lastFrame = now;
      if (paused() || finished() || now <= startAt) return;
      const style = getComputedStyle(textBox);
      const textHeight = textBox.offsetHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      position += (textHeight / Math.max(4, wordCount / props.text.wordsPerSecond)) * speed * elapsed;
      scrollWindow.scrollTop = position;
      if (position >= scrollWindow.scrollHeight - scrollWindow.clientHeight - 1 || position >= textHeight)
        setFinished(true);
    };
    const step = (now: number): void => {
      advance(now);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    const backup = setInterval(() => {
      const now = performance.now();
      if (now - lastFrame > 200) advance(now);
    }, BACKUP_TICK_MS);

    if ("wakeLock" in navigator) {
      navigator.wakeLock
        .request("screen")
        .then((lock) => {
          if (released) void lock.release();
          else wakeLock = lock;
        })
        .catch((lockError: unknown) => console.warn("lite:teleprompter sin wake lock, queda el video", lockError));
    }
    keepAwakeVideo
      .play?.()
      ?.catch((playError: unknown) => console.warn("lite:teleprompter el video no arrancó", playError));

    let pointerStart: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      pointerStart = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!pointerStart) return;
      const distance = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
      pointerStart = null;
      if (distance > TAP_DISTANCE_PX) {
        setPaused(true); // dragged with the finger: it stays where it was left, paused
        position = scrollWindow.scrollTop;
        return;
      }
      if (finished()) {
        setFinished(false);
        setPaused(false);
        position = 0;
        scrollWindow.scrollTop = 0;
        startAt = performance.now() + RESTART_DELAY_MS;
      } else {
        setPaused((value) => !value);
        position = scrollWindow.scrollTop;
      }
    };
    const onScroll = () => {
      if (pointerStart) setPaused(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose();
    };
    scrollWindow.addEventListener("pointerdown", onPointerDown);
    scrollWindow.addEventListener("pointerup", onPointerUp);
    scrollWindow.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    speedHandler = (faster: boolean) => {
      speed = clampSpeed(speed * (faster ? SPEED_STEP : 1 / SPEED_STEP));
      savePreference(STORAGE_KEYS.readerSpeed, speed.toFixed(2));
      props.onToast(speed > 1.02 ? "Más rápido" : speed < 0.98 ? "Más lento" : "Velocidad normal", 900);
    };

    return () => {
      released = true;
      cancelAnimationFrame(frame);
      clearInterval(backup);
      void wakeLock
        ?.release()
        .catch((releaseError: unknown) => console.warn("lite:teleprompter wake lock", releaseError));
      keepAwakeVideo.pause?.();
      scrollWindow.removeEventListener("pointerdown", onPointerDown);
      scrollWindow.removeEventListener("pointerup", onPointerUp);
      scrollWindow.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  return (
    <div class={styles.reader} role="dialog" aria-modal="true" aria-label="Leer mientras grabo">
      <div class={styles.readerHeader}>
        <span>{scriptPlainText(props.text.title)}</span>
        <button type="button" onClick={() => props.onClose()}>
          Listo
        </button>
      </div>
      <div class={styles.readerWindow} ref={(element) => (scrollWindow = element)}>
        <div class={styles.readerText} ref={(element) => (textBox = element)}>
          <For each={props.text.hooks}>
            {(hook, index) => (
              <p class={styles.readerHook}>
                <Show when={props.text.hooks.length > 1}>
                  <small>
                    Gancho {index() + 1} de {props.text.hooks.length}
                  </small>
                </Show>
                <span innerHTML={scriptRichText(hook)} />
              </p>
            )}
          </For>
          <For each={props.text.lines}>{(line) => <p innerHTML={scriptRichText(line)} />}</For>
        </div>
      </div>
      <div class={styles.readerFooter}>
        <button type="button" aria-label="Más lento" onClick={() => speedHandler(false)}>
          −
        </button>
        <p>{caption()}</p>
        <button type="button" aria-label="Más rápido" onClick={() => speedHandler(true)}>
          +
        </button>
      </div>
      <video ref={(element) => (keepAwakeVideo = element)} muted playsinline loop src={KEEP_AWAKE_VIDEO} />
    </div>
  );
}
