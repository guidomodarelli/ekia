/**
 * Pull down to refresh, like in apps (no button): at the top of the page, pulling down moves the content and the
 * mascot opens its clapperboard; letting go past the line asks Reloop again while the mascot walks. With the mouse too,
 * to try it on the computer (not on rows: there the mouse swipes).
 */
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Mascot } from "./mascot.tsx";

/** How far the content moves before letting go refreshes. */
const READY_PX = 78;
/** The most the content moves. */
const MAX_PULL_PX = 130;
/** How long the mascot keeps walking after the answer, so the refresh is seen. */
const SETTLE_MS = 400;
/** A finger that moved this much decided whether it scrolls sideways or pulls. */
const DIRECTION_PX = 6;
/** The content follows half of the finger's way. */
const PULL_RESISTANCE = 0.5;

/** Where the pull is: how far, whether a finger holds it, whether Reloop is being asked. */
interface PullState {
  pull: number;
  dragging: boolean;
  loading: boolean;
}

/**
 * Wraps a screen's content with the pull.
 *
 * @param props what to ask again, and whether the pull is allowed now (no sheet or drawer open).
 * @returns the indicator and the content.
 */
export function PullToRefresh({
  onRefresh,
  enabled,
  children,
}: {
  onRefresh: () => Promise<unknown>;
  enabled: () => boolean;
  children: ReactNode;
}) {
  const [state, setState] = useState<PullState>({ pull: 0, dragging: false, loading: false });
  // the gesture in progress, read by the window's listeners (they live as long as the screen)
  const gesture = useRef<{ x: number; y: number; direction: "vertical" | "horizontal" | null } | null>(null);
  const current = useRef(state);
  useEffect(() => {
    current.current = state;
  });

  const refresh = useEffectEvent(onRefresh);
  const isEnabled = useEffectEvent(enabled);

  useEffect(() => {
    const begin = (x: number, y: number): void => {
      if (current.current.loading || !isEnabled() || window.scrollY > 2) return;
      gesture.current = { x, y, direction: null };
      setState((previous) => ({ ...previous, dragging: true }));
    };
    const cancel = (): void => {
      gesture.current = null;
      setState((previous) => ({ ...previous, dragging: false, pull: previous.loading ? previous.pull : 0 }));
    };
    const move = (x: number, y: number, event?: TouchEvent): void => {
      const started = gesture.current;
      if (!started) return;
      const dx = x - started.x;
      const dy = y - started.y;
      if (!started.direction && (Math.abs(dy) > DIRECTION_PX || Math.abs(dx) > DIRECTION_PX))
        started.direction = Math.abs(dy) > Math.abs(dx) ? "vertical" : "horizontal";
      if (started.direction === "horizontal" || (started.direction === "vertical" && dy < 0 && !current.current.pull))
        return cancel();
      if (started.direction !== "vertical") return;
      const pull = Math.max(0, Math.min(MAX_PULL_PX, dy * PULL_RESISTANCE));
      setState((previous) => ({ ...previous, pull }));
      if (event?.cancelable && dy > 0) event.preventDefault();
    };
    const end = (): Promise<void> => {
      if (!gesture.current) return Promise.resolve();
      const ready = current.current.pull >= READY_PX;
      gesture.current = null;
      if (!ready) {
        setState((previous) => ({ ...previous, dragging: false, pull: 0 }));
        return Promise.resolve();
      }
      setState({ dragging: false, loading: true, pull: READY_PX });
      // the mascot keeps walking a moment after the answer (or the failure), so the refresh is seen
      return Promise.resolve()
        .then(() => refresh())
        .catch((refreshError: unknown) => console.error("lite:pull-to-refresh no pudo actualizar", refreshError))
        .then(() => new Promise((resolve) => setTimeout(resolve, SETTLE_MS)))
        .then(() => setState({ dragging: false, loading: false, pull: 0 }));
    };

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (event.touches.length === 1 && touch) begin(touch.clientX, touch.clientY);
    };
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (touch) move(touch.clientX, touch.clientY, event);
    };
    const onTouchEnd = () => void end();
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 0 && !(event.target as Element).closest("[data-row], button, input, select, textarea, a"))
        begin(event.clientX, event.clientY);
    };
    const onMouseMove = (event: MouseEvent) => {
      if (gesture.current && event.buttons === 1) move(event.clientX, event.clientY);
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", cancel);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onTouchEnd);
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", cancel);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onTouchEnd);
    };
  }, []);

  const { pull, dragging, loading } = state;
  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top,0px)] z-(--layer-page-floating) flex items-center justify-center overflow-hidden"
        aria-hidden="true"
        style={{ height: `${pull}px`, opacity: Math.min(1, (pull / READY_PX) * 1.5) }}
      >
        <Mascot
          walking={loading}
          opened={Math.min(1, pull / READY_PX)}
          className="block h-auto w-[46px] overflow-visible"
        />
      </div>
      <div
        className={cn(
          "transition-transform duration-[280ms] ease-[cubic-bezier(0.2,0.8,0.2,1)]",
          dragging && "transition-none",
        )}
        style={pull ? { transform: `translateY(${pull}px)` } : undefined}
      >
        {children}
      </div>
    </>
  );
}
