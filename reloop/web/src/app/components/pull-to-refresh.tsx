/** Refresh a list without a document reload, so drafts and the selected rows survive. */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Spinner } from "../../ui/feedback.tsx";
import { notify } from "../../ui/toaster.tsx";

const PULL_DISTANCE = 96;
const DIRECTION_DISTANCE = 8;
const INTERACTIVE = "input,textarea,select,button,a,[contenteditable],[role=slider],[role=dialog]";

/**
 * Listens only inside its parent list view. Horizontal gestures belong to rows.
 * The caller owns its query's errors and retry UI.
 */
export function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const indicator = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "pulling" | "release" | "refreshing">("idle");
  const refresh = useEffectEvent(onRefresh);
  useEffect(() => {
    const container = indicator.current?.parentElement;
    if (!container) return;
    let start: { x: number; y: number } | undefined;
    let ready = false;
    let pending = false;
    function cancel() {
      start = undefined;
      ready = false;
      if (!pending) setStatus("idle");
    }
    function begin(event: TouchEvent) {
      cancel();
      if (pending || window.scrollY > 0 || event.touches.length !== 1 || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;
      const touch = event.touches[0];
      if (!touch) return;
      start = { x: touch.clientX, y: touch.clientY };
    }
    function move(event: TouchEvent) {
      if (!start) return;
      if (event.touches.length !== 1 || window.scrollY > 0 || event.defaultPrevented) return cancel();
      const touch = event.touches[0];
      if (!touch) return cancel();
      const distance = touch.clientY - start.y;
      const sideways = Math.abs(touch.clientX - start.x);
      if (Math.max(Math.abs(distance), sideways) < DIRECTION_DISTANCE) {
        ready = false;
        setStatus("idle");
        return;
      }
      if (sideways >= distance) return cancel();
      if (event.cancelable) event.preventDefault();
      ready = distance >= PULL_DISTANCE;
      setStatus(ready ? "release" : "pulling");
    }
    async function end() {
      if (!ready || !start) return cancel();
      start = undefined;
      ready = false;
      pending = true;
      setStatus("refreshing");
      try {
        await refresh();
      } catch (refreshError) {
        console.error("PullToRefresh:end no pudo actualizar la lista", refreshError);
        notify.error("No se pudo actualizar la lista. Volvé a tirar hacia abajo.");
      }
      pending = false;
      setStatus("idle");
    }
    container.addEventListener("touchstart", begin, { passive: true });
    container.addEventListener("touchmove", move, { passive: false });
    container.addEventListener("touchend", end);
    container.addEventListener("touchcancel", cancel);
    return () => {
      container.removeEventListener("touchstart", begin);
      container.removeEventListener("touchmove", move);
      container.removeEventListener("touchend", end);
      container.removeEventListener("touchcancel", cancel);
    };
  }, []);

  return (
    <div
      ref={indicator}
      className="pointer-events-none fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] z-(--layer-bar) flex justify-center"
      role="status"
    >
      {status !== "idle" ? (
        <span className="rounded-full bg-background/95 px-3 py-2 text-sm shadow-sm backdrop-blur">
          {status === "refreshing" ? (
            <Spinner aria-label="Actualizando" />
          ) : status === "release" ? (
            "Soltá para actualizar"
          ) : (
            "Tirá para actualizar"
          )}
        </span>
      ) : null}
    </div>
  );
}
