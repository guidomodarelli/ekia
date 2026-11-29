/**
 * Felia's short notices at the bottom of the screen, on Sonner (ReUI's toaster, `reui/sonner.tsx`). One `<Toaster />`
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
   */
  error(text: ReactNode): void {
    toast.error(text, { duration: Number.POSITIVE_INFINITY, closeButton: true });
  },
  /**
   * Something that can be undone, with a «Deshacer» button. It replaces the other notices.
   *
   * @param text what happened.
   * @param undo what «Deshacer» does.
   */
  undoable(text: ReactNode, undo: () => void | Promise<void>): void {
    toast.dismiss();
    toast(text, {
      duration: NOTICE_DURATION_MS.undo,
      action: { label: "Deshacer", onClick: () => void undo() },
    });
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

/**
 * Where the notices show. Once, in the app's layout.
 *
 * @returns the host.
 */
export function Toaster() {
  const raised = useSyncExternalStore(subscribeRaised, isRaised);
  return (
    <ReuiToaster
      position="bottom-center"
      offset={{ bottom: raised ? 96 : 24 }}
      mobileOffset={{ bottom: raised ? 96 : 16 }}
      containerAriaLabel="Avisos"
      toastOptions={{
        classNames: {
          toast:
            "!rounded-full !border-0 !bg-ink !px-4 !py-2.5 !text-[13.5px] !text-paper !shadow-[0_2px_12px_rgba(18,18,21,0.18)]",
          error: "!rounded-2xl !bg-white !text-ink !ring-1 !ring-destructive/40",
          actionButton: "!rounded-full !bg-brand !px-3 !font-semibold !text-white",
          closeButton: "!border-line !bg-white !text-ink",
        },
      }}
    />
  );
}
