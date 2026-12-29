/** The phrases of the script that is on the page, read from the texts that show it (`data-chat-field`). */
import type { SelectedPlace } from "../../comun/document-selection.ts";
import { placesIn, readingOf, readWords } from "../../comun/document-selection.ts";
import { CHAT_FIELD_ATTRIBUTE } from "../document-chat/selection-place.ts";
import { phrasesOf, type Phrase } from "./phrases.ts";

export interface ScreenText {
  field: string;
  text: string;
  element: HTMLElement;
}

/** The texts of the page that have words, in order. */
export function screenTexts(regionId: string): ScreenText[] {
  const elements = document.getElementById(regionId)?.querySelectorAll<HTMLElement>(`[${CHAT_FIELD_ATTRIBUTE}]`);
  return [...(elements ?? [])]
    .map((element) => ({
      field: element.getAttribute(CHAT_FIELD_ATTRIBUTE)!,
      text: element.textContent ?? "",
      element,
    }))
    .filter(({ text }) => text.trim());
}

const isOpening = ({ field }: ScreenText) => field.startsWith("hook-");
export const openingsOf = (texts: readonly ScreenText[]) => texts.filter(isOpening);
/** What is said after the opening. The other closings are only alternatives. */
export const afterOpening = (texts: readonly ScreenText[]) =>
  texts.filter(({ field }) => field.startsWith("body-") || field === "closing");

/** The place of a selection inside a text, counting the page's own characters. */
function sliceOf({ text, element }: ScreenText, range: Range): [number, number] | null {
  if (!range.intersectsNode(element)) return null;
  const until = (node: Node, offset: number) => {
    const before = document.createRange();
    before.selectNodeContents(element);
    before.setEnd(node, offset);
    return before.toString().length;
  };
  const from = element.contains(range.startContainer) ? until(range.startContainer, range.startOffset) : 0;
  const to = element.contains(range.endContainer) ? until(range.endContainer, range.endOffset) : text.length;
  return to > from ? [from, to] : null;
}

/**
 * The phrases the person selected, or null when they are not on the page any more. The times and names that a selection
 * of several lines also takes are not part of the script.
 */
export function selectedPhrases(
  regionId: string,
  { quote, place }: { quote: string; place?: SelectedPlace | undefined },
): Phrase[] | null {
  const texts = screenTexts(regionId);
  const selection = window.getSelection();
  const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  if (range && document.getElementById(regionId)?.contains(range.commonAncestorContainer)) {
    const phrases = texts.flatMap((shown) => {
      const slice = sliceOf(shown, range);
      return slice ? phrasesOf(shown.field, shown.text, ...slice) : [];
    });
    if (phrases.length) return phrases;
  }
  // the selection moved to another part of the page: the chat remembers where it was
  const shown = place && texts.find(({ field }) => field === place.field);
  if (!shown) return null;
  const reading = readingOf("plain", shown.text);
  const words = readWords(quote);
  const found = placesIn(reading.text, words, place);
  if (!words || found.length !== 1) return null;
  const from = reading.at[found[0]!]!;
  const to = reading.at[found[0]! + words.length - 1]! + 1;
  return phrasesOf(shown.field, shown.text, from, to);
}
