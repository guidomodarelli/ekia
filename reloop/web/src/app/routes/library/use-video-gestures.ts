import { useEffect, useRef, useState, type PointerEvent, type MouseEvent } from "react";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { useLibrary } from "./library-context.tsx";

const HOLD_MS = 480;
const DRAG_THRESHOLD = 10;
const ACTION_THRESHOLD = 90;

/** Una pulsación abre el menú. El desplazamiento vertical y los botones conservan sus propios gestos. */
export function useVideoGestures(video: LibraryVideo) {
  const library = useLibrary();
  const [menuOpen, setMenuOpen] = useState(false);
  const gesture = useRef<{ id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const skipClick = useRef(false);

  function cancel() {
    if (gesture.current) clearTimeout(gesture.current.timer);
    gesture.current = null;
  }
  useEffect(() => cancel, []);

  function start(event: PointerEvent<HTMLElement>) {
    skipClick.current = false;
    cancel();
    if (
      event.pointerType !== "touch" ||
      library.selection.size ||
      !event.currentTarget.contains(event.target as Node) ||
      (event.target as Element).closest("button, input, [role=checkbox], [data-row-more]")
    )
      return;
    const timer = setTimeout(() => {
      gesture.current = null;
      skipClick.current = true;
      setMenuOpen(true);
    }, HOLD_MS);
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, timer };
  }

  function move(event: PointerEvent<HTMLElement>) {
    const startPoint = gesture.current;
    if (!startPoint || event.pointerId !== startPoint.id) return;
    const dx = Math.abs(event.clientX - startPoint.x);
    const dy = Math.abs(event.clientY - startPoint.y);
    if (Math.max(dx, dy) < DRAG_THRESHOLD) return;
    clearTimeout(startPoint.timer);
    if (dy >= dx) cancel();
    else skipClick.current = true;
  }

  function end(event: PointerEvent<HTMLElement>) {
    const startPoint = gesture.current;
    cancel();
    if (!startPoint || event.pointerId !== startPoint.id) return;
    const dx = event.clientX - startPoint.x;
    if (Math.abs(dx) < ACTION_THRESHOLD || Math.abs(dx) < 2 * Math.abs(event.clientY - startPoint.y)) return;
    skipClick.current = true;
    if (dx < 0) void library.actions.renameVideo(video);
    else void library.actions.deleteVideos([video.vid]);
  }

  function suppressTap(event: MouseEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.target as Node) || !skipClick.current) return;
    skipClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    menuOpen,
    setMenuOpen,
    handlers: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerCancel: cancel,
      onPointerUp: end,
      onClickCapture: suppressTap,
    },
  };
}
