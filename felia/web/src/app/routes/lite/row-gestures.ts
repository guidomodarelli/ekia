/**
 * The list's gestures, like in iPhone apps: swipe a row left to rename, right to delete (halfway the button stays
 * visible, all the way it runs the action), press and hold for the link actions, tap to open. With a row open, tapping
 * another one only closes it. They are pointer events on the list, so they work with a finger and with the mouse.
 *
 * Rows are `[data-row]` elements inside a `[data-vid]` wrapper; the actions behind them are buttons with `data-action`.
 */
import { LONG_PRESS_MS } from "./lite-constants.ts";

/** What a swipe or an action button asks for. */
export type RowAction = "rename" | "delete";

/** What the list does with each gesture. */
export interface RowGestureHandlers {
  onTap: (vid: string, row: HTMLElement) => void;
  onHold: (vid: string, row: HTMLElement) => void;
  onAction: (action: RowAction, vid: string) => void;
  /** While choosing several videos only tapping counts. */
  isFrozen: () => boolean;
}

/** How wide the action behind a row is. */
export const ACTION_WIDTH_PX = 96;
/** How far a finger moves before it is a swipe (or a scroll) and not a tap. */
const MOVE_THRESHOLD_PX = 10;
/** A swipe past this share of the row runs its action. */
const RUN_SHARE = 0.45;
/** The row never moves more than this share of its width. */
const MAX_SHARE = 0.8;
/** How long the row looks pressed after a long press. */
const PRESSED_MS = 350;

/** The video of a row (its wrapper carries the id). */
const vidOf = (row: HTMLElement): string => row.closest<HTMLElement>("[data-vid]")?.dataset.vid ?? "";

/** A long press on a row must not open the phone's own menu. */
const preventRowMenu = (event: MouseEvent): void => {
  if ((event.target as Element).closest("[data-row]")) event.preventDefault();
};

interface Gesture {
  row: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  base: number;
  mode: "swipe" | "hold" | "none" | null;
  holdTimer: ReturnType<typeof setTimeout>;
}

/**
 * Listens to the gestures on a list.
 *
 * @param container the list.
 * @param handlers what each gesture does.
 * @param classes the classes for a row being dragged and a pressed row.
 * @returns how to stop listening.
 */
export function installRowGestures(
  container: HTMLElement,
  handlers: RowGestureHandlers,
  classes: { dragging: string; pressed: string },
): () => void {
  const offsets = new WeakMap<HTMLElement, number>();
  const skipNextClick = new WeakSet<HTMLElement>();
  let gesture: Gesture | null = null;
  let openRow: HTMLElement | null = null;

  const moveRow = (row: HTMLElement, x: number): void => {
    offsets.set(row, x);
    row.style.transform = x ? `translateX(${x}px)` : "";
  };
  const closeRow = (row: HTMLElement | null): void => {
    if (row) moveRow(row, 0);
    if (!row || openRow === row) openRow = null;
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (handlers.isFrozen()) return;
    const target = event.target as Element;
    const row = target.closest<HTMLElement>("[data-row]");
    if (!row || target.closest("button") || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (openRow && openRow !== row) {
      closeRow(openRow);
      skipNextClick.add(row);
    }
    const started: Gesture = {
      row,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      base: offsets.get(row) ?? 0,
      mode: null,
      holdTimer: setTimeout(() => {
        if (gesture !== started || started.mode) return;
        started.mode = "hold";
        row.classList.add(classes.pressed);
        setTimeout(() => row.classList.remove(classes.pressed), PRESSED_MS);
        handlers.onHold(vidOf(row), row);
      }, LONG_PRESS_MS),
    };
    gesture = started;
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.mode) {
      if (Math.abs(dx) > MOVE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.3) {
        gesture.mode = "swipe";
        clearTimeout(gesture.holdTimer);
        gesture.row.classList.add(classes.dragging);
        try {
          gesture.row.setPointerCapture(event.pointerId);
        } catch (captureError) {
          console.warn("lite:row-gestures no pudo capturar el puntero", captureError);
        }
      } else if (Math.abs(dy) > MOVE_THRESHOLD_PX || Math.abs(dx) > MOVE_THRESHOLD_PX) {
        gesture.mode = "none";
        clearTimeout(gesture.holdTimer);
      }
    }
    if (gesture.mode === "swipe") {
      const width = gesture.row.offsetWidth;
      moveRow(gesture.row, Math.max(-width * MAX_SHARE, Math.min(width * MAX_SHARE, gesture.base + dx)));
    }
  };

  const finish = (event: PointerEvent): void => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    clearTimeout(gesture.holdTimer);
    const ended = gesture;
    gesture = null;
    if (ended.mode === "swipe") {
      ended.row.classList.remove(classes.dragging);
      skipNextClick.add(ended.row);
      const x = offsets.get(ended.row) ?? 0;
      const width = ended.row.offsetWidth;
      if (x < -width * RUN_SHARE) {
        closeRow(ended.row);
        handlers.onAction("rename", vidOf(ended.row));
      } else if (x > width * RUN_SHARE) {
        closeRow(ended.row);
        handlers.onAction("delete", vidOf(ended.row));
      } else if (x < -ACTION_WIDTH_PX * 0.5) {
        moveRow(ended.row, -ACTION_WIDTH_PX);
        openRow = ended.row;
      } else if (x > ACTION_WIDTH_PX * 0.5) {
        moveRow(ended.row, ACTION_WIDTH_PX);
        openRow = ended.row;
      } else closeRow(ended.row);
    } else if (ended.mode === "hold") skipNextClick.add(ended.row);
  };

  const onPointerCancel = (event: PointerEvent): void => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    if (gesture.mode === "swipe") finish(event);
    else {
      clearTimeout(gesture.holdTimer);
      gesture = null;
    }
  };

  const onClick = (event: MouseEvent): void => {
    const target = event.target as Element;
    const actionButton = target.closest<HTMLElement>("[data-action]");
    if (actionButton) {
      const vid = actionButton.closest<HTMLElement>("[data-vid]")?.dataset.vid ?? "";
      closeRow(openRow);
      handlers.onAction(actionButton.dataset.action as RowAction, vid);
      return;
    }
    const row = target.closest<HTMLElement>("[data-row]");
    if (!row || target.closest("button")) return;
    if (skipNextClick.has(row)) {
      skipNextClick.delete(row);
      return;
    }
    if (openRow) {
      closeRow(openRow);
      return;
    }
    handlers.onTap(vidOf(row), row);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const row = (event.target as Element).closest<HTMLElement>("[data-row]");
    if (row && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      handlers.onTap(vidOf(row), row);
    }
  };

  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("pointermove", onPointerMove);
  container.addEventListener("pointerup", finish);
  container.addEventListener("pointercancel", onPointerCancel);
  container.addEventListener("contextmenu", preventRowMenu);
  container.addEventListener("click", onClick);
  container.addEventListener("keydown", onKeyDown);
  return () => {
    if (gesture) clearTimeout(gesture.holdTimer);
    container.removeEventListener("pointerdown", onPointerDown);
    container.removeEventListener("pointermove", onPointerMove);
    container.removeEventListener("pointerup", finish);
    container.removeEventListener("pointercancel", onPointerCancel);
    container.removeEventListener("contextmenu", preventRowMenu);
    container.removeEventListener("click", onClick);
    container.removeEventListener("keydown", onKeyDown);
  };
}
