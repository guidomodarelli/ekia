/**
 * Reloop's short notices at the bottom of the screen, on Sonner (ReUI's toaster, `reui/sonner.tsx`, with its look as it
 * is). One `<Toaster />`
 * goes in the app's layout; the pages call {@link notify}:
 *
 * - `notify.info(text)`: what just happened («Fijado arriba»), 2.6 s (or `durationMs`).
 * - `notify.error(text)`: what failed. It stays until the person closes it, and screen readers read it at once.
 * - `notify.undoable(text, undo)`: something that can be undone, with «Deshacer», for 8 s. It replaces the others.
 *
 * They sit above everything (`--layer-notice`) and above the floating «Claude atento» button and the phone's home bar.
 */
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Toaster as ReuiToaster } from "./reui/sonner.tsx";

/** How long each kind of notice stays. */
export const NOTICE_DURATION_MS = { info: 2600, undo: 8000 } as const;

/** What the pages call to show a notice. */
export const notify = {
  /**
   * Something that went well.
   *
   * @param text what happened.
   * @param durationMs how long it stays (a long text can stay longer).
   */
  info(text: ReactNode, durationMs: number = NOTICE_DURATION_MS.info): void {
    toast(text, { duration: durationMs });
  },
  /**
   * Something that failed: it stays until closed.
   *
   * @param text what failed and why.
   * @returns the notice's id, to take it off with {@link notify.dismiss} once it is solved.
   */
  error(text: ReactNode): string | number {
    return toast.error(text, { duration: Number.POSITIVE_INFINITY, closeButton: true });
  },
  /**
   * Something that can be undone, with a «Deshacer» button.
   *
   * @param text what happened.
   * @param undo what «Deshacer» does.
   * @param notice Reemplaza solo la acción activa y avisa cuando empieza a cerrarse.
   */
  undoable(text: ReactNode, undo: () => void | Promise<void>, notice?: { id: string; onClose: () => void }): void {
    if (!notice) toast.dismiss();
    toast(text, {
      ...(notice ? { id: notice.id, onDismiss: notice.onClose, onAutoClose: notice.onClose } : {}),
      duration: NOTICE_DURATION_MS.undo,
      action: {
        label: "Deshacer",
        onClick: () => {
          notice?.onClose();
          void undo();
        },
      },
    });
  },
  /** Takes one notice off the screen (what it said is solved). */
  dismiss(id: string | number): void {
    toast.dismiss(id);
  },
  /** Takes every notice off the screen. */
  clear(): void {
    toast.dismiss();
  },
};

/** How many components ask now to lift the notices above their bar (see {@link useRaisedNotices}). */
let raisingBars = 0;
const raisedListeners = new Set<() => void>();
const subscribeRaised = (listener: () => void) => {
  raisedListeners.add(listener);
  return () => {
    raisedListeners.delete(listener);
  };
};
const isRaised = () => raisingBars > 0;

/**
 * Counts one bar more (`+1`) or less (`-1`) asking to lift the notices, and tells the toaster.
 *
 * @param change how many bars appeared or left.
 */
function changeRaisingBars(change: 1 | -1): void {
  raisingBars += change;
  for (const listener of raisedListeners) listener();
}

/**
 * Lifts the notices above a bar fixed at the bottom of the page while `raised` is true (the library's selection bar).
 *
 * @param raised whether the bar is on screen now.
 */
export function useRaisedNotices(raised: boolean): void {
  useEffect(() => {
    if (!raised) return;
    changeRaisingBars(1);
    return () => changeRaisingBars(-1);
  }, [raised]);
}

/** How many screens ask now to show the notices at the top (see {@link useTopNotices}). */
let topScreens = 0;
const isOnTop = () => topScreens > 0;

/**
 * Shows the notices at the top of the screen, under its header, while `onTop` is true: Reloop Lite on the phone, where
 * the bottom is the tab bar or the reel's comment box (a notice there would cover what the person is touching).
 *
 * @param onTop whether this screen is on the page now.
 */
export function useTopNotices(onTop: boolean): void {
  useEffect(() => {
    if (!onTop) return;
    topScreens += 1;
    for (const listener of raisedListeners) listener();
    return () => {
      topScreens -= 1;
      for (const listener of raisedListeners) listener();
    };
  }, [onTop]);
}

/** Under a phone header (52 px) and the iPhone's notch. */
const TOP_OFFSET = "calc(58px + env(safe-area-inset-top, 0px))";

/**
 * Where the notices show. Once, in the app's layout.
 *
 * @returns the host.
 */
export function Toaster() {
  const raised = useSyncExternalStore(subscribeRaised, isRaised);
  const onTop = useSyncExternalStore(subscribeRaised, isOnTop);
  return (
    <ReuiToaster
      position={onTop ? "top-center" : "bottom-center"}
      offset={onTop ? { top: TOP_OFFSET } : { bottom: raised ? 96 : 24 }}
      mobileOffset={onTop ? { top: TOP_OFFSET } : { bottom: raised ? 96 : 16 }}
      containerAriaLabel="Avisos"
    />
  );
}
