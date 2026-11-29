/**
 * The player: the video with the exact shape of the video (no black bars), as large as fits in its place, the camera
 * bubble when there is one, the drawing layer, the pinned comment's popover, the cover before playing and the controls
 * that hide while it plays. It also counts the view the first time it plays and repeats the loop.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "cn";
import { DrawingLayer } from "../drawing/drawing-layer.tsx";
import { PinPopover } from "../drawing/pin-popover.tsx";
import { fitFrame } from "../model/drawing.ts";
import { WIDE_LAYOUT_QUERY, mediaMatches } from "../model/media-query.ts";
import type { VideoMeta } from "../model/video-meta.ts";
import type { PlaybackState } from "../state/playback.ts";
import { usePlayback, useReview, useReviewValue, useVideoMeta } from "../state/review-context.tsx";
import { WINDOW_FILL_PLAYER_CLASS } from "./fullscreen/dom-ports.ts";
import { installReviewFullscreen } from "./fullscreen/install.ts";
import { fullscreenButtonsState, type FullscreenButtonsState, type FullscreenMode } from "./fullscreen/messages.ts";
import { PlayerControls, SpeedMenu } from "./player-controls.tsx";
import { PlayerIcon } from "./player-icons.tsx";

/** While it plays, the controls hide after this long without moving the mouse. */
const CONTROLS_IDLE_MS = 2500;
/** After the mouse leaves the player, the controls hide after this long. */
const CONTROLS_LEAVE_MS = 600;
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
/** The camera follows the screen video within this many seconds, checking this often while it plays. */
const CAMERA_DRIFT_SECONDS = 0.2;
const CAMERA_CHECK_MS = 700;

/** A width and a height in px. */
interface Size {
  width: number;
  height: number;
}

/**
 * The video's shape: the one the video reports or, until it loads, the saved one (16:9 when nothing says).
 *
 * @param videoSize what the video reports.
 * @param meta the saved meta.
 * @returns width / height.
 */
function aspectRatioOf(videoSize: PlaybackState["videoSize"], meta: VideoMeta): number {
  if (videoSize) return videoSize.width / videoSize.height;
  return meta.w && meta.h ? meta.w / meta.h : 16 / 9;
}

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
 * The largest player with the video's shape that fits its place (on the phone, 78 % of the screen's height).
 *
 * @param place the player's place.
 * @param ratio the video's shape.
 * @returns the size, or `null` while the place has no width.
 */
function fittedSize(place: HTMLElement, ratio: number): Size | null {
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
  return width > 0 ? { width, height: Math.round(width / ratio) } : null;
}

/**
 * The player.
 *
 * @returns the player and its place.
 */
export function VideoPlayer() {
  const review = useReview();
  const { meta } = useVideoMeta();
  const videoSize = usePlayback((state) => state.videoSize);
  const paused = usePlayback((state) => state.paused);
  const pinOpen = useReviewValue((state) => state.pinOpen);
  const covered = useReviewValue((state) => state.covered);
  const [size, setSize] = useState<Size | null>(null);
  const [stageSize, setStageSize] = useState<Size>({ width: 0, height: 0 });
  const [mode, setMode] = useState<FullscreenMode>("normal");
  const [buttons, setButtons] = useState<FullscreenButtonsState>(fullscreenButtonsState("normal"));
  const [controlsHidden, setControlsHidden] = useState(false);
  const placeRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const modeRef = useRef<FullscreenMode>("normal");

  const aspectRatio = aspectRatioOf(videoSize, meta);
  const frame = fitFrame(stageSize.width, stageSize.height, aspectRatio);

  // the size follows the video's shape and the fullscreen mode
  useLayoutEffect(() => {
    const place = placeRef.current;
    setSize(place && mode === "normal" ? fittedSize(place, aspectRatio) : null);
    const measure = requestAnimationFrame(() => {
      const stage = stageRef.current;
      if (stage) setStageSize({ width: stage.clientWidth, height: stage.clientHeight });
    });
    return () => cancelAnimationFrame(measure);
  }, [aspectRatio, mode]);

  useEffect(() => {
    const element = videoRef.current;
    const playerElement = playerRef.current;
    const stage = stageRef.current;
    const place = placeRef.current;
    const controls = controlsRef.current;
    if (!element || !playerElement || !stage || !place) return;
    const playback = review.playback;
    const detach = playback.attach(element);
    const installed = installReviewFullscreen({
      player: playerElement,
      video: element,
      onModeChange: (nextMode, nextButtons) => {
        modeRef.current = nextMode;
        setMode(nextMode);
        setButtons(nextButtons);
      },
      onBrowserUnavailable: (message) => review.toast(message, 6000),
    });
    review.setFullscreen(installed.controller);

    const refit = (): void => {
      const ratio = aspectRatioOf(playback.state().videoSize, review.meta());
      setSize(modeRef.current === "normal" ? fittedSize(place, ratio) : null);
      setStageSize({ width: stage.clientWidth, height: stage.clientHeight });
    };
    // the size follows its place; ResizeObserver is in every browser Felia supports (jsdom, in the tests, has none)
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(refit) : null;
    observer?.observe(place.parentElement ?? place);
    observer?.observe(stage);
    addEventListener("resize", refit);
    void document.fonts?.ready.then(refit);

    // the progress (time, bar, transcript) while it plays or while the bar is dragged, and the loop
    let progressFrame = 0;
    const tick = (): void => {
      if (!element.paused || scrubbingRef.current) playback.sync();
      const loop = review.state().loop;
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

    // the controls show when paused or when the mouse moves; while it plays they hide after a while. A control in use
    // (the mouse over them, a menu open, the bar dragged) keeps them on screen.
    const controlsBusy = (): boolean => !!controls?.matches(":hover") || !!controls?.querySelector("[data-busy]");
    const hideControls = (): void => {
      if (!controlsBusy()) setControlsHidden(true);
    };
    let idleTimer = 0;
    const showControls = (): void => {
      setControlsHidden(false);
      clearTimeout(idleTimer);
      if (!element.paused) idleTimer = window.setTimeout(hideControls, CONTROLS_IDLE_MS);
    };
    const onPointerMove = (event: PointerEvent): void => {
      if (review.state().tool) {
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
      if (!review.state().tool) showControls();
    };
    const onPointerLeave = (): void => {
      clearTimeout(idleTimer);
      if (!element.paused || review.state().tool) idleTimer = window.setTimeout(hideControls, CONTROLS_LEAVE_MS);
    };
    const onPlay = (): void => {
      review.uncover();
      if (review.state().tool) review.chooseTool(null);
      countView();
      showControls();
    };
    const onPause = (): void => {
      clearTimeout(idleTimer);
      if (!review.state().tool) setControlsHidden(false);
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

    return () => {
      detach();
      installed.dispose();
      review.setFullscreen(null);
      observer?.disconnect();
      removeEventListener("resize", refit);
      cancelAnimationFrame(progressFrame);
      clearTimeout(idleTimer);
      playerElement.removeEventListener("pointermove", onPointerMove);
      playerElement.removeEventListener("pointerdown", onPointerDown);
      playerElement.removeEventListener("pointerleave", onPointerLeave);
      playerElement.removeEventListener("focusin", showControls);
      element.removeEventListener("play", onPlay);
      element.removeEventListener("pause", onPause);
      element.removeEventListener("loadedmetadata", fixDuration);
      document.removeEventListener("keydown", onKey);
    };
  }, [review]);

  // the camera bubble follows the screen video
  const hasCamera = !!meta.cam;
  useEffect(() => {
    const element = videoRef.current;
    const bubble = cameraRef.current;
    if (!hasCamera || !element || !bubble) return;
    const sync = (): void => {
      if (Math.abs(bubble.currentTime - element.currentTime) > CAMERA_DRIFT_SECONDS)
        bubble.currentTime = element.currentTime;
    };
    const listeners: [string, () => void][] = [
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
    ];
    for (const [name, listener] of listeners) element.addEventListener(name, listener);
    const cameraTimer = window.setInterval(() => {
      if (!element.paused) sync();
    }, CAMERA_CHECK_MS);
    return () => {
      clearInterval(cameraTimer);
      for (const [name, listener] of listeners) element.removeEventListener(name, listener);
    };
  }, [hasCamera]);

  const filling = mode !== "normal";

  return (
    <div ref={placeRef} className="flex w-full min-w-0 justify-center">
      <div
        ref={playerRef}
        data-controls-hidden={controlsHidden ? "" : undefined}
        data-idle={controlsHidden && !paused ? "" : undefined}
        style={{ width: size ? `${size.width}px` : undefined }}
        className={cn(
          "group/player relative flex max-w-full flex-col overflow-hidden rounded-xl bg-black",
          // the browser's fullscreen sizes the player itself (its own stylesheet fills the screen)
          mode === "browser" && "rounded-none",
          // «Llenar la ventana» (its button and V): the player covers the browser window, without the browser's fullscreen
          mode === "window" && [
            WINDOW_FILL_PLAYER_CLASS,
            "fixed inset-0 z-(--layer-drawer) m-0 max-w-none rounded-none",
          ],
        )}
      >
        <div
          ref={stageRef}
          style={{ height: size ? `${size.height}px` : undefined }}
          className={cn(
            "relative flex-none bg-black group-data-idle/player:cursor-none",
            filling && "flex min-h-0 flex-1",
          )}
        >
          <video
            ref={videoRef}
            className="block size-full max-w-none bg-black object-contain"
            src={`/raw/${review.vid}`}
            poster={`/thumb/${review.vid}`}
            preload="metadata"
            playsInline
            disablePictureInPicture
            onClick={() => {
              if (!review.state().tool) review.playback.togglePlay();
            }}
            onDoubleClick={(event) => {
              if (review.state().tool) return;
              event.preventDefault();
              void review.state().fullscreen?.toggleFromDoubleClick();
            }}
          />
          {hasCamera ? (
            <div
              className="absolute bottom-[14%] left-[3%] aspect-square overflow-hidden rounded-full bg-black shadow-[0_0_0_3px_rgba(255,255,255,0.9),0_24px_60px_-12px_rgba(18,18,21,0.28)]"
              style={{ width: cameraWidth(meta.camSize) }}
            >
              <video
                ref={cameraRef}
                src={`/cam/${review.vid}`}
                muted
                playsInline
                preload="auto"
                aria-hidden="true"
                className="size-full object-cover"
              />
            </div>
          ) : null}
          <DrawingLayer frame={frame} />
          {pinOpen ? <PinPopover frame={frame} stageWidth={stageSize.width} stageHeight={stageSize.height} /> : null}
          {covered ? (
            <div
              className="absolute inset-0 z-(--layer-page-raised) flex cursor-pointer flex-col items-center justify-center gap-2.5 bg-black/28 sm:gap-4"
              onClick={() => review.playback.play()}
            >
              <button
                type="button"
                aria-label="Reproducir"
                className="flex size-16 cursor-pointer items-center justify-center rounded-full border-0 bg-white/94 text-ink shadow-[0_0_0_8px_rgba(255,255,255,0.22)] transition-transform duration-150 hover:scale-106 motion-reduce:transition-none sm:size-[92px] sm:shadow-[0_0_0_12px_rgba(255,255,255,0.22)] [&_svg]:ml-1 [&_svg]:size-[26px] sm:[&_svg]:ml-[5px] sm:[&_svg]:size-9"
                onClick={(event) => {
                  event.stopPropagation();
                  review.playback.play();
                }}
              >
                <PlayerIcon name="play" />
              </button>
              <SpeedMenu cover />
            </div>
          ) : null}
        </div>
        <div
          ref={controlsRef}
          className="absolute inset-x-0 bottom-0 z-(--layer-page-raised) transition-opacity duration-250 group-data-controls-hidden/player:pointer-events-none group-data-controls-hidden/player:opacity-0 motion-reduce:transition-none"
        >
          <PlayerControls
            mode={mode}
            buttons={buttons}
            player={() => playerRef.current}
            onScrub={(scrubbing) => {
              scrubbingRef.current = scrubbing;
            }}
          />
        </div>
      </div>
    </div>
  );
}
