/** Goes back to where the person was in a document when they open it again or reload the page. */
import { useLayoutEffect, useRef } from "react";
import { readPosition, savePosition, type ChatDocument } from "./chat-draft.ts";

/** @param id the script on screen, or null while there is none. Ideas are one page, so the whole list has one position. */
export function useReadingPosition(kind: ChatDocument["kind"], id: string | null): void {
  const top = useRef(0);
  useLayoutEffect(() => {
    if (!id) return;
    const root = document.documentElement;
    top.current = readPosition({ kind, id });
    const anchor = root.style.overflowAnchor;
    let restoring = top.current > 0 && !!document.fonts;
    const restored = () => {
      if (restoring) root.style.overflowAnchor = anchor;
      restoring = false;
    };
    // Keep Chromium from adding a second scroll correction while the fonts settle.
    if (restoring) root.style.overflowAnchor = "none";
    root.scrollTop = top.current;
    if (restoring) void document.fonts.ready.then(restored);
    const follow = () => {
      top.current = root.scrollTop;
    };
    const keep = () => savePosition({ kind, id }, top.current);
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("pagehide", keep);
    return () => {
      restored();
      window.removeEventListener("scroll", follow);
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, [kind, id]);
}
