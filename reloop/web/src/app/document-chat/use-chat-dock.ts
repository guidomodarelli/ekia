/**
 * Keeps the chat over the on-screen keyboard and what the person edits over the chat. The chat is the last thing of the
 * page and sticks to the bottom, so its height is already reserved; the keyboard covers the page without resizing it.
 */
import { useLayoutEffect, type RefObject } from "react";
import { DOCK_ROOT_ID } from "../../attentive-dock/styles.ts";

/** Air between the line with the caret and what covers the page. */
const CARET_AIR = 8;
/** What moves the words inside a text field. */
const TEXT_STYLES = [
  "box-sizing",
  "width",
  "padding",
  "border",
  "font",
  "letter-spacing",
  "word-spacing",
  "text-indent",
  "text-transform",
  "tab-size",
] as const;

interface Line {
  top: number;
  bottom: number;
}

/** The line of the caret in a text field, which the browser does not tell: the same words in a copy that nobody sees. */
function fieldLine(field: HTMLTextAreaElement): Line {
  const copy = document.createElement("div");
  const styles = getComputedStyle(field);
  for (const name of TEXT_STYLES) copy.style.setProperty(name, styles.getPropertyValue(name));
  Object.assign(copy.style, {
    position: "absolute",
    top: "0",
    left: "0",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    lineHeight: styles.lineHeight,
  });
  const caret = document.createElement("span");
  caret.textContent = "\u200b";
  copy.append(field.value.slice(0, field.selectionEnd), caret, field.value.slice(field.selectionEnd));
  document.body.append(copy);
  const line = caret.getBoundingClientRect();
  const offset = line.top - copy.getBoundingClientRect().top;
  copy.remove();
  const top = field.getBoundingClientRect().top + offset - field.scrollTop;
  return { top, bottom: top + line.height };
}

/** Where the person is in the document, or null when they are in the chat or in none. */
function focusedLine(chat: HTMLElement, dock: DOMRect): Line | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body || chat.contains(focused)) return null;
  // Faro is visually inside the chat, but its fixed controls live outside the React tree.
  if (document.getElementById(DOCK_ROOT_ID)?.contains(focused)) return null;
  const bounds = focused.getBoundingClientRect();
  // The desktop summary scrolls beside the chat, independently of the script.
  if (bounds.left >= dock.right || bounds.right <= dock.left) return null;
  if (focused instanceof HTMLTextAreaElement) return fieldLine(focused);
  if (!focused.isContentEditable) return bounds;
  const selection = window.getSelection();
  const caret = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
  // an empty line has no rectangle of its own
  return caret?.height ? caret : bounds;
}

export function useChatDock(chat: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = chat.current;
    if (!element) return;
    const viewport = window.visualViewport;

    function showLine(): void {
      const dock = element!.getBoundingClientRect();
      const line = focusedLine(element!, dock);
      if (!line) return;
      const covered = line.bottom + CARET_AIR - dock.top;
      // something taller than the space left shows its beginning
      const by = Math.min(covered, Math.max(0, line.top - CARET_AIR));
      if (by > 0) window.scrollBy({ top: by, behavior: "instant" });
    }
    /** What the keyboard reaches under the chat. A click never moves what the pointer is on. */
    function onFocus({ target }: FocusEvent): void {
      if (target instanceof HTMLElement && target.matches(":focus-visible")) showLine();
    }
    function place(): void {
      // zoomed in with the fingers, the smaller viewport is not a keyboard
      const keyboard =
        viewport && viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      element!.style.setProperty("--keyboard-height", `${Math.round(keyboard)}px`);
      element!.style.setProperty("--visible-height", `${Math.round(window.innerHeight - keyboard)}px`);
    }
    function onViewport(): void {
      place();
      showLine();
    }

    place();
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    resize?.observe(element);
    viewport?.addEventListener("resize", onViewport);
    viewport?.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    document.addEventListener("selectionchange", showLine);
    document.addEventListener("focusin", onFocus);
    return () => {
      resize?.disconnect();
      viewport?.removeEventListener("resize", onViewport);
      viewport?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      document.removeEventListener("selectionchange", showLine);
      document.removeEventListener("focusin", onFocus);
    };
  }, [chat]);
}
