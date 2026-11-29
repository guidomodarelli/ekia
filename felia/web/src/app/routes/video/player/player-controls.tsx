/**
 * The YouTube-style controls over the bottom of the video: the timeline (with each comment as a little bubble in its
 * author's color, a strip for a range, the frame under the mouse), play, the time, the volume that unfolds, the speed
 * menu and the two fullscreens. While a control is in use it carries `data-busy`, so the controls do not hide.
 */
import { For, Show, createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { HOVER_QUERY, mediaMatches } from "../model/media-query.ts";
import { clockTime, durationText } from "../model/time.ts";
import type { VideoComment } from "../model/video-meta.ts";
import { PLAYBACK_RATES, SHUTTLE_SPEEDS } from "../state/playback.ts";
import { listenForDismiss } from "../state/dismiss.ts";
import { useReview } from "../state/review-context.ts";
import type { FullscreenButtonsState, FullscreenMode } from "./fullscreen/messages.ts";
import { PlayerIcon } from "./player-icons.tsx";
import styles from "./player.module.css";
import { ariaFlag } from "../model/aria.ts";

/** The volume stays open this long after the mouse leaves it, so a diagonal move does not close it. */
const VOLUME_CLOSE_DELAY_MS = 350;
/** The speed menu stays this far from the player's edges. */
const MENU_MARGIN_PX = 8;
/** The frame preview's width over the bar, in px (a vertical video: its height). */
const PREVIEW_WIDTH_PX = 168;
const PREVIEW_VERTICAL_HEIGHT_PX = 120;

const canHover = (): boolean => mediaMatches(HOVER_QUERY);

/**
 * The speed: a «1×» button with a menu like YouTube's (✓ on the current speed and how long the video lasts at it), or
 * on the cover a card that unfolds the speeds.
 *
 * @param props `cover` for the card on the cover, and the player to keep the menu inside it.
 * @returns the control.
 */
export function SpeedMenu(props: { cover?: boolean; player?: () => HTMLElement | undefined }): JSX.Element {
  const review = useReview();
  const playback = review.playback;
  const [open, setOpen] = createSignal(false);
  const [shift, setShift] = createSignal(0);
  let box: HTMLDivElement | undefined;
  let button: HTMLButtonElement | undefined;
  let pop: HTMLDivElement | undefined;

  const shown = createMemo(() => {
    const shuttle = playback.shuttle();
    const speed = shuttle.direction ? shuttle.speed : playback.rate();
    return { speed, backward: shuttle.direction === -1 };
  });
  const savedLine = createMemo(() => {
    const duration = playback.duration();
    const rate = playback.rate();
    return !duration || rate === 1 ? null : { before: durationText(duration), after: durationText(duration / rate) };
  });

  /** The menu shows centered over the button; near the player's edge it moves just enough to stay inside. */
  const fitPop = (): void => {
    const player = props.player?.();
    if (!pop || !button || !player) return;
    const playerRect = player.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const center = buttonRect.left + buttonRect.width / 2;
    const left = center - pop.offsetWidth / 2;
    const right = center + pop.offsetWidth / 2;
    if (right > playerRect.right - MENU_MARGIN_PX) setShift(Math.round(playerRect.right - MENU_MARGIN_PX - right));
    else if (left < playerRect.left + MENU_MARGIN_PX) setShift(Math.round(playerRect.left + MENU_MARGIN_PX - left));
    else setShift(0);
  };

  // the J/L flash: stronger the faster it goes
  createEffect(
    () => playback.shuttle(),
    (shuttle) => {
      if (props.cover || !shuttle.direction || !button?.animate) return;
      const level = Math.max(0, (SHUTTLE_SPEEDS as readonly number[]).indexOf(shuttle.speed));
      const alpha = 0.22 + level * 0.08;
      const spread = 5 + level * 3;
      button.animate(
        [
          {
            boxShadow: `0 0 0 0 rgba(255,255,255,${alpha}),0 0 ${8 + level * 4}px rgba(255,255,255,${alpha})`,
            background: `rgba(241,240,247,${0.2 + level * 0.05})`,
            transform: `scale(${1.04 + level * 0.012})`,
          },
          {
            boxShadow: `0 0 0 ${spread}px rgba(255,255,255,0),0 0 0 rgba(255,255,255,0)`,
            background: "rgba(241,240,247,.12)",
            transform: "scale(1)",
          },
        ],
        { duration: 520 + level * 70, easing: "cubic-bezier(.2,.7,.3,1)" },
      );
    },
  );

  onSettled(() => {
    const stopDismiss = listenForDismiss(
      () => box,
      () => setOpen(false),
    );
    addEventListener("resize", fitPop);
    return () => {
      stopDismiss();
      removeEventListener("resize", fitPop);
    };
  });

  const label = (): string => `${shown().backward ? "◀ " : ""}${shown().speed}×`;

  const options = (): JSX.Element => (
    <div class={styles.speedOptions} role="group" aria-label="Velocidad">
      <For each={PLAYBACK_RATES}>
        {(rate) => (
          <button
            type="button"
            class={[styles.speedOption, { [styles.speedOptionOn ?? ""]: !shown().backward && shown().speed === rate }]}
            aria-pressed={ariaFlag(!shown().backward && shown().speed === rate)}
            onClick={(event) => {
              event.stopPropagation();
              playback.setRate(rate);
              setOpen(false);
              event.currentTarget.blur();
            }}
          >
            {rate}×
          </button>
        )}
      </For>
    </div>
  );

  const saved = (): JSX.Element => (
    <Show when={savedLine()}>
      {(line) => (
        <div class={styles.speedSaved}>
          <s>{line().before}</s>Dura {line().after}
        </div>
      )}
    </Show>
  );

  return (
    <div
      ref={(element) => (box = element)}
      class={[styles.speed, { [styles.speedCover ?? ""]: !!props.cover, [styles.speedOpen ?? ""]: open() }]}
      data-busy={open() ? "" : undefined}
      onMouseEnter={fitPop}
    >
      <Show
        when={props.cover}
        fallback={
          <>
            <button
              ref={(element) => (button = element)}
              type="button"
              class={styles.speedButton}
              aria-label={`Velocidad: ${label()}`}
              aria-expanded={ariaFlag(open())}
              data-tip="Velocidad"
              onClick={(event) => {
                event.stopPropagation();
                if (!canHover()) setOpen(!open());
                requestAnimationFrame(fitPop);
              }}
            >
              {label()}
            </button>
            <div ref={(element) => (pop = element)} class={styles.speedPop} style={{ "--corrimiento": `${shift()}px` }}>
              <p class={styles.speedTitle}>Velocidad</p>
              {options()}
              {saved()}
            </div>
          </>
        }
      >
        <div
          class={styles.speedCard}
          onClick={(event) => {
            event.stopPropagation();
            if (!canHover()) setOpen(!open());
          }}
        >
          <div class={styles.speedHead}>
            <PlayerIcon name="gauge" />
            <span>{label()}</span>
          </div>
          {options()}
          {saved()}
        </div>
      </Show>
    </div>
  );
}

/**
 * The timeline: click or drag to go to a moment; the time (and, with a mouse, the frame) under the pointer; each
 * comment marked on it.
 *
 * @param props the player (for the preview) and whether a drag is happening, to tell the progress loop.
 * @returns the bar.
 */
function TimelineBar(props: { onScrub: (scrubbing: boolean) => void }): JSX.Element {
  const review = useReview();
  const playback = review.playback;
  const [hover, setHover] = createSignal<{ x: number; seconds: number } | null>(null);
  const [dragging, setDragging] = createSignal(false);
  const [previewReady, setPreviewReady] = createSignal(false);
  let bar: HTMLDivElement | undefined;
  let tip: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let previewVideo: HTMLVideoElement | undefined;
  let wanted: number | null = null;
  let previewBusy = false;
  let wasPlaying = false;

  const progress = (): number => {
    const duration = playback.duration();
    return duration ? Math.min(1, playback.currentTime() / duration) : 0;
  };
  const position = (event: PointerEvent): number => {
    const rect = bar?.getBoundingClientRect();
    if (!rect?.width) return 0;
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  };
  const markers = createMemo(() => (review.meta().comments ?? []).filter((comment) => review.isVisible(comment)));
  const percent = (seconds: number): string => `${(seconds / (playback.duration() || 1)) * 100}%`;

  const seekPreview = (): void => {
    if (wanted == null || !previewReady() || !previewVideo) return;
    previewBusy = true;
    previewVideo.currentTime = wanted;
    wanted = null;
  };

  const showTip = (event: PointerEvent): void => {
    const fraction = position(event);
    const width = bar?.clientWidth ?? 0;
    const tipWidth = tip?.offsetWidth || 40;
    setHover({
      x: Math.min(width - tipWidth / 2, Math.max(tipWidth / 2, fraction * width)),
      seconds: fraction * playback.duration(),
    });
    if (!dragging() && previewVideo) {
      wanted = fraction * playback.duration();
      if (!previewBusy) seekPreview();
    }
  };

  const stopDrag = (): void => {
    if (!dragging()) return;
    setDragging(false);
    props.onScrub(false);
    if (wasPlaying) playback.play();
  };

  const goTo = (comment: VideoComment) => (event: MouseEvent) => {
    event.stopPropagation();
    review.goToComment(comment);
  };

  return (
    <div
      ref={(element) => (bar = element)}
      class={[styles.bar, { [styles.barDragging ?? ""]: dragging() }]}
      role="slider"
      aria-label="Línea de tiempo"
      aria-valuemin={0}
      aria-valuemax={Math.round(playback.duration())}
      aria-valuenow={Math.round(playback.currentTime())}
      aria-valuetext={`${clockTime(playback.currentTime())} de ${clockTime(playback.duration())}`}
      tabindex="-1"
      data-busy={dragging() ? "" : undefined}
      onPointerDown={(event) => {
        const duration = playback.duration();
        if (!duration) return;
        review.uncover();
        setDragging(true);
        props.onScrub(true);
        wasPlaying = !playback.paused();
        playback.pause();
        bar?.setPointerCapture?.(event.pointerId);
        playback.seek(position(event) * duration);
        showTip(event);
      }}
      onPointerMove={(event) => {
        showTip(event);
        if (dragging()) playback.seek(position(event) * playback.duration());
      }}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
      onPointerLeave={() => setHover(null)}
    >
      <div class={styles.track} />
      <div
        class={styles.buffered}
        style={{ width: `${Math.min(1, playback.buffered() / (playback.duration() || 1)) * 100}%` }}
      />
      <div class={styles.played} style={{ width: `${progress() * 100}%` }} />
      <div class={styles.markers}>
        <For each={markers()}>
          {(comment) => (
            <button
              type="button"
              class={comment.out != null ? styles.markRange : styles.markPoint}
              style={{
                left: percent(comment.t),
                width: comment.out != null ? `max(0.6%, ${percent(comment.out - comment.t)})` : undefined,
                background: comment.color || "#f1f0f7",
              }}
              title={`${comment.name}: ${comment.text || "(dibujo)"}`}
              aria-label={`${comment.name}: ${comment.text || "(dibujo)"}`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={goTo(comment)}
            />
          )}
        </For>
        <Show when={review.draft.tin != null}>
          <span
            class={styles.markRange}
            style={{
              left: percent(review.draft.tin ?? 0),
              width: `max(0.4%, ${percent((review.draft.tout ?? review.draft.tin ?? 0) - (review.draft.tin ?? 0))})`,
              background: review.myColor(),
              opacity: 0.55,
              "pointer-events": "none",
            }}
          />
        </Show>
      </div>
      <div class={styles.thumb} style={{ left: `${progress() * 100}%` }} />
      <div
        ref={(element) => (tip = element)}
        class={[styles.tip, { [styles.tipShown ?? ""]: !!hover() }]}
        style={{ left: `${hover()?.x ?? 0}px` }}
      >
        <Show when={canHover()}>
          <canvas
            ref={(element) => (canvas = element)}
            class={[styles.preview, { [styles.previewShown ?? ""]: previewReady() && !!hover() }]}
          />
          <video
            ref={(element) => {
              previewVideo = element;
              element.addEventListener("loadedmetadata", () => {
                if (!canvas) return;
                const ratio = element.videoWidth / element.videoHeight || 16 / 9;
                canvas.width = PREVIEW_WIDTH_PX;
                canvas.height = Math.round(PREVIEW_WIDTH_PX / ratio);
                if (ratio < 1) {
                  canvas.width = Math.round(PREVIEW_VERTICAL_HEIGHT_PX * ratio);
                  canvas.height = PREVIEW_VERTICAL_HEIGHT_PX;
                  canvas.style.width = `${canvas.width}px`;
                }
                setPreviewReady(true);
              });
              element.addEventListener("seeked", () => {
                canvas?.getContext("2d")?.drawImage(element, 0, 0, canvas.width, canvas.height);
                previewBusy = false;
                seekPreview();
              });
            }}
            class={styles.previewSource}
            src={`/raw/${review.vid}`}
            muted
            playsinline
            preload="metadata"
            aria-hidden="true"
          />
        </Show>
        <span>{clockTime(hover()?.seconds ?? 0)}</span>
      </div>
    </div>
  );
}

/**
 * The controls.
 *
 * @param props the fullscreen buttons' state and the player (for the speed menu), and the scrub to tell the player.
 * @returns the controls.
 */
export function PlayerControls(props: {
  mode: FullscreenMode;
  buttons: FullscreenButtonsState;
  player: () => HTMLElement | undefined;
  onScrub: (scrubbing: boolean) => void;
}): JSX.Element {
  const review = useReview();
  const playback = review.playback;
  const [volumeOpen, setVolumeOpen] = createSignal(false);
  let volumeTimer = 0;
  let draggingVolume = false;
  let volumeBox: HTMLDivElement | undefined;
  const silent = (): boolean => playback.muted() || playback.volume() === 0;

  /** The volume stays open while it is dragged, even if the mouse leaves; when it is let go, it closes as usual. */
  const release = (): void => {
    if (!draggingVolume) return;
    draggingVolume = false;
    if (!volumeBox?.matches(":hover")) closeVolumeLater();
  };
  const escape = (event: KeyboardEvent): void => {
    if (event.key === "Escape") setVolumeOpen(false);
  };

  onSettled(() => {
    addEventListener("pointerup", release);
    addEventListener("pointercancel", release);
    addEventListener("keydown", escape);
    return () => {
      clearTimeout(volumeTimer);
      removeEventListener("pointerup", release);
      removeEventListener("pointercancel", release);
      removeEventListener("keydown", escape);
    };
  });

  const openVolume = (): void => {
    clearTimeout(volumeTimer);
    setVolumeOpen(true);
  };
  const closeVolumeLater = (): void => {
    clearTimeout(volumeTimer);
    if (!draggingVolume) volumeTimer = window.setTimeout(() => setVolumeOpen(false), VOLUME_CLOSE_DELAY_MS);
  };

  const fullscreen = (): ReturnType<typeof review.fullscreen> => review.fullscreen();

  return (
    <div class={styles.controls} onClick={(event) => (event.target as HTMLElement).closest("button")?.blur()}>
      <TimelineBar onScrub={(scrubbing) => props.onScrub(scrubbing)} />
      <div class={styles.row}>
        <button
          type="button"
          class={`${styles.control} ${styles.firstControl}`}
          aria-label={playback.paused() ? "Reproducir" : "Pausar"}
          data-tip={playback.paused() ? "Reproducir (k)" : "Pausar (k)"}
          onClick={() => playback.togglePlay()}
        >
          <PlayerIcon name={playback.paused() ? "play" : "pause"} />
        </button>
        <span class={styles.time}>
          {clockTime(playback.currentTime())} / {clockTime(playback.duration())}
        </span>
        <span class={styles.spacer} />
        <div
          ref={(element) => (volumeBox = element)}
          class={[styles.volume, { [styles.volumeOpen ?? ""]: volumeOpen() }]}
          data-busy={volumeOpen() ? "" : undefined}
          onPointerEnter={openVolume}
          onPointerLeave={closeVolumeLater}
        >
          <button
            type="button"
            class={styles.control}
            aria-label={silent() ? "Activar sonido" : "Silenciar"}
            data-tip={silent() ? "Activar sonido (m)" : "Silenciar (m)"}
            onClick={() => playback.toggleMute()}
          >
            <PlayerIcon name={silent() ? "muted" : "volume"} />
          </button>
          <div class={styles.volumePop}>
            <input
              class={styles.volumeSlider}
              type="range"
              min="0"
              max="1"
              step="0.05"
              aria-label="Volumen"
              value={playback.muted() ? 0 : playback.volume()}
              style={{ "--lleno": `${(playback.muted() ? 0 : playback.volume()) * 100}%` }}
              onInput={(event) => playback.setVolume(Number(event.currentTarget.value))}
              onPointerDown={(event) => {
                draggingVolume = true;
                openVolume();
                event.currentTarget.setPointerCapture?.(event.pointerId);
              }}
            />
          </div>
        </div>
        <SpeedMenu player={props.player} />
        <button
          type="button"
          class={`${styles.control} ${styles.fillWindowButton}`}
          aria-label={props.buttons.window.label}
          aria-pressed={ariaFlag(props.buttons.window.pressed)}
          data-tip={props.buttons.window.label}
          onClick={() => void fullscreen()?.toggleWindow()}
        >
          <PlayerIcon name={props.mode === "window" ? "fillWindowExit" : "fillWindow"} />
        </button>
        <button
          type="button"
          class={`${styles.control} ${styles.lastControl}`}
          aria-label={props.buttons.browser.label}
          aria-pressed={ariaFlag(props.buttons.browser.pressed)}
          data-tip={props.buttons.browser.label}
          onClick={() => void fullscreen()?.toggleBrowser()}
        >
          <PlayerIcon name={props.mode === "browser" ? "fullscreenExit" : "fullscreen"} />
        </button>
      </div>
    </div>
  );
}
