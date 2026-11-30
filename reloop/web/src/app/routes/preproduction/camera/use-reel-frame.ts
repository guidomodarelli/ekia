/**
 * The size of the camera viewer's «Lo que se ve»: a 9:16 frame as big as it fits in the row of the views. Measured
 * with a `ResizeObserver` (Chromium and WebKit have it) instead of CSS `aspect-ratio` inside the flex row, whose sizing
 * differs between engines when the height is what decides.
 *
 * It takes the row as an element (from a callback ref), not as a ref object: the dialog mounts its content in a portal
 * after its first commit, so a ref read in an effect of that first commit is still empty.
 */
import { useEffect, useState } from "react";
import { REEL_ASPECT } from "./shot-plan.ts";

/** From this width the two views go side by side (Tailwind's `md`). */
export const SIDE_BY_SIDE_MIN_WIDTH = 768;
/** Beside the set, the frame takes at most this share of the row. */
const SIDE_SHARE = 0.42;
/** The label above each view. */
const CAPTION_HEIGHT = 24;

/** The frame's size in pixels (0 until the row is measured). */
export interface ReelFrame {
  width: number;
  height: number;
}

/**
 * Measures the row of the views and answers the 9:16 frame that fits.
 *
 * @param row the row with the two views (null until it mounts).
 * @returns the frame's size.
 */
export function useReelFrame(row: HTMLElement | null): ReelFrame {
  const [frame, setFrame] = useState<ReelFrame>({ width: 0, height: 0 });
  useEffect(() => {
    if (!row) return;
    const measure = () => {
      const sideBySide = window.innerWidth >= SIDE_BY_SIDE_MIN_WIDTH;
      const height = Math.max(0, row.clientHeight - CAPTION_HEIGHT);
      const widest = sideBySide ? row.clientWidth * SIDE_SHARE : row.clientWidth;
      const width = Math.floor(Math.min(widest, height * REEL_ASPECT));
      setFrame((current) => (current.width === width ? current : { width, height: Math.floor(width / REEL_ASPECT) }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    measure();
    return () => observer.disconnect();
  }, [row]);
  return frame;
}
