/**
 * Keeps the chat over the on-screen keyboard and what the person edits over the chat. The chat is the last thing of the
 * page and sticks to the bottom, so its height is already reserved; the keyboard covers the page without resizing it.
 */
import { useLayoutEffect, type RefObject } from "react";

/** Air between the line with the caret and the chat. */
const CARET_AIR = 8;

/** Where the caret is, or null when nobody is editing the document. */
function caretBottom(chat: HTMLElement): number | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || chat.contains(focused)) return null;
  if (!focused.isContentEditable)
    return focused.matches("textarea, input") ? focused.getBoundingClientRect().bottom : null;
  const selection = window.getSelection();
  const caret = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
  // an empty line has no rectangle of its own
  return caret?.height ? caret.bottom : focused.getBoundingClientRect().bottom;
}

export function useChatDock(chat: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = chat.current;
    if (!element) return;
    const viewport = window.visualViewport;
    const root = document.documentElement;

    function showCaret(): void {
      const bottom = caretBottom(element!);
      const hidden = bottom === null ? 0 : bottom + CARET_AIR - element!.getBoundingClientRect().top;
      if (hidden > 0) window.scrollBy({ top: hidden, behavior: "instant" });
    }
    function place(): void {
      // zoomed in with the fingers, the smaller viewport is not a keyboard
      const keyboard =
        viewport && viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      element!.style.setProperty("--keyboard-height", `${Math.round(keyboard)}px`);
      element!.style.setProperty("--visible-height", `${Math.round(window.innerHeight - keyboard)}px`);
      // the browser leaves this much under what it brings into view (Tab, a link to a phrase)
      root.style.scrollPaddingBottom = `${element!.offsetHeight}px`;
    }
    function onViewport(): void {
      place();
      showCaret();
    }

    place();
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    resize?.observe(element);
    viewport?.addEventListener("resize", onViewport);
    viewport?.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    document.addEventListener("selectionchange", showCaret);
    return () => {
      resize?.disconnect();
      viewport?.removeEventListener("resize", onViewport);
      viewport?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      document.removeEventListener("selectionchange", showCaret);
      root.style.scrollPaddingBottom = "";
    };
  }, [chat]);
}
