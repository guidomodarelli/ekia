/**
 * «Leer mientras grabo»: the script in large type, scrolling up by itself at the person's speaking rate. Tap to pause,
 * drag to move it (it stays paused), − and + change the speed (remembered on the phone). At the end, a tap starts again.
 * It keeps the screen on: with HTTPS it asks for a wake lock; on the home wifi, a muted looping video.
 *
 * It is a layer over the whole phone screen, dark like a teleprompter.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { KEEP_AWAKE_VIDEO } from "./keep-awake-video.ts";
import { BOTTOM_SAFE_AREA } from "./lite-classes.ts";
import { STORAGE_KEYS } from "./lite-constants.ts";
import { scriptPlainText, scriptRichText, scriptWordCount } from "./lite-format.ts";
import { readPreference, savePreference } from "./lite-storage.ts";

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
/** How long the speed notice stays. */
const SPEED_TOAST_MS = 900;

/** What the reader shows: the hooks (in yellow) and the lines and closing. */
export interface TeleprompterText {
  title: string;
  hooks: string[];
  lines: string[];
  wordsPerSecond: number;
}

const clampSpeed = (speed: number) => Math.max(MIN_SPEED, Math.min(MAX_SPEED, speed));

/** A dark round control of the reader. */
const READER_CONTROL = "flex-none border-0 bg-stage-high text-on-stage hover:bg-stage-high/80 hover:text-on-stage";

/**
 * The reader, full screen.
 *
 * @param props the text, how to show a toast and how to close it.
 * @returns the layer.
 */
export function Teleprompter({
  text,
  onToast,
  onClose,
}: {
  text: TeleprompterText;
  onToast: (text: string, durationMs?: number) => void;
  onClose: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const speed = useRef(clampSpeed(Number(readPreference(STORAGE_KEYS.readerSpeed)) || 1));
  const scrollWindow = useRef<HTMLDivElement | null>(null);
  const textBox = useRef<HTMLDivElement | null>(null);
  const keepAwakeVideo = useRef<HTMLVideoElement | null>(null);
  // what the animation loop reads on each frame (it lives as long as the reader)
  const playback = useRef({ paused: false, finished: false });
  useEffect(() => {
    playback.current = { paused, finished };
  });

  const caption = finished
    ? "Llegaste al final · tocá para empezar de nuevo"
    : paused
      ? "Pausado · tocá para seguir"
      : "El texto sube solo · tocá para pausar";

  const close = useEffectEvent(onClose);

  useEffect(() => {
    const windowElement = scrollWindow.current;
    const textElement = textBox.current;
    const video = keepAwakeVideo.current;
    if (!windowElement || !textElement) return;
    let position = 0;
    let startAt = performance.now() + START_DELAY_MS;
    let lastFrame = performance.now();
    let frame = 0;
    let wakeLock: WakeLockSentinel | null = null;
    let released = false;
    const wordCount = scriptWordCount([...text.hooks, ...text.lines]);

    const advance = (now: number): void => {
      const elapsed = Math.min(MAX_FRAME_SECONDS, (now - lastFrame) / 1000);
      lastFrame = now;
      if (playback.current.paused || playback.current.finished || now <= startAt) return;
      const style = getComputedStyle(textElement);
      const textHeight = textElement.offsetHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      position += (textHeight / Math.max(4, wordCount / text.wordsPerSecond)) * speed.current * elapsed;
      windowElement.scrollTop = position;
      if (position >= windowElement.scrollHeight - windowElement.clientHeight - 1 || position >= textHeight)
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
    video?.play?.()?.catch((playError: unknown) => console.warn("lite:teleprompter el video no arrancó", playError));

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
        position = windowElement.scrollTop;
        return;
      }
      if (playback.current.finished) {
        setFinished(false);
        setPaused(false);
        position = 0;
        windowElement.scrollTop = 0;
        startAt = performance.now() + RESTART_DELAY_MS;
      } else {
        setPaused((value) => !value);
        position = windowElement.scrollTop;
      }
    };
    const onScroll = () => {
      if (pointerStart) setPaused(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    windowElement.addEventListener("pointerdown", onPointerDown);
    windowElement.addEventListener("pointerup", onPointerUp);
    windowElement.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);

    return () => {
      released = true;
      cancelAnimationFrame(frame);
      clearInterval(backup);
      void wakeLock
        ?.release()
        .catch((releaseError: unknown) => console.warn("lite:teleprompter wake lock", releaseError));
      video?.pause?.();
      windowElement.removeEventListener("pointerdown", onPointerDown);
      windowElement.removeEventListener("pointerup", onPointerUp);
      windowElement.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [text]);

  const changeSpeed = (faster: boolean): void => {
    speed.current = clampSpeed(speed.current * (faster ? SPEED_STEP : 1 / SPEED_STEP));
    savePreference(STORAGE_KEYS.readerSpeed, speed.current.toFixed(2));
    onToast(
      speed.current > 1.02 ? "Más rápido" : speed.current < 0.98 ? "Más lento" : "Velocidad normal",
      SPEED_TOAST_MS,
    );
  };

  return (
    <div
      className="fixed inset-0 z-(--layer-modal) flex flex-col bg-stage text-on-stage animate-in duration-300 slide-in-from-bottom"
      role="dialog"
      aria-modal="true"
      aria-label="Leer mientras grabo"
      data-modal-open=""
    >
      <div className="flex flex-none items-center gap-2.5 pt-[calc(10px+env(safe-area-inset-top,0px))] pr-3.5 pb-2.5 pl-5">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-on-stage-mute">
          {scriptPlainText(text.title)}
        </span>
        <Button
          variant="outline"
          className={`${READER_CONTROL} h-10 rounded-[20px] px-[18px] text-[15.5px] font-semibold`}
          onClick={onClose}
        >
          Listo
        </Button>
      </div>
      <div
        ref={scrollWindow}
        className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [-webkit-mask-image:linear-gradient(transparent,#000_12%,#000_72%,transparent)] [mask-image:linear-gradient(transparent,#000_12%,#000_72%,transparent)] [&::-webkit-scrollbar]:hidden"
      >
        <div
          ref={textBox}
          className="px-6 pt-[26svh] pb-[70svh] text-[31px] leading-[1.36] font-semibold tracking-[-0.01em] [overflow-wrap:anywhere] [&_em]:text-white [&_em]:not-italic [&_em]:underline [&_em]:decoration-[rgba(251,191,36,0.6)] [&_em]:underline-offset-[5px] [&_p]:mb-[22px]"
        >
          {text.hooks.map((hook, index) => (
            <p key={`hook-${index}`} className="text-amber-400 [&_em]:text-amber-400">
              {text.hooks.length > 1 ? (
                <small className="mb-1.5 block text-xs font-medium text-on-stage-mute">
                  Gancho {index + 1} de {text.hooks.length}
                </small>
              ) : null}
              <span dangerouslySetInnerHTML={{ __html: scriptRichText(hook) }} />
            </p>
          ))}
          {text.lines.map((line, index) => (
            <p key={`line-${index}`} dangerouslySetInnerHTML={{ __html: scriptRichText(line) }} />
          ))}
        </div>
      </div>
      <div className="flex flex-none items-center gap-2.5 px-3.5 pt-2" style={{ paddingBottom: BOTTOM_SAFE_AREA }}>
        <Button
          variant="outline"
          aria-label="Más lento"
          className={`${READER_CONTROL} h-11 w-12 rounded-[14px] text-[22px] leading-none font-semibold`}
          onClick={() => changeSpeed(false)}
        >
          −
        </Button>
        <p className="flex-1 text-center text-[13.5px] text-on-stage-mute">{caption}</p>
        <Button
          variant="outline"
          aria-label="Más rápido"
          className={`${READER_CONTROL} h-11 w-12 rounded-[14px] text-[22px] leading-none font-semibold`}
          onClick={() => changeSpeed(true)}
        >
          +
        </Button>
      </div>
      <video
        ref={keepAwakeVideo}
        muted
        playsInline
        loop
        src={KEEP_AWAKE_VIDEO}
        className="pointer-events-none absolute size-px opacity-0"
      />
    </div>
  );
}
