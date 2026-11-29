/**
 * The YouTube-style controls over the bottom of the video: the timeline (with each comment as a little bubble in its
 * author's color, a strip for a range, the frame under the mouse), play, the time, the volume that unfolds, the speed
 * menu and the two fullscreens. While a control is in use it carries `data-busy`, so the controls do not hide. They
 * float over the video, on the player's dark tokens (the player carries the `dark` class), with a gradient of its
 * background under them.
 *
 * The hover labels and the speed menu live inside the player, not in the shared tooltip and menu: those float in a
 * portal at the end of `<body>`, which the browser does not show while the player is in fullscreen (only the element
 * in fullscreen and what is inside it shows). They take ReUI's look: the tooltip's and the popover's tokens.
 */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { Badge } from "../../../../ui/badge.tsx";
import { Button } from "../../../../ui/button.tsx";
import { Slider } from "../../../../ui/fields.tsx";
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
/** A comment's color on the bar when it has none (its own color is data: the one the video gave its author). */
const MARKER_FALLBACK_COLOR = "var(--foreground)";

const canHover = (): boolean => mediaMatches(HOVER_QUERY);

/**
 * The text's token (light over the dark player) at an opacity, for the J/L flash.
 *
 * @param opacity from 0 to 1.
 * @returns the CSS color.
 */
const foregroundAt = (opacity: number): string =>
  `color-mix(in oklch, var(--foreground) ${Math.round(opacity * 100)}%, transparent)`;

/** The label on hover, like YouTube (from `data-tip`), above the control, with the look of ReUI's tooltip. */
const HOVER_TIP =
  "after:pointer-events-none after:absolute after:bottom-[calc(100%+8px)] after:left-1/2 after:z-10 after:-translate-x-1/2 after:rounded-md after:bg-foreground after:px-3 after:py-1.5 after:text-xs after:font-normal after:whitespace-nowrap after:text-background after:opacity-0 after:transition-opacity after:delay-250 after:duration-100 after:content-[attr(data-tip)] hover:after:opacity-100 motion-reduce:after:transition-none";
/** The first and the last control keep their label inside the player. */
const TIP_FROM_LEFT = "after:left-0 after:translate-x-0";
const TIP_FROM_RIGHT = "after:right-0 after:left-auto after:translate-x-0";
/** The surface of what floats over the video (the speed menu, the time under the pointer): ReUI's popover. */
const FLOATING_SURFACE = "rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10";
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
          boxShadow: `0 0 0 0 ${foregroundAt(alpha)},0 0 ${8 + level * 4}px ${foregroundAt(alpha)}`,
          background: foregroundAt(0.2 + level * 0.05),
          transform: `scale(${1.04 + level * 0.012})`,
        },
        {
          boxShadow: `0 0 0 ${spread}px ${foregroundAt(0)},0 0 0 ${foregroundAt(0)}`,
          background: foregroundAt(0.12),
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
          <Button
            key={option}
            variant="ghost"
            size="sm"
            aria-pressed={current}
            className={cn(
              "tabular-nums",
              !cover && "w-full justify-start",
              cover && !current && "text-muted-foreground",
            )}
            onClick={(event) => {
              event.stopPropagation();
              review.playback.setRate(option);
              setOpen(false);
              event.currentTarget.blur();
            }}
          >
            {cover ? null : <Check aria-hidden="true" className={cn(!current && "invisible")} />}
            {option}×
          </Button>
        );
      })}
    </div>
  );

  const savedText = savedLine ? (
    <>
      <s className="mr-1.5 text-muted-foreground">{savedLine.before}</s>Dura {savedLine.after}
    </>
  ) : null;
  let saved = null;
  if (savedLine)
    saved = cover ? (
      <Badge variant="secondary" radius="full" className="mt-1">
        {savedText}
      </Badge>
    ) : (
      <div className="mx-1 mt-1 border-t px-1.5 pt-1.5 pb-0.5 text-xs font-medium whitespace-nowrap">{savedText}</div>
    );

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
          className={cn(FLOATING_SURFACE, "flex cursor-default flex-col items-center gap-0.5 px-3 py-2")}
          onClick={(event) => {
            event.stopPropagation();
            if (!canHover()) setOpen(!open);
          }}
        >
          <div className="flex items-center gap-1.5 px-2 py-1 font-medium group-data-open/speed:hidden [@media(hover:hover)]:group-hover/speed:hidden">
            <PlayerIcon name="gauge" className="size-4" />
            <span>{label}</span>
          </div>
          {options}
          {saved}
        </div>
      ) : (
        <>
          <Button
            ref={buttonRef}
            variant="ghost"
            size="lg"
            aria-label={`Velocidad: ${label}`}
            aria-expanded={open}
            data-tip="Velocidad"
            className={cn(
              "relative tabular-nums",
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
          </Button>
          <div
            ref={popRef}
            style={{ "--speed-shift": `${shift}px` } as CSSProperties}
            className={cn(
              FLOATING_SURFACE,
              "pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 z-(--layer-page-floating) flex w-max min-w-28 translate-x-[calc(-50%+var(--speed-shift,0px))] translate-y-1.5 flex-col p-1 opacity-0 transition-[opacity,translate] duration-150 motion-reduce:transition-none",
              // the gap between the button and the menu still counts as the menu, so the hover does not drop on the way
              "after:absolute after:top-full after:right-0 after:left-0 after:h-3.5 after:content-['']",
              "group-data-open/speed:pointer-events-auto group-data-open/speed:translate-y-0 group-data-open/speed:opacity-100",
              "[@media(hover:hover)]:group-hover/speed:pointer-events-auto [@media(hover:hover)]:group-hover/speed:translate-y-0 [@media(hover:hover)]:group-hover/speed:opacity-100",
            )}
          >
            <p className="m-0 px-1.5 py-1 text-xs font-medium text-muted-foreground">Velocidad</p>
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
      <canvas ref={canvasRef} className={cn("hidden w-[168px] rounded-md bg-background", ready && shown && "block")} />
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
 * for a range. It is a plain `<button>` and not the shared one: it is a mark drawn on the bar (a few px, in the color
 * the video gave its author, which is data), not a control with ReUI's look.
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
          : "top-px h-[11px] w-[13px] origin-[1px_100%] -translate-x-px rounded-[6px_6px_6px_1px] ring-[1.5px] ring-background/55 hover:scale-125",
        // the bubble's two lines of «text»
        !isRange &&
          "before:absolute before:top-[3px] before:right-[3px] before:left-[3px] before:h-[1.5px] before:rounded-[1px] before:bg-foreground/90 before:content-['']",
        !isRange &&
          "after:absolute after:top-[6px] after:right-[5px] after:left-[3px] after:h-[1.5px] after:rounded-[1px] after:bg-foreground/90 after:content-['']",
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
 * comment marked on it. Its own `role="slider"` and not the shared slider: ReUI's has one track and a thumb, and this
 * one also carries what is loaded, the comments' bubbles, the range being marked and the frame preview.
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
      <div className={cn(BAR_PIECE, "right-0 bg-foreground/20")} />
      <div
        className={cn(BAR_PIECE, "bg-foreground/40")}
        style={{ width: `${Math.min(1, buffered / (duration || 1)) * 100}%` }}
      />
      <div className={cn(BAR_PIECE, "bg-primary")} style={{ width: `${progress * 100}%` }} />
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
            // the range being marked, in its author's color (data)
            style={{
              left: percent(tin),
              width: `max(0.4%, ${percent((tout ?? tin) - tin)})`,
              background: colorForName(meta, name, review.ownerName),
            }}
          />
        ) : null}
      </div>
      <div
        className="absolute top-0.5 size-[13px] -translate-x-1/2 scale-0 rounded-full bg-primary transition-transform duration-100 group-hover/bar:scale-100 group-data-dragging/bar:scale-100 motion-reduce:transition-none"
        style={{ left: `${progress * 100}%` }}
      />
      <div
        ref={tipRef}
        className={cn(
          FLOATING_SURFACE,
          "pointer-events-none absolute bottom-5 left-0 flex -translate-x-1/2 flex-col items-center gap-1 p-1 text-xs font-medium whitespace-nowrap tabular-nums opacity-0 transition-opacity duration-100 motion-reduce:transition-none",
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
    <span className="ml-1.5 text-xs font-medium whitespace-nowrap text-foreground tabular-nums sm:text-sm">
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
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={label}
      aria-pressed={pressed}
      data-tip={tip}
      className={cn(
        "relative",
        HOVER_TIP,
        tipAlign === "left" && TIP_FROM_LEFT,
        tipAlign === "right" && TIP_FROM_RIGHT,
        className,
      )}
      onClick={onClick}
    >
      {children}
    </Button>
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
        <PlayerIcon name={silent ? "muted" : "volume"} className="size-5" />
      </ControlButton>
      <div className="flex w-0 items-center overflow-hidden transition-[width] duration-200 ease-out group-focus-within/volume:w-[62px] group-data-open/volume:w-[62px] motion-reduce:transition-none [@media(hover:none)]:hidden">
        <Slider
          min={0}
          max={1}
          step={0.05}
          label="Volumen"
          value={level}
          className="mr-1.5 ml-2 h-5 w-[50px] flex-none"
          onValueChange={(next) => review.playback.setVolume(next)}
          // the slider keeps the pointer while it is dragged; this keeps the volume open until it is let go
          onPointerDown={() => {
            draggingRef.current = true;
            openVolume();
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
      className="@container bg-linear-to-t from-background/80 via-background/40 via-55% to-transparent px-2.5 pt-7 pb-1 text-foreground select-none [-webkit-user-select:none]"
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
          <PlayerIcon name={paused ? "play" : "pause"} className="size-5" />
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
          <PlayerIcon name={mode === "window" ? "fillWindowExit" : "fillWindow"} className="size-5" />
        </ControlButton>
        <ControlButton
          label={buttons.browser.label}
          tip={buttons.browser.label}
          tipAlign="right"
          pressed={buttons.browser.pressed}
          onClick={() => void fullscreen?.toggleBrowser()}
        >
          <PlayerIcon name={mode === "browser" ? "fullscreenExit" : "fullscreen"} className="size-5" />
        </ControlButton>
      </div>
    </div>
  );
}
