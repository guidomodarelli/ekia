/**
 * The player: the video with the exact shape of the video (no black bars), as large as fits in its place, the camera
 * bubble when there is one, the drawing layer, the pinned comment's popover, the cover before playing and the controls
 * that hide while it plays. It also counts the view the first time it plays and repeats the loop.
 */
import { Show, createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { DrawingLayer } from "../drawing/drawing-layer.tsx";
import { PinPopover } from "../drawing/pin-popover.tsx";
import { fitFrame } from "../model/drawing.ts";
import { WIDE_LAYOUT_QUERY, mediaMatches } from "../model/media-query.ts";
import { useReview } from "../state/review-context.ts";
import { installReviewFullscreen } from "./fullscreen/install.ts";
import { fullscreenButtonsState, type FullscreenButtonsState, type FullscreenMode } from "./fullscreen/messages.ts";
import { PlayerControls, SpeedMenu } from "./player-controls.tsx";
import { PlayerIcon } from "./player-icons.tsx";
import styles from "./player.module.css";

/** While it plays, the controls hide after this long without moving the mouse. */
const CONTROLS_IDLE_MS = 2500;
/** With a drawing tool, the controls come back only in this strip at the bottom of the video. */
const CONTROLS_STRIP_PX = 72;
/** On the phone and narrow windows the player takes at most this share of the screen's height. */
const NARROW_MAX_HEIGHT_SHARE = 0.78;
/** The player never gets shorter than this (a very low window). */
const MIN_PLAYER_HEIGHT_PX = 140;
/** The camera bubble's width for each size the recorder saved. */
const CAMERA_SIZES: Readonly<Record<string, string>> = { S: "14%", M: "20%", L: "28%" };
/** The camera's width for the size the video was saved with (an unknown one is the middle size). */
const cameraWidth = (size: string | undefined) => CAMERA_SIZES[size ?? "M"] ?? "20%";
/** The camera follows the screen video within this many seconds. */
const CAMERA_DRIFT_SECONDS = 0.2;

/**
 * On the computer the column has a fixed height: the player gets what its siblings (the legend, the timecode, the
 * loop, the shortcuts) leave.
 *
 * @param place the player's place, a child of the column.
 * @returns the height left for the player, in px.
 */
function heightLeftInColumn(place: HTMLElement): number {
  const column = place.parentElement;
  if (!column) return place.clientHeight;
  let taken = 0;
  for (const child of column.children) {
    if (child === place || !(child instanceof HTMLElement)) continue;
    const style = getComputedStyle(child);
    taken += child.offsetHeight + parseFloat(style.marginTop || "0") + parseFloat(style.marginBottom || "0");
  }
  return column.clientHeight - taken;
}

/**
 * The player.
 *
 * @returns the player and its place.
 */
export function VideoPlayer(): JSX.Element {
  const review = useReview();
  const playback = review.playback;
  const [size, setSize] = createSignal<{ width: number; height: number } | null>(null);
  const [stageSize, setStageSize] = createSignal({ width: 0, height: 0 });
  const [mode, setMode] = createSignal<FullscreenMode>("normal");
  const [buttons, setButtons] = createSignal<FullscreenButtonsState>(fullscreenButtonsState("normal"));
  const [controlsHidden, setControlsHidden] = createSignal(false);
  let place: HTMLDivElement | undefined;
  let player: HTMLDivElement | undefined;
  let stage: HTMLDivElement | undefined;
  let video: HTMLVideoElement | undefined;
  let camera: HTMLVideoElement | undefined;
  let controls: HTMLDivElement | undefined;
  let scrubbing = false;

  const aspectRatio = createMemo(() => {
    const natural = playback.videoSize();
    if (natural) return natural.width / natural.height;
    const meta = review.meta();
    return meta.w && meta.h ? meta.w / meta.h : 16 / 9;
  });
  const frame = createMemo(() => fitFrame(stageSize().width, stageSize().height, aspectRatio()));

  /** The largest player with the video's shape that fits its place (on the phone, 78 % of the screen's height). */
  const fit = (): void => {
    if (!place || mode() !== "normal") {
      setSize(null);
      return;
    }
    const ratio = aspectRatio();
    const maxWidth = place.clientWidth;
    const maxHeight = mediaMatches(WIDE_LAYOUT_QUERY)
      ? heightLeftInColumn(place)
      : Math.round(innerHeight * NARROW_MAX_HEIGHT_SHARE);
    let width = maxWidth;
    let height = width / ratio;
    if (height > maxHeight) {
      height = Math.max(MIN_PLAYER_HEIGHT_PX, maxHeight);
      width = height * ratio;
    }
    width = Math.floor(Math.min(width, maxWidth));
    if (width > 0) setSize({ width, height: Math.round(width / ratio) });
  };

  const measureStage = (): void => {
    if (stage) setStageSize({ width: stage.clientWidth, height: stage.clientHeight });
  };

  const onResize = (): void => {
    fit();
    measureStage();
  };
  /** A control in use (the mouse over them, a menu open, the bar dragged) keeps the controls on screen. */
  const controlsBusy = (): boolean => !!controls?.matches(":hover") || !!controls?.querySelector("[data-busy]");
  const hideControls = (): void => {
    if (!controlsBusy()) setControlsHidden(true);
  };

  createEffect(
    () => [aspectRatio(), mode()] as const,
    () => {
      fit();
      requestAnimationFrame(measureStage);
    },
  );

  onSettled(() => {
    if (!video || !player || !stage || !place) return;
    const element = video;
    const playerElement = player;
    const detach = playback.attach(element);
    const installed = installReviewFullscreen({
      player: playerElement,
      video: element,
      onModeChange: (nextMode, nextButtons) => {
        setMode(nextMode);
        setButtons(nextButtons);
      },
      onBrowserUnavailable: (message) => review.toast(message, 6000),
    });
    review.setFullscreen(installed.controller);

    // the size follows its place; ResizeObserver is in every browser Felia supports (jsdom, in the tests, has none)
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            fit();
            measureStage();
          })
        : null;
    observer?.observe(place.parentElement ?? place);
    observer?.observe(stage);
    addEventListener("resize", onResize);
    void document.fonts?.ready.then(onResize);

    // the progress (time, bar, transcript) while it plays or while the bar is dragged, and the loop
    let progressFrame = 0;
    const tick = (): void => {
      if (!element.paused || scrubbing) playback.sync();
      const loop = review.loop();
      if (loop && !element.paused && element.currentTime >= loop.to) playback.seek(loop.from);
      progressFrame = requestAnimationFrame(tick);
    };
    progressFrame = requestAnimationFrame(tick);

    // the first play counts a view
    let counted = false;
    const countView = (): void => {
      if (counted) return;
      counted = true;
      review.calls
        .countView()
        .catch((viewError: unknown) =>
          console.warn(`video-page:countView no contó la vista de ${review.vid}`, viewError),
        );
    };

    // the controls show when paused or when the mouse moves; while it plays they hide after a while
    let idleTimer = 0;
    const showControls = (): void => {
      setControlsHidden(false);
      clearTimeout(idleTimer);
      if (!element.paused) idleTimer = window.setTimeout(hideControls, CONTROLS_IDLE_MS);
    };
    const onPointerMove = (event: PointerEvent): void => {
      if (review.tool()) {
        const bottom = playerElement.getBoundingClientRect().bottom;
        if (event.clientY < bottom - CONTROLS_STRIP_PX && !controlsBusy()) {
          clearTimeout(idleTimer);
          setControlsHidden(true);
        } else showControls();
        return;
      }
      showControls();
    };
    const onPointerDown = (): void => {
      if (!review.tool()) showControls();
    };
    const onPointerLeave = (): void => {
      clearTimeout(idleTimer);
      if (!element.paused || review.tool()) idleTimer = window.setTimeout(hideControls, 600);
    };
    const onPlay = (): void => {
      review.uncover();
      if (review.tool()) review.chooseTool(null);
      countView();
      showControls();
    };
    const onPause = (): void => {
      clearTimeout(idleTimer);
      if (!review.tool()) setControlsHidden(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.target as HTMLElement).closest?.("input,textarea")) showControls();
    };
    playerElement.addEventListener("pointermove", onPointerMove);
    playerElement.addEventListener("pointerdown", onPointerDown);
    playerElement.addEventListener("pointerleave", onPointerLeave);
    playerElement.addEventListener("focusin", showControls);
    element.addEventListener("play", onPlay);
    element.addEventListener("pause", onPause);
    document.addEventListener("keydown", onKey);

    // WebM without duration: the browser computes it once it is asked for the end
    const fixDuration = (): void => {
      if (element.duration !== Infinity) return;
      const back = (): void => {
        element.removeEventListener("timeupdate", back);
        element.currentTime = 0;
      };
      element.addEventListener("timeupdate", back);
      element.currentTime = 1e7;
    };
    element.addEventListener("loadedmetadata", fixDuration);

    // the camera bubble follows the screen video
    let cameraTimer = 0;
    const cameraListeners: [string, () => void][] = [];
    if (camera) {
      const bubble = camera;
      const sync = (): void => {
        if (Math.abs(bubble.currentTime - element.currentTime) > CAMERA_DRIFT_SECONDS)
          bubble.currentTime = element.currentTime;
      };
      cameraListeners.push(
        [
          "play",
          () => {
            sync();
            bubble.play()?.catch((playError: unknown) => console.warn("video-page:camera no arrancó", playError));
          },
        ],
        ["pause", () => bubble.pause()],
        ["seeked", sync],
        ["ratechange", () => (bubble.playbackRate = element.playbackRate)],
      );
      for (const [name, listener] of cameraListeners) element.addEventListener(name, listener);
      cameraTimer = window.setInterval(() => {
        if (!element.paused) sync();
      }, 700);
    }

    return () => {
      detach();
      installed.dispose();
      review.setFullscreen(null);
      observer?.disconnect();
      removeEventListener("resize", onResize);
      cancelAnimationFrame(progressFrame);
      clearTimeout(idleTimer);
      clearInterval(cameraTimer);
      playerElement.removeEventListener("pointermove", onPointerMove);
      playerElement.removeEventListener("pointerdown", onPointerDown);
      playerElement.removeEventListener("pointerleave", onPointerLeave);
      playerElement.removeEventListener("focusin", showControls);
      element.removeEventListener("play", onPlay);
      element.removeEventListener("pause", onPause);
      element.removeEventListener("loadedmetadata", fixDuration);
      for (const [name, listener] of cameraListeners) element.removeEventListener(name, listener);
      document.removeEventListener("keydown", onKey);
    };
  });

  return (
    <div ref={(element) => (place = element)} class={styles.place}>
      <div
        ref={(element) => (player = element)}
        class={[
          styles.player,
          { [styles.controlsHidden ?? ""]: controlsHidden(), [styles.playing ?? ""]: !playback.paused() },
        ]}
        style={{ width: size() ? `${size()?.width}px` : undefined }}
      >
        <div
          ref={(element) => (stage = element)}
          class={styles.stage}
          style={{ height: size() ? `${size()?.height}px` : undefined }}
        >
          <video
            ref={(element) => (video = element)}
            class={styles.video}
            src={`/raw/${review.vid}`}
            poster={`/thumb/${review.vid}`}
            preload="metadata"
            playsinline
            disablepictureinpicture
            onClick={() => {
              if (!review.tool()) playback.togglePlay();
            }}
            onDblClick={(event) => {
              if (review.tool()) return;
              event.preventDefault();
              void review.fullscreen()?.toggleFromDoubleClick();
            }}
          />
          <Show when={review.meta().cam}>
            <div class={styles.camera} style={{ width: cameraWidth(review.meta().camSize) }}>
              <video
                ref={(element) => (camera = element)}
                src={`/cam/${review.vid}`}
                muted
                playsinline
                preload="auto"
                aria-hidden="true"
              />
            </div>
          </Show>
          <DrawingLayer frame={frame()} />
          <Show when={review.pinOpen()}>
            <PinPopover frame={frame()} stageWidth={stageSize().width} stageHeight={stageSize().height} />
          </Show>
          <Show when={review.covered()}>
            <div class={styles.cover} onClick={() => playback.play()}>
              <button
                type="button"
                class={styles.bigPlay}
                aria-label="Reproducir"
                onClick={(event) => {
                  event.stopPropagation();
                  playback.play();
                }}
              >
                <PlayerIcon name="play" />
              </button>
              <SpeedMenu cover />
            </div>
          </Show>
        </div>
        <div ref={(element) => (controls = element)} class={styles.controlsBox}>
          <PlayerControls
            mode={mode()}
            buttons={buttons()}
            player={() => player}
            onScrub={(value) => (scrubbing = value)}
          />
        </div>
      </div>
    </div>
  );
}
