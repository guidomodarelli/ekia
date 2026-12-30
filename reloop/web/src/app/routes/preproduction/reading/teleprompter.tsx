/**
 * «Leer mientras grabo»: the script in large type, scrolling up by itself at the person's speaking rate. Tap to pause,
 * drag to move it (it stays paused), − and + change the speed (remembered on the phone). At the end, a tap starts again.
 * It keeps the screen on: with HTTPS it asks for a wake lock; on the home wifi, a muted looping video.
 *
 * It is a layer over the whole phone screen, dark like a teleprompter.
 */
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Check, Minus, Plus, Rows3 } from "lucide-react";
import { Button, IconButton } from "../../../../ui/button.tsx";
import { KEEP_AWAKE_VIDEO } from "./keep-awake-video.ts";
import { readPreference, savePreference } from "../../../lib/preferences.ts";
import { PREPRODUCTION_STORAGE_KEYS } from "../preproduction-constants.ts";
import { plainTextOf, scriptHtml } from "../script-text.ts";
import { countDialogueWords, withoutSpokenDirections } from "../../../../comun/spoken-text.ts";
import { notify } from "../../../../ui/toaster.tsx";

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

/** What the reader shows: the selected hook (in yellow) and the lines and closing. */
export interface TeleprompterText {
  title: string;
  hook: string;
  lines: string[];
  wordsPerSecond: number;
}

const clampSpeed = (speed: number) => Math.max(MIN_SPEED, Math.min(MAX_SPEED, speed));

/**
 * The reader, full screen.
 *
 * @param props the text, how to close it.
 * @returns the layer.
 */
export function Teleprompter({
  text,
  onClose,
  onUsePhrases,
}: {
  text: TeleprompterText;
  onUsePhrases: () => void;
  onClose: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const dialogue = useMemo(() => {
    const spokenLine = (line: string) => withoutSpokenDirections(scriptHtml(line)).trim();
    return { hook: spokenLine(text.hook), lines: text.lines.map(spokenLine).filter(Boolean) };
  }, [text]);
  const speed = useRef(clampSpeed(Number(readPreference(PREPRODUCTION_STORAGE_KEYS.readerSpeed)) || 1));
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
    windowElement.focus({ preventScroll: true });
    let position = 0;
    let startAt = performance.now() + START_DELAY_MS;
    let lastFrame = performance.now();
    let frame = 0;
    let wakeLock: WakeLockSentinel | null = null;
    let released = false;
    const wordCount = [dialogue.hook, ...dialogue.lines].reduce((count, line) => count + countDialogueWords(line), 0);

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
        .catch((lockError: unknown) => console.warn("Teleprompter: sin wake lock, queda el video", lockError));
    }
    video?.play?.()?.catch((playError: unknown) => console.warn("Teleprompter: el video no arrancó", playError));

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
      if (event.code === "Space" && event.target === windowElement) {
        event.preventDefault();
        setPaused((current) => !current);
      }
    };
    windowElement.addEventListener("pointerdown", onPointerDown);
    windowElement.addEventListener("pointerup", onPointerUp);
    windowElement.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);

    return () => {
      released = true;
      cancelAnimationFrame(frame);
      clearInterval(backup);
      void wakeLock?.release().catch((releaseError: unknown) => console.warn("Teleprompter: wake lock", releaseError));
      video?.pause?.();
      windowElement.removeEventListener("pointerdown", onPointerDown);
      windowElement.removeEventListener("pointerup", onPointerUp);
      windowElement.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dialogue, text.wordsPerSecond]);

  const changeSpeed = (faster: boolean): void => {
    speed.current = clampSpeed(speed.current * (faster ? SPEED_STEP : 1 / SPEED_STEP));
    savePreference(PREPRODUCTION_STORAGE_KEYS.readerSpeed, speed.current.toFixed(2));
    notify.info(
      speed.current > 1.02 ? "Más rápido" : speed.current < 0.98 ? "Más lento" : "Velocidad normal",
      SPEED_TOAST_MS,
    );
  };

  return (
    <div
      // dark like a teleprompter: ReUI's dark tokens (`.dark`), and the shared controls take their dark look
      className="dark fixed inset-0 z-(--layer-modal) flex flex-col bg-background text-foreground animate-in duration-300 slide-in-from-bottom"
      role="dialog"
      aria-modal="true"
      aria-label="Leer mientras grabo"
      data-modal-open=""
    >
      <div className="flex flex-none items-center gap-2.5 pt-[calc(10px+env(safe-area-inset-top,0px))] pr-3.5 pb-2.5 pl-5">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">
          {plainTextOf(text.title)}
        </span>
        <Button variant="ghost" className="flex-none" onClick={onUsePhrases}>
          <Rows3 aria-hidden="true" />
          Por frases
        </Button>
        <Button variant="secondary" size="lg" className="flex-none" onClick={onClose}>
          <Check aria-hidden="true" />
          Listo
        </Button>
      </div>
      <div
        ref={scrollWindow}
        tabIndex={-1}
        // the text fades in at the top and out at the bottom (Tailwind's mask utilities: 0–12 % and 72–100 %)
        className="min-h-0 flex-1 overflow-y-auto outline-none mask-t-from-88% mask-b-from-72% [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div
          ref={textBox}
          className="mx-auto max-w-3xl px-6 pt-[26svh] pb-[70svh] text-[31px] leading-[1.36] font-semibold tracking-[-0.01em] [overflow-wrap:anywhere] [&_em]:text-foreground [&_em]:not-italic [&_em]:underline [&_em]:decoration-warning/60 [&_em]:underline-offset-[5px] [&_p]:mb-[22px]"
        >
          {dialogue.hook ? (
            <p className="text-warning [&_em]:text-warning">
              <span dangerouslySetInnerHTML={{ __html: dialogue.hook }} />
            </p>
          ) : null}
          {dialogue.lines.map((line, index) => (
            <p key={`line-${index}`} dangerouslySetInnerHTML={{ __html: line }} />
          ))}
        </div>
      </div>
      <div
        className="flex flex-none items-center gap-2.5 px-3.5 pt-2"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom,0px),22px)" }}
      >
        <IconButton
          label="Más lento"
          variant="secondary"
          size="icon-lg"
          icon={<Minus />}
          className="flex-none"
          onClick={() => changeSpeed(false)}
        />
        <p className="flex-1 text-center text-[13.5px] text-muted-foreground">{caption}</p>
        <IconButton
          label="Más rápido"
          variant="secondary"
          size="icon-lg"
          icon={<Plus />}
          className="flex-none"
          onClick={() => changeSpeed(true)}
        />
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
