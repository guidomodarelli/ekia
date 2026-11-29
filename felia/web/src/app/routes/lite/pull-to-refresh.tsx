/**
 * Pull down to refresh, like in apps (no button): at the top of the page, pulling down moves the content and the
 * mascot opens its clapperboard; letting go past the line asks Felia again while the mascot walks. With the mouse too,
 * to try it on the computer (not on rows: there the mouse swipes).
 */
import { createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Mascot } from "./mascot.tsx";
import styles from "./lite.module.css";

/** How far the content moves before letting go refreshes. */
const READY_PX = 78;
/** The most the content moves. */
const MAX_PULL_PX = 130;
/** How long the mascot keeps walking after the answer, so the refresh is seen. */
const SETTLE_MS = 400;
/** A finger that moved this much decided whether it scrolls sideways or pulls. */
const DIRECTION_PX = 6;

/**
 * Wraps a screen's content with the pull.
 *
 * @param props what to ask again, and whether the pull is allowed now (no sheet or drawer open).
 * @returns the indicator and the content.
 */
export function PullToRefresh(props: {
  onRefresh: () => Promise<unknown>;
  enabled: () => boolean;
  children: JSX.Element;
}): JSX.Element {
  const [pull, setPull] = createSignal(0);
  const [dragging, setDragging] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  let start: { x: number; y: number } | null = null;
  let direction: "vertical" | "horizontal" | null = null;

  const begin = (x: number, y: number): void => {
    if (loading() || !props.enabled() || window.scrollY > 2) return;
    start = { x, y };
    direction = null;
    setDragging(true);
  };
  const cancel = (): void => {
    start = null;
    setDragging(false);
    if (!loading()) setPull(0);
  };
  const move = (x: number, y: number, event?: TouchEvent): void => {
    if (!start) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (!direction && (Math.abs(dy) > DIRECTION_PX || Math.abs(dx) > DIRECTION_PX))
      direction = Math.abs(dy) > Math.abs(dx) ? "vertical" : "horizontal";
    if (direction === "horizontal" || (direction === "vertical" && dy < 0 && !pull())) return cancel();
    if (direction !== "vertical") return;
    setPull(Math.max(0, Math.min(MAX_PULL_PX, dy * 0.5)));
    if (event?.cancelable && dy > 0) event.preventDefault();
  };
  const end = async (): Promise<void> => {
    if (!start) return;
    const ready = pull() >= READY_PX;
    start = null;
    setDragging(false);
    if (!ready) {
      setPull(0);
      return;
    }
    setLoading(true);
    setPull(READY_PX);
    try {
      await props.onRefresh();
    } catch (refreshError) {
      console.error("lite:pull-to-refresh no pudo actualizar", refreshError);
    } finally {
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      setLoading(false);
      setPull(0);
    }
  };

  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length === 1) begin(event.touches[0]!.clientX, event.touches[0]!.clientY);
  };
  const onTouchMove = (event: TouchEvent) => move(event.touches[0]!.clientX, event.touches[0]!.clientY, event);
  const onTouchEnd = () => void end();
  const onMouseDown = (event: MouseEvent) => {
    if (event.button === 0 && !(event.target as Element).closest("[data-row], button, input, select, textarea, a"))
      begin(event.clientX, event.clientY);
  };
  const onMouseMove = (event: MouseEvent) => {
    if (start && event.buttons === 1) move(event.clientX, event.clientY);
  };

  onSettled(() => {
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
  });

  return (
    <>
      <div
        class={styles.pullIndicator}
        aria-hidden="true"
        style={{ height: `${pull()}px`, opacity: Math.min(1, (pull() / READY_PX) * 1.5) }}
      >
        <Mascot walking={loading()} opened={Math.min(1, pull() / READY_PX)} class={styles.pullMascot} />
      </div>
      <div
        class={[styles.pullLayer, dragging() && styles.pullLayerDragging]}
        style={{ transform: pull() ? `translateY(${pull()}px)` : "" }}
      >
        {props.children}
      </div>
    </>
  );
}
