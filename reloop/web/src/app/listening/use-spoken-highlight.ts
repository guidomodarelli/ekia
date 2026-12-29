/**
 * Shows on the page the phrase that is being said, without touching the text the person may be editing. A browser that
 * cannot paint a slice of a text marks its line (`theme.css`).
 */
import { useEffect } from "react";
import type { Phrase } from "./phrases.ts";
import { screenTexts } from "./screen-phrases.ts";

const HIGHLIGHT = "listening";
const LINE_ATTRIBUTE = "data-listening";

/** A slice of the text of an element, wherever its marks split it. */
function rangeOf(element: HTMLElement, from: number, to: number): Range {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let start = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const end = start + node.data.length;
    if (from >= start && from < end) range.setStart(node, from - start);
    if (to > start && to <= end) range.setEnd(node, to - start);
    start = end;
  }
  return range;
}

const isWriting = () =>
  document.activeElement instanceof HTMLElement &&
  (document.activeElement.isContentEditable || document.activeElement.matches("input, textarea"));

export function useSpokenHighlight(regionId: string, phrase: Phrase | undefined): void {
  const { field, from, to } = phrase ?? {};
  useEffect(() => {
    if (field === undefined || from === undefined || to === undefined) return;
    const element = screenTexts(regionId).find((shown) => shown.field === field)?.element;
    if (!element) return;
    element.setAttribute(LINE_ATTRIBUTE, "");
    if ("highlights" in CSS) CSS.highlights.set(HIGHLIGHT, new Highlight(rangeOf(element, from, to)));
    // whoever is writing keeps their line on screen
    if (!isWriting()) element.scrollIntoView({ block: "nearest" });
    return () => {
      element.removeAttribute(LINE_ATTRIBUTE);
      if ("highlights" in CSS) CSS.highlights.delete(HIGHLIGHT);
    };
  }, [regionId, field, from, to]);
}
