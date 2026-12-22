/**
 * The post's description while the script is open: it saves by itself after a pause or when the box is left, through the
 * editor's queue. A save that fails leaves the text unsaved, so leaving the box again sends it again.
 */
import { useEffect, useRef, useState } from "react";
import type { ScriptEdit } from "../../api/queries/scripts.ts";
import { AUTOSAVE_DELAY_MS } from "./preproduction-constants.ts";

/**
 * @param initial the description the script has.
 * @param save the editor's queued save.
 * @returns the text, how to change it and how to save what is pending.
 */
export function usePostDescription(
  initial: string,
  save: (edit: ScriptEdit, report?: (saved: boolean) => void) => Promise<void>,
): { text: string; change: (text: string) => void; flush: () => void } {
  const [text, setText] = useState(initial);
  const latest = useRef({ text: initial, sent: initial as string | null, timer: undefined as number | undefined });

  function flush(): void {
    const current = latest.current;
    window.clearTimeout(current.timer);
    const sending = current.text;
    if (sending === current.sent) return;
    current.sent = sending;
    void save({ descripcion: sending }, (saved) => {
      if (!saved && current.sent === sending) current.sent = null;
    });
  }

  function change(next: string): void {
    latest.current.text = next;
    setText(next);
    window.clearTimeout(latest.current.timer);
    latest.current.timer = window.setTimeout(flush, AUTOSAVE_DELAY_MS);
  }

  useEffect(() => {
    const current = latest.current;
    return () => window.clearTimeout(current.timer);
  }, []);

  return { text, change, flush };
}
