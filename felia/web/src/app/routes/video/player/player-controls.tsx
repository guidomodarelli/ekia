/**
 * The YouTube-style controls over the bottom of the video: the timeline (with each comment as a little bubble in its
 * author's color, a strip for a range, the frame under the mouse), play, the time, the volume that unfolds, the speed
 * menu and the two fullscreens. While a control is in use it carries `data-busy`, so the controls do not hide. They
 * float over the video, so they carry their own dark gradient and menus.
 */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cn } from "cn";
import { HOVER_QUERY, mediaMatches } from "../model/media-query.ts";
import { clockTime, durationText } from "../model/time.ts";
import { colorForName, type VideoComment } from "../model/video-meta.ts";
import { PLAYBACK_RATES, SHUTTLE_SPEEDS } from "../state/playback.ts";
import { useDuration, usePlayback, useReview, useReviewValue, useVideoMeta } from "../state/review-context.tsx";
import type { FullscreenButtonsState, FullscreenMode } from "./fullscreen/messages.ts";
import { PlayerIcon } from "./player-icons.tsx";

/** The volume stays open this long after the mouse leaves it, so a diagonal move does not close it. */
const VOLUME_CLOSE_DELAY_MS = 350;
/** The speed menu stays this far from the player's edges. */
const MENU_MARGIN_PX = 8;
/** The frame preview's width over the bar, in px (a vertical video: its height). */
const PREVIEW_WIDTH_PX = 168;
const PREVIEW_VERTICAL_HEIGHT_PX = 120;
/** A comment's color on the bar when it has none. */
const MARKER_FALLBACK_COLOR = "#f1f0f7";

const canHover = (): boolean => mediaMatches(HOVER_QUERY);

/** The label on hover, like YouTube (from `data-tip`), above the control. */
const HOVER_TIP =
  "after:pointer-events-none after:absolute after:bottom-[calc(100%+8px)] after:left-1/2 after:z-10 after:-translate-x-1/2 after:rounded after:bg-player-surface/90 after:px-[9px] after:py-[5px] after:text-xs after:font-semibold after:whitespace-nowrap after:text-white after:opacity-0 after:transition-opacity after:delay-250 after:duration-100 after:content-[attr(data-tip)] hover:after:opacity-100";
/** The first and the last control keep their label inside the player. */
const TIP_FROM_LEFT = "after:left-0 after:translate-x-0";
const TIP_FROM_RIGHT = "after:right-0 after:left-auto after:translate-x-0";
/** A round control of the row. */
const CONTROL =
  "relative flex size-[38px] flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-white opacity-92 transition-opacity duration-100 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-player-accent";
/** The pieces of the timeline: thin, and thicker under the mouse or while dragging. */
const BAR_PIECE =
  "absolute top-[7px] left-0 h-[3px] transition-[top,height] duration-100 group-hover/bar:top-1.5 group-hover/bar:h-[5px] group-data-dragging/bar:top-1.5 group-data-dragging/bar:h-[5px]";

/**
 * The speed: a «1×» button with a menu like YouTube's (✓ on the current speed and how long the video lasts at it), or
 * on the cover a card that unfolds the speeds.
 *
 * @param props `cover` for the card on the cover, and the player to keep the menu inside it.
 * @returns the control.
 */
export function SpeedMenu({ cover = false, player }: { cover?: boolean; player?: () => HTMLElement | null }) {
  const review = useReview();
  const shuttle = usePlayback((state) => state.shuttle);
  const rate = usePlayback((state) => state.rate);
  const duration = useDuration();
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const speed = shuttle.direction ? shuttle.speed : rate;
  const backward = shuttle.direction === -1;
  const savedLine =
    !duration || rate === 1 ? null : { before: durationText(duration), after: durationText(duration / rate) };
  const label = `${backward ? "◀ " : ""}${speed}×`;

  /** The menu shows centered over the button; near the player's edge it moves just enough to stay inside. */
  const fitPop = (): void => {
    const playerElement = player?.();
    const pop = popRef.current;
    const button = buttonRef.current;
    if (!pop || !button || !playerElement) return;
    const playerRect = playerElement.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const center = buttonRect.left + buttonRect.width / 2;
    const left = center - pop.offsetWidth / 2;
    const right = center + pop.offsetWidth / 2;
    if (right > playerRect.right - MENU_MARGIN_PX) setShift(Math.round(playerRect.right - MENU_MARGIN_PX - right));
    else if (left < playerRect.left + MENU_MARGIN_PX) setShift(Math.round(playerRect.left + MENU_MARGIN_PX - left));
    else setShift(0);
  };

  // the J/L flash: stronger the faster it goes
  useEffect(() => {
    const button = buttonRef.current;
    if (cover || !shuttle.direction || !button?.animate) return;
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
  }, [cover, shuttle]);

  // a click outside or Esc closes it; the window's size moves it
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    addEventListener("resize", fitPop);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      removeEventListener("resize", fitPop);
    };
  });

  const options = (
    <div
      role="group"
      aria-label="Velocidad"
      className={cn(
        "flex flex-col",
        cover &&
          "hidden flex-row flex-wrap justify-center gap-px group-data-open/speed:flex [@media(hover:hover)]:group-hover/speed:flex",
      )}
    >
      {PLAYBACK_RATES.map((option) => {
        const current = !backward && speed === option;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={current}
            className={cn(
              "relative block w-full cursor-pointer border-0 bg-transparent py-[7px] pr-[18px] pl-[34px] text-left text-sm font-medium text-white hover:bg-white/10",
              current &&
                "font-bold before:absolute before:top-1/2 before:left-3.5 before:h-[5px] before:w-[11px] before:-translate-y-3/4 before:-rotate-45 before:border-b-2 before:border-l-2 before:border-white before:content-['']",
              cover &&
                "w-auto rounded-lg px-[7px] py-1.5 text-center text-[13px] text-white/55 before:content-none hover:bg-transparent hover:text-white",
              cover && current && "text-base text-white",
            )}
            onClick={(event) => {
              event.stopPropagation();
              review.playback.setRate(option);
              setOpen(false);
              event.currentTarget.blur();
            }}
          >
            {option}×
          </button>
        );
      })}
    </div>
  );

  const saved = savedLine ? (
    <div
      className={cn(
        "mx-3 mt-1.5 mb-0.5 border-t border-white/12 px-1 pt-2 pb-0.5 text-xs font-semibold whitespace-nowrap text-white/80",
        cover && "m-0 mt-1 rounded-full border border-paper/14 bg-paper/10 px-3 py-1",
      )}
    >
      <s className="mr-1.5 font-medium text-white/40">{savedLine.before}</s>Dura {savedLine.after}
    </div>
  ) : null;

  return (
    <div
      ref={boxRef}
      className="group/speed relative"
      data-open={open ? "" : undefined}
      data-busy={open ? "" : undefined}
      onMouseEnter={fitPop}
    >
      {cover ? (
        <div
          className="flex cursor-default flex-col items-center gap-0.5 rounded-[14px] bg-player-surface/88 px-3.5 py-[9px] text-paper backdrop-blur-[6px]"
          onClick={(event) => {
            event.stopPropagation();
            if (!canHover()) setOpen(!open);
          }}
        >
          <div className="flex items-center gap-[7px] px-2 py-1 text-[15px] font-semibold group-data-open/speed:hidden [@media(hover:hover)]:group-hover/speed:hidden">
            <PlayerIcon name="gauge" className="size-[15px]" />
            <span>{label}</span>
          </div>
          {options}
          {saved}
        </div>
      ) : (
        <>
          <button
            ref={buttonRef}
            type="button"
            aria-label={`Velocidad: ${label}`}
            aria-expanded={open}
            data-tip="Velocidad"
            className={cn(
              "relative flex h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-[19px] border-0 bg-transparent px-2 text-[13px] font-bold text-white opacity-92 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-player-accent",
              HOVER_TIP,
              "group-data-open/speed:after:opacity-0! group-hover/speed:after:opacity-0!",
            )}
            onClick={(event) => {
              event.stopPropagation();
              if (!canHover()) setOpen(!open);
              requestAnimationFrame(fitPop);
            }}
          >
            {label}
          </button>
          <div
            ref={popRef}
            style={{ "--speed-shift": `${shift}px` } as CSSProperties}
            className={cn(
              "pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 z-(--layer-page-floating) flex w-max min-w-24 translate-x-[calc(-50%+var(--speed-shift,0px))] translate-y-1.5 flex-col rounded-xl bg-player-surface/92 py-2 opacity-0 shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur-sm transition-[opacity,translate] duration-150 motion-reduce:transition-none",
              // the gap between the button and the menu still counts as the menu, so the hover does not drop on the way
              "after:absolute after:top-full after:right-0 after:left-0 after:h-3.5 after:content-['']",
              "group-data-open/speed:pointer-events-auto group-data-open/speed:translate-y-0 group-data-open/speed:opacity-100",
              "[@media(hover:hover)]:group-hover/speed:pointer-events-auto [@media(hover:hover)]:group-hover/speed:translate-y-0 [@media(hover:hover)]:group-hover/speed:opacity-100",
            )}
          >
            <p className="m-0 px-3.5 pt-1 pb-2 text-center text-xs font-semibold text-white/60">Velocidad</p>
            {options}
            {saved}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The frame under the pointer: a hidden video seeks there and paints a canvas (only with a mouse).
 *
 * @param props the video, the moment wanted and whether the tip shows.
 * @returns the preview.
 */
function FramePreview({ vid, wanted, shown }: { vid: string; wanted: number | null; shown: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const busyRef = useRef(false);
  const pendingRef = useRef<number | null>(null);

  const seekPending = (): void => {
    const video = videoRef.current;
    if (pendingRef.current == null || !ready || !video) return;
    busyRef.current = true;
    video.currentTime = pendingRef.current;
    pendingRef.current = null;
  };

  // each new moment under the pointer: it seeks now, or after the seek in flight
  useEffect(() => {
    if (wanted == null) return;
    pendingRef.current = wanted;
    if (!busyRef.current) seekPending();
  }, [wanted]);

  return (
    <>
      <canvas ref={canvasRef} className={cn("hidden w-[168px] rounded bg-black", ready && shown && "block")} />
      <video
        ref={videoRef}
        className="hidden"
        src={`/raw/${vid}`}
        muted
        playsInline
        preload="metadata"
        aria-hidden="true"
        onLoadedMetadata={(event) => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const element = event.currentTarget;
          const ratio = element.videoWidth / element.videoHeight || 16 / 9;
          canvas.width = PREVIEW_WIDTH_PX;
          canvas.height = Math.round(PREVIEW_WIDTH_PX / ratio);
          if (ratio < 1) {
            canvas.width = Math.round(PREVIEW_VERTICAL_HEIGHT_PX * ratio);
            canvas.height = PREVIEW_VERTICAL_HEIGHT_PX;
            canvas.style.width = `${canvas.width}px`;
          }
          setReady(true);
        }}
        onSeeked={(event) => {
          const canvas = canvasRef.current;
          canvas?.getContext("2d")?.drawImage(event.currentTarget, 0, 0, canvas.width, canvas.height);
          busyRef.current = false;
          seekPending();
        }}
      />
    </>
  );
}

/**
 * One comment on the bar: a little speech bubble in its author's color (the tail points at its second), or a strip
 * for a range.
 *
 * @param props the comment, where it goes and what tapping it does.
 * @returns the marker.
 */
function CommentMarker({
  comment,
  percent,
  onGo,
}: {
  comment: VideoComment;
  percent: (seconds: number) => string;
  onGo: () => void;
}) {
  const label = `${comment.name}: ${comment.text || "(dibujo)"}`;
  const isRange = comment.out != null;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      style={{
        left: percent(comment.t),
        width: isRange ? `max(0.6%, ${percent((comment.out ?? comment.t) - comment.t)})` : undefined,
        background: comment.color || MARKER_FALLBACK_COLOR,
      }}
      className={cn(
        "pointer-events-auto absolute cursor-pointer border-0 p-0",
        isRange
          ? "top-[7px] h-[3px] opacity-90 group-hover/bar:top-1.5 group-hover/bar:h-[5px] group-data-dragging/bar:top-1.5 group-data-dragging/bar:h-[5px]"
          : "top-px h-[11px] w-[13px] origin-[1px_100%] -translate-x-px rounded-[6px_6px_6px_1px] shadow-[0_0_0_1.5px_rgba(0,0,0,0.55)] hover:scale-125",
        !isRange &&
          "before:absolute before:top-[3px] before:right-[3px] before:left-[3px] before:h-[1.5px] before:rounded-[1px] before:bg-white/90 before:content-['']",
        !isRange &&
          "after:absolute after:top-[6px] after:right-[5px] after:left-[3px] after:h-[1.5px] after:rounded-[1px] after:bg-white/90 after:content-['']",
      )}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onGo();
      }}
    />
  );
}

/**
 * The timeline: click or drag to go to a moment; the time (and, with a mouse, the frame) under the pointer; each
 * comment marked on it.
 *
 * @param props whether a drag is happening, to tell the progress loop.
 * @returns the bar.
 */
function TimelineBar({ onScrub }: { onScrub: (scrubbing: boolean) => void }) {
  const review = useReview();
  const { meta } = useVideoMeta();
  const currentTime = usePlayback((state) => state.currentTime);
  const buffered = usePlayback((state) => state.buffered);
  const duration = useDuration();
  const hiddenPeople = useReviewValue((state) => state.hiddenPeople);
  const tin = useReviewValue((state) => state.draft.tin);
  const tout = useReviewValue((state) => state.draft.tout);
  const name = useReviewValue((state) => state.name);
  const [hover, setHover] = useState<{ x: number; seconds: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [previewWanted, setPreviewWanted] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const wasPlayingRef = useRef(false);
  const hasPreview = canHover();

  const progress = duration ? Math.min(1, currentTime / duration) : 0;
  const position = (event: ReactPointerEvent): number => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect?.width) return 0;
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  };
  const markers = (meta.comments ?? []).filter((comment) => !hiddenPeople.has(comment.name));
  const percent = (seconds: number): string => `${(seconds / (duration || 1)) * 100}%`;

  const showTip = (event: ReactPointerEvent): void => {
    const fraction = position(event);
    const width = barRef.current?.clientWidth ?? 0;
    const tipWidth = tipRef.current?.offsetWidth || 40;
    setHover({
      x: Math.min(width - tipWidth / 2, Math.max(tipWidth / 2, fraction * width)),
      seconds: fraction * duration,
    });
    if (!dragging && hasPreview) setPreviewWanted(fraction * duration);
  };

  const stopDrag = (): void => {
    if (!dragging) return;
    setDragging(false);
    onScrub(false);
    if (wasPlayingRef.current) review.playback.play();
  };

  return (
    <div
      ref={barRef}
      role="slider"
      aria-label="Línea de tiempo"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(currentTime)}
      aria-valuetext={`${clockTime(currentTime)} de ${clockTime(duration)}`}
      tabIndex={-1}
      data-busy={dragging ? "" : undefined}
      data-dragging={dragging ? "" : undefined}
      className="group/bar relative mx-0.5 h-4 cursor-pointer touch-none focus:outline-none"
      onPointerDown={(event) => {
        if (!duration) return;
        review.uncover();
        setDragging(true);
        onScrub(true);
        wasPlayingRef.current = !review.playback.state().paused;
        review.playback.pause();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        review.playback.seek(position(event) * duration);
        showTip(event);
      }}
      onPointerMove={(event) => {
        showTip(event);
        if (dragging) review.playback.seek(position(event) * duration);
      }}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
      onPointerLeave={() => setHover(null)}
    >
      <div className={cn(BAR_PIECE, "right-0 bg-white/20")} />
      <div
        className={cn(BAR_PIECE, "bg-white/40")}
        style={{ width: `${Math.min(1, buffered / (duration || 1)) * 100}%` }}
      />
      <div className={cn(BAR_PIECE, "bg-player-accent")} style={{ width: `${progress * 100}%` }} />
      <div className="pointer-events-none absolute inset-0">
        {markers.map((comment) => (
          <CommentMarker
            key={comment.id}
            comment={comment}
            percent={percent}
            onGo={() => review.goToComment(comment)}
          />
        ))}
        {tin != null ? (
          <span
            className="pointer-events-none absolute top-[7px] h-[3px] opacity-55 group-hover/bar:top-1.5 group-hover/bar:h-[5px]"
            style={{
              left: percent(tin),
              width: `max(0.4%, ${percent((tout ?? tin) - tin)})`,
              background: colorForName(meta, name, review.ownerName),
            }}
          />
        ) : null}
      </div>
      <div
        className="absolute top-0.5 size-[13px] -translate-x-1/2 scale-0 rounded-full bg-player-accent transition-transform duration-100 group-hover/bar:scale-100 group-data-dragging/bar:scale-100 motion-reduce:transition-none"
        style={{ left: `${progress * 100}%` }}
      />
      <div
        ref={tipRef}
        className={cn(
          "pointer-events-none absolute bottom-5 left-0 flex -translate-x-1/2 flex-col items-center gap-1 rounded bg-player-surface/90 px-2 py-1 text-xs font-semibold whitespace-nowrap text-white opacity-0 transition-opacity duration-100",
          hover && "opacity-100",
        )}
        style={{ left: `${hover?.x ?? 0}px` }}
      >
        {hasPreview ? <FramePreview vid={review.vid} wanted={previewWanted} shown={!!hover} /> : null}
        <span>{clockTime(hover?.seconds ?? 0)}</span>
      </div>
    </div>
  );
}

/**
 * The time under the bar: where it is and how long it lasts.
 *
 * @returns the text.
 */
function TimeReadout() {
  const currentTime = usePlayback((state) => state.currentTime);
  const duration = useDuration();
  return (
    <span className="ml-1.5 text-xs font-medium whitespace-nowrap text-white tabular-nums sm:text-[13px]">
      {clockTime(currentTime)} / {clockTime(duration)}
    </span>
  );
}

/**
 * A round control with its label on hover.
 *
 * @param props its name, its label, where the label goes, what it does and its icon.
 * @returns the button.
 */
function ControlButton({
  label,
  tip,
  tipAlign = "center",
  pressed,
  className,
  onClick,
  children,
}: {
  label: string;
  tip: string;
  tipAlign?: "center" | "left" | "right";
  pressed?: boolean;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      data-tip={tip}
      className={cn(
        CONTROL,
        HOVER_TIP,
        tipAlign === "left" && TIP_FROM_LEFT,
        tipAlign === "right" && TIP_FROM_RIGHT,
        "[&_svg]:size-[22px]",
        className,
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * The volume: its icon mutes and, with a mouse, a slider unfolds next to it (on the phone, the phone's buttons).
 *
 * @returns the control.
 */
function VolumeControl() {
  const review = useReview();
  const volume = usePlayback((state) => state.volume);
  const muted = usePlayback((state) => state.muted);
  const [open, setOpen] = useState(false);
  const timerRef = useRef(0);
  const draggingRef = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const silent = muted || volume === 0;
  const level = muted ? 0 : volume;

  const openVolume = (): void => {
    clearTimeout(timerRef.current);
    setOpen(true);
  };
  const closeLater = (): void => {
    clearTimeout(timerRef.current);
    if (!draggingRef.current) timerRef.current = window.setTimeout(() => setOpen(false), VOLUME_CLOSE_DELAY_MS);
  };

  // it stays open while it is dragged, even if the mouse leaves; when it is let go, it closes as usual
  useEffect(() => {
    const release = (): void => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      if (!boxRef.current?.matches(":hover")) {
        clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setOpen(false), VOLUME_CLOSE_DELAY_MS);
      }
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    addEventListener("pointerup", release);
    addEventListener("pointercancel", release);
    addEventListener("keydown", escape);
    return () => {
      clearTimeout(timerRef.current);
      removeEventListener("pointerup", release);
      removeEventListener("pointercancel", release);
      removeEventListener("keydown", escape);
    };
  }, []);

  return (
    <div
      ref={boxRef}
      className="group/volume flex items-center"
      data-open={open ? "" : undefined}
      data-busy={open ? "" : undefined}
      onPointerEnter={openVolume}
      onPointerLeave={closeLater}
    >
      <ControlButton
        label={silent ? "Activar sonido" : "Silenciar"}
        tip={silent ? "Activar sonido (m)" : "Silenciar (m)"}
        className="group-data-open/volume:after:opacity-0!"
        onClick={() => review.playback.toggleMute()}
      >
        <PlayerIcon name={silent ? "muted" : "volume"} />
      </ControlButton>
      <div className="flex w-0 items-center overflow-hidden transition-[width] duration-200 ease-out group-focus-within/volume:w-[62px] group-data-open/volume:w-[62px] motion-reduce:transition-none [@media(hover:none)]:hidden">
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          aria-label="Volumen"
          value={level}
          style={{ "--volume-level": `${level * 100}%` } as CSSProperties}
          className={cn(
            "mr-1.5 ml-1 h-5 w-[52px] flex-none cursor-pointer touch-none appearance-none border-0 bg-transparent p-0 [-webkit-appearance:none] focus:shadow-none focus:outline-none",
            "[&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:rounded-[3px] [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,#fff_var(--volume-level),rgba(255,255,255,0.3)_var(--volume-level))]",
            "[&::-webkit-slider-thumb]:-mt-[4.5px] [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:[-webkit-appearance:none] focus-visible:[&::-webkit-slider-thumb]:shadow-[0_0_0_3px_var(--player-accent)]",
            "[&::-moz-range-progress]:h-[3px] [&::-moz-range-progress]:rounded-[3px] [&::-moz-range-progress]:bg-white [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-moz-range-track]:h-[3px] [&::-moz-range-track]:rounded-[3px] [&::-moz-range-track]:bg-white/30",
          )}
          onChange={(event) => review.playback.setVolume(Number(event.currentTarget.value))}
          onPointerDown={(event) => {
            draggingRef.current = true;
            openVolume();
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }}
        />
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
export function PlayerControls({
  mode,
  buttons,
  player,
  onScrub,
}: {
  mode: FullscreenMode;
  buttons: FullscreenButtonsState;
  player: () => HTMLElement | null;
  onScrub: (scrubbing: boolean) => void;
}) {
  const review = useReview();
  const paused = usePlayback((state) => state.paused);
  const fullscreen = useReviewValue((state) => state.fullscreen);

  return (
    <div
      className="@container bg-[linear-gradient(to_top,rgba(0,0,0,0.78),rgba(0,0,0,0.4)_55%,rgba(0,0,0,0))] px-2.5 pt-7 pb-1 text-white select-none [-webkit-user-select:none]"
      onClick={(event) => (event.target as HTMLElement).closest("button")?.blur()}
    >
      <TimelineBar onScrub={onScrub} />
      <div className="flex h-10 items-center gap-0.5">
        <ControlButton
          label={paused ? "Reproducir" : "Pausar"}
          tip={paused ? "Reproducir (k)" : "Pausar (k)"}
          tipAlign="left"
          onClick={() => review.playback.togglePlay()}
        >
          <PlayerIcon name={paused ? "play" : "pause"} />
        </ControlButton>
        <TimeReadout />
        <span className="flex-1" />
        <VolumeControl />
        <SpeedMenu player={player} />
        <ControlButton
          label={buttons.window.label}
          tip={buttons.window.label}
          tipAlign="right"
          pressed={buttons.window.pressed}
          // a narrow player (a reel on a small phone) does not fit both fullscreen buttons: the browser's stays
          className="@max-[290px]:hidden"
          onClick={() => void fullscreen?.toggleWindow()}
        >
          <PlayerIcon name={mode === "window" ? "fillWindowExit" : "fillWindow"} />
        </ControlButton>
        <ControlButton
          label={buttons.browser.label}
          tip={buttons.browser.label}
          tipAlign="right"
          pressed={buttons.browser.pressed}
          onClick={() => void fullscreen?.toggleBrowser()}
        >
          <PlayerIcon name={mode === "browser" ? "fullscreenExit" : "fullscreen"} />
        </ControlButton>
      </div>
    </div>
  );
}
