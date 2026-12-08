/**
 * What a page that edits a document does before the person leaves it, the same on the computer and on the phone: wait for
 * the saves that are going, and ask when something would be lost (Reloop did not take a save, a text on screen was not
 * sent, something was left half-made) or a file is still going up. It guards every way out: a link or the browser's back (the router's blocker, also the
 * swipe on the phone) and closing or reloading the tab (`beforeunload`). «Back to the list» is a navigation too, so the
 * page just navigates and the question comes out once, from the blocker.
 */
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";
import { useConfirm, type ConfirmOptions } from "../../ui/confirm-dialog.tsx";

const UNSAVED_QUESTION: ConfirmOptions = {
  title: "Esto todavía no se guardó",
  description: "Reloop no tomó lo que escribiste. Si salís ahora, se pierde.",
  confirmLabel: "Salir sin guardar",
  cancelLabel: "Seguir editando",
};
const UNFINISHED_QUESTION: ConfirmOptions = {
  title: "Hay algo sin completar",
  description:
    "Lo que dejaste a medias (un sticker o la próxima pantalla) no se guarda hasta que esté completo. Si salís ahora, se pierde.",
  confirmLabel: "Salir sin guardar",
  cancelLabel: "Seguir editando",
};
const UPLOADING_QUESTION: ConfirmOptions = {
  title: "Todavía se está subiendo un archivo",
  description: "Se sigue subiendo mientras uses Reloop, pero si cerrás la pestaña antes de que termine, se pierde.",
  confirmLabel: "Salir igual",
  cancelLabel: "Seguir esperando",
};

/** What the guard asks the page. */
export interface LeaveGuardOptions {
  /** Waits for the saves that are going (not for an upload, which can take minutes). */
  settled: () => Promise<unknown>;
  /** Whether leaving now would lose something that was written. */
  hasUnsavedWork: () => boolean;
  /** Whether something written only on screen is not complete enough to save (a half-made sticker, a next screen). */
  hasUnfinishedWork?: () => boolean;
  /** Whether a file is still going up (a page without uploads leaves it out). */
  isUploading?: () => boolean;
}

/**
 * Guards the page's exits.
 *
 * @param options what the page knows about its unsaved work.
 */
export function useLeaveGuard({
  settled,
  hasUnsavedWork,
  hasUnfinishedWork = () => false,
  isUploading = () => false,
}: LeaveGuardOptions) {
  const confirm = useConfirm();

  async function canLeave(): Promise<boolean> {
    await settled();
    if (hasUnsavedWork()) return confirm(UNSAVED_QUESTION);
    if (hasUnfinishedWork()) return confirm(UNFINISHED_QUESTION);
    if (isUploading()) return confirm(UPLOADING_QUESTION);
    return true;
  }

  // a link, the sidebar, the browser's back or the phone's swipe
  useBlocker({ shouldBlockFn: async () => !(await canLeave()), enableBeforeUnload: false });
  // closing or reloading the tab: the browser asks first while something would be lost
  const warnBeforeClosing = useEffectEvent((event: BeforeUnloadEvent) => {
    if (!hasUnsavedWork() && !hasUnfinishedWork() && !isUploading()) return;
    event.preventDefault();
    event.returnValue = "";
  });
  useEffect(() => {
    const listener = (event: BeforeUnloadEvent) => warnBeforeClosing(event);
    window.addEventListener("beforeunload", listener);
    return () => window.removeEventListener("beforeunload", listener);
  }, []);
}
